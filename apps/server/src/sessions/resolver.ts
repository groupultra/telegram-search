import type { Logger } from '@guiiai/logg'

import type { AccountState, ReusableRuntime } from '../account'
import type { RestoreSingleOptions } from './restore'
import type { TelegramSessionStore } from './store'

import { restoreTelegramSession } from './restore'

export interface ResolvedRuntime extends ReusableRuntime {
  restoring: boolean
}

export interface OAuthRuntimeResolverOptions {
  resolveSessionAccountId: (headers: Headers) => Promise<string | undefined>
  findLiveAccount: (dbAccountId: string) => ReusableRuntime | undefined
  sessions: TelegramSessionStore
  getAccount: (runtimeKey: string) => AccountState
  hasLease: () => boolean
  isStartupRestoreDone: () => boolean
  isStopping: () => boolean
  logger: Logger
  restoreSingle?: (entry: Parameters<typeof restoreTelegramSession>[0], options: RestoreSingleOptions) => Promise<unknown>
}

/**
 * Resolves a reusable server-side Telegram runtime for a browser that already
 * holds a valid server sign-in session (Better Auth cookie). Never crosses
 * accounts: the account ID is derived solely from the authenticated session.
 */
export function createOAuthRuntimeResolver(options: OAuthRuntimeResolverOptions) {
  const restoreSingle = options.restoreSingle ?? restoreTelegramSession

  return async function resolveExistingRuntime(request: Request): Promise<ResolvedRuntime | undefined> {
    const dbAccountId = await options.resolveSessionAccountId(request.headers)
    if (!dbAccountId)
      return undefined

    const live = options.findLiveAccount(dbAccountId)
    if (live) {
      live.account.lastActive = Date.now()
      return {
        ...live,
        restoring: Boolean(live.account.restoring && !live.account.accountReady),
      }
    }

    if (options.isStopping())
      return undefined

    const stored = await options.sessions.load(dbAccountId)
    if (!stored)
      return undefined

    const account = options.getAccount(stored.runtimeKey)
    account.dbAccountId = dbAccountId
    account.lastActive = Date.now()
    if (account.accountReady)
      return { runtimeKey: stored.runtimeKey, account, restoring: false }

    if (options.hasLease()) {
      void restoreSingle(stored, {
        sessions: options.sessions,
        getAccount: () => account,
        logger: options.logger,
        isStopping: options.isStopping,
      }).catch(error => options.logger.withFields({ accountId: dbAccountId }).withError(error).warn('Failed to restore Telegram session on demand'))
      return { runtimeKey: stored.runtimeKey, account, restoring: true }
    }

    // Startup restoration is still waiting for the runtime lease and will reconnect this runtimeKey once acquired.
    if (!options.isStartupRestoreDone())
      return { runtimeKey: stored.runtimeKey, account, restoring: true }

    return undefined
  }
}
