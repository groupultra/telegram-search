import type { AccountState } from '../account'
import type { StoredTelegramSession, TelegramSessionStore } from './store'

import { describe, expect, it, vi } from 'vitest'

import { createOAuthRuntimeResolver } from './resolver'

const logger = { withFields: () => ({ withError: () => ({ warn: vi.fn() }) }) } as never

function makeAccount(overrides: Partial<AccountState> = {}): AccountState {
  return {
    accountReady: false,
    activePeers: new Set(),
    createdAt: 0,
    lastActive: 0,
    ctx: {} as never,
    ...overrides,
  }
}

function makeStore(entries: StoredTelegramSession[] = []): TelegramSessionStore {
  return {
    save: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    load: vi.fn(async accountId => entries.find(entry => entry.accountId === accountId)),
    loadAll: vi.fn(async () => entries),
  }
}

describe('createOAuthRuntimeResolver', () => {
  it('returns undefined for unauthenticated requests', async () => {
    const store = makeStore([{ accountId: 'acc-1', runtimeKey: 'rt-1', session: 'sess-1' }])
    const resolve = createOAuthRuntimeResolver({
      resolveSessionAccountId: async () => undefined,
      findLiveAccount: vi.fn(),
      sessions: store,
      getAccount: vi.fn(),
      hasLease: () => true,
      isStartupRestoreDone: () => true,
      isStopping: () => false,
      logger,
    })

    expect(await resolve(new Request('http://localhost/ws?sessionId=fresh'))).toBeUndefined()
    expect(store.load).not.toHaveBeenCalled()
  })

  it('reuses a live ready or restoring runtime belonging to the signed-in user', async () => {
    const ready = makeAccount({ accountReady: true, dbAccountId: 'acc-1' })
    const restoring = makeAccount({ accountReady: false, restoring: true, dbAccountId: 'acc-2' })
    const store = makeStore()
    const findLiveAccount = vi.fn((id: string) => {
      if (id === 'acc-1')
        return { runtimeKey: 'rt-1', account: ready }
      if (id === 'acc-2')
        return { runtimeKey: 'rt-2', account: restoring }
      return undefined
    })

    const resolveReady = createOAuthRuntimeResolver({
      resolveSessionAccountId: async () => 'acc-1',
      findLiveAccount,
      sessions: store,
      getAccount: vi.fn(),
      hasLease: () => true,
      isStartupRestoreDone: () => true,
      isStopping: () => false,
      logger,
    })
    expect(await resolveReady(new Request('http://localhost/ws?sessionId=new-browser'))).toEqual({
      runtimeKey: 'rt-1',
      account: ready,
      restoring: false,
    })

    const resolveRestoring = createOAuthRuntimeResolver({
      resolveSessionAccountId: async () => 'acc-2',
      findLiveAccount,
      sessions: store,
      getAccount: vi.fn(),
      hasLease: () => true,
      isStartupRestoreDone: () => true,
      isStopping: () => false,
      logger,
    })
    expect(await resolveRestoring(new Request('http://localhost/ws?sessionId=new-browser'))).toEqual({
      runtimeKey: 'rt-2',
      account: restoring,
      restoring: true,
    })
    expect(store.load).not.toHaveBeenCalled()
  })

  it('restores a stored session on demand once the runtime lease is held', async () => {
    const account = makeAccount()
    const entry: StoredTelegramSession = { accountId: 'acc-1', runtimeKey: 'rt-stored', session: 'sess-1' }
    const restoreSingle = vi.fn(async (_entry: StoredTelegramSession) => 'ready')
    const resolve = createOAuthRuntimeResolver({
      resolveSessionAccountId: async () => 'acc-1',
      findLiveAccount: () => undefined,
      sessions: makeStore([entry]),
      getAccount: () => account,
      hasLease: () => true,
      isStartupRestoreDone: () => true,
      isStopping: () => false,
      logger,
      restoreSingle,
    })

    expect(await resolve(new Request('http://localhost/ws?sessionId=fresh'))).toEqual({
      runtimeKey: 'rt-stored',
      account,
      restoring: true,
    })
    expect(account.dbAccountId).toBe('acc-1')
    expect(restoreSingle).toHaveBeenCalledOnce()
    expect(restoreSingle.mock.calls[0]?.[0]).toEqual(entry)
  })

  it('attaches to the stored runtime key while waiting for the startup lease without launching an early login', async () => {
    const account = makeAccount()
    const entry: StoredTelegramSession = { accountId: 'acc-1', runtimeKey: 'rt-stored', session: 'sess-1' }
    const restoreSingle = vi.fn(async (_entry: StoredTelegramSession) => 'ready')
    const resolve = createOAuthRuntimeResolver({
      resolveSessionAccountId: async () => 'acc-1',
      findLiveAccount: () => undefined,
      sessions: makeStore([entry]),
      getAccount: () => account,
      hasLease: () => false,
      isStartupRestoreDone: () => false,
      isStopping: () => false,
      logger,
      restoreSingle,
    })

    expect(await resolve(new Request('http://localhost/ws?sessionId=fresh'))).toEqual({
      runtimeKey: 'rt-stored',
      account,
      restoring: true,
    })
    // Must not connect to Telegram before acquiring the runtime lease (avoids AUTH_KEY_DUPLICATED).
    expect(restoreSingle).not.toHaveBeenCalled()
  })

  it('does not attach to stored sessions during shutdown', async () => {
    const entry: StoredTelegramSession = { accountId: 'acc-1', runtimeKey: 'rt-stored', session: 'sess-1' }
    const store = makeStore([entry])
    const resolve = createOAuthRuntimeResolver({
      resolveSessionAccountId: async () => 'acc-1',
      findLiveAccount: () => undefined,
      sessions: store,
      getAccount: vi.fn(),
      hasLease: () => true,
      isStartupRestoreDone: () => true,
      isStopping: () => true,
      logger,
    })

    expect(await resolve(new Request('http://localhost/ws?sessionId=fresh'))).toBeUndefined()
    expect(store.load).not.toHaveBeenCalled()
  })
})
