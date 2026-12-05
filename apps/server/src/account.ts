import type { Config } from '@tg-search/common'
import type { CoreContext, CoreEmitter } from '@tg-search/core'
import type { Peer } from 'crossws'

import type { RestoreOutcome } from './sessions/restore'
import type { TelegramSessionStore } from './sessions/store'

import { useLogger } from '@guiiai/logg'
import { attachBotToContext, getBotRegistry } from '@tg-search/bot'
import { CoreEventType, createCoreInstance, destroyCoreInstance } from '@tg-search/core'
import { coreMessageBatchesProcessedTotal, coreMessagesProcessedTotal, coreMetrics, withSpan } from '@tg-search/observability'

import { getDB } from './storage/drizzle'
import { getMediaStorage } from './storage/media'

/**
 * Account-scoped runtime state.
 *
 * Decision:
 * - Keep one CoreContext per account ID and share it across peers.
 * Constraints:
 * - Account state is destroyed only on explicit logout.
 * Risks:
 * - Long-lived accounts increase memory usage; monitor active account count.
 */
export interface AccountState {
  ctx: CoreContext

  /**
   * Whether the account is ready to be used
   */
  accountReady: boolean

  /**
   * Database account ID once known (from AccountReady or stored session restoration).
   */
  dbAccountId?: string

  /**
   * True while the server is restoring this account's stored Telegram session.
   */
  restoring?: boolean

  /**
   * In-flight server-side restoration promise; deduplicates concurrent restore attempts.
   */
  restorePromise?: Promise<RestoreOutcome>

  /**
   * Active WebSocket peers for this account
   */
  activePeers: Set<string>

  /**
   * Encrypted session storage; set in the OAuth mode, where the server restores accounts after a restart.
   */
  sessions?: TelegramSessionStore

  createdAt: number

  lastActive: number
}

// Persistent account map keyed by session/account id.
export const accountStates = new Map<string, AccountState>()

// Ephemeral per-peer bookkeeping.
export const peerToAccountId = new Map<string, string>()

// We need to track peer objects for broadcasting
export const peerObjects = new Map<string, Peer>()

function bindTracingMetaToSpan(emitter: CoreEmitter) {
  // Ensure tracingId from incoming meta is bound into active span for all core handlers
  const originalOn = emitter.on.bind(emitter)
  emitter.on = ((event, listener) => {
    return originalOn(event, (...args: Parameters<typeof listener>) => {
      return withSpan(String(event), () => listener(...args))
    })
  }) as CoreEmitter['on']

  const originalOnce = emitter.once.bind(emitter)
  emitter.once = ((event, listener) => {
    return originalOnce(event, (...args: Parameters<typeof listener>) => {
      return withSpan(String(event), () => listener(...args))
    })
  }) as CoreEmitter['once']
}

export function getOrCreateAccount(accountId: string, config: Config, sessions?: TelegramSessionStore): AccountState {
  const logger = useLogger('server:account')

  if (!accountStates.has(accountId)) {
    logger.withFields({ accountId }).log('Creating new account state')

    const ctx = createCoreInstance(getDB, config, getMediaStorage(), logger, coreMetrics)

    bindTracingMetaToSpan(ctx.emitter)

    const account: AccountState = {
      ctx,
      accountReady: false,
      activePeers: new Set(),
      sessions,
      createdAt: Date.now(),
      lastActive: Date.now(),
    }

    ctx.emitter.once(CoreEventType.AccountReady, ({ accountId: dbAccountId }) => {
      account.accountReady = true
      account.dbAccountId = dbAccountId
      account.restoring = false
      if (sessions)
        void storeAccountSession(account, sessions, accountId, dbAccountId, logger)
    })

    // Instrument core message processing for this account
    ctx.emitter.on(CoreEventType.MessageProcess, ({ messages, isTakeout }) => {
      const source = isTakeout ? 'takeout' : 'realtime'
      coreMessageBatchesProcessedTotal.add(1, { source })
      coreMessagesProcessedTotal.add(messages.length, { source })
    })

    // Bridge bot events to shared bot registry (if bot is enabled)
    const botRegistry = getBotRegistry()
    if (botRegistry) {
      attachBotToContext(botRegistry, account.ctx, accountId, logger)
    }

    accountStates.set(accountId, account)
    return account
  }

  const account = accountStates.get(accountId)!
  account.lastActive = Date.now()
  return account
}

/**
 * Stores the ready account's Telegram session under its runtime key, so a
 * restart can reconnect it and the browser that owns the key reattaches.
 */
export async function storeAccountSession(account: AccountState, sessions: TelegramSessionStore, runtimeKey: string, dbAccountId: string, logger: ReturnType<typeof useLogger>) {
  try {
    const session = String(await account.ctx.getClient().session.save())
    if (!session)
      return
    await sessions.save({ accountId: dbAccountId, runtimeKey, session })
  }
  catch (error) {
    logger.withFields({ accountId: dbAccountId }).withError(error).warn('Failed to store the Telegram session; this account will not reconnect after a restart')
  }
}

export function getAccountContext(accountId: string): CoreContext | undefined {
  return accountStates.get(accountId)?.ctx
}

export interface ReusableRuntime {
  runtimeKey: string
  account: AccountState
}

function getKnownDbAccountId(account: AccountState): string | undefined {
  if (account.dbAccountId)
    return account.dbAccountId
  if (!account.accountReady)
    return undefined
  try {
    return account.ctx.getCurrentAccountId()
  }
  catch {
    return undefined
  }
}

/**
 * Finds a ready or currently-restoring runtime belonging to `dbAccountId`.
 * Prefers a ready runtime over one still restoring, then the most recently active.
 */
export function findAccountByDbAccountId(dbAccountId: string): ReusableRuntime | undefined {
  let best: ReusableRuntime | undefined
  for (const [runtimeKey, account] of accountStates.entries()) {
    if (!account.accountReady && !account.restoring)
      continue
    if (getKnownDbAccountId(account) !== dbAccountId)
      continue
    if (!best) {
      best = { runtimeKey, account }
      continue
    }
    if (account.accountReady && !best.account.accountReady) {
      best = { runtimeKey, account }
      continue
    }
    if (account.accountReady === best.account.accountReady && account.lastActive > best.account.lastActive) {
      best = { runtimeKey, account }
    }
  }
  return best
}

/**
 * Single-user mode only: finds an already-ready runtime in memory so a newly
 * opened browser can attach without logging into Telegram again.
 */
export function findReusableSingleUserAccount(): ReusableRuntime | undefined {
  let best: ReusableRuntime | undefined
  for (const [runtimeKey, account] of accountStates.entries()) {
    if (!account.accountReady)
      continue
    if (!best || account.lastActive > best.account.lastActive)
      best = { runtimeKey, account }
  }
  return best
}

/**
 * Disconnects every account's Telegram client at shutdown. The stored
 * sessions stay, so the next instance reconnects them.
 */
export async function disconnectAllAccounts(): Promise<void> {
  const accounts = [...accountStates.values()]
  accountStates.clear()
  await Promise.allSettled(accounts.map(account => destroyCoreInstance(account.ctx)))
}
