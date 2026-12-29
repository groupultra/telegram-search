import type { UiCommandType, UiNotificationType } from '@tg-search/core'

import { CoreEventType, uiCommandContracts, uiNotificationContracts } from '@tg-search/core'
import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { useAccountStore } from '../../stores/useAccount'
import { useSessionStore } from '../../stores/useSession'
import { useWebsocketAdapter } from '../websocket'

let deliveryId = 0

class TestSocket extends EventTarget {
  static readonly OPEN = 1
  static readonly sockets: TestSocket[] = []
  readyState = 0
  sent: string[] = []
  onopen?: () => void
  onclose?: () => void
  onmessage?: (event: { data: string }) => void

  constructor(public url: string) {
    super()
    TestSocket.sockets.push(this)
  }

  open() {
    this.readyState = 1
    this.onopen?.()
  }

  close() {
    this.readyState = 3
    queueMicrotask(() => this.onclose?.())
  }

  send(data: string) {
    this.sent.push(data)
  }

  /** Delivers a UI notification the way the server sends it: as an Eventa frame. */
  async receive(type: UiNotificationType, data?: unknown) {
    await this.receiveRaw(JSON.stringify({
      deliveryId: `test-${++deliveryId}`,
      hopsRemaining: 32,
      eventa: { id: uiNotificationContracts[type].id, type: 'event', body: data },
    }))
  }

  async receiveRaw(data: string) {
    this.onmessage?.({ data })
    this.dispatchEvent(new MessageEvent('message', { data }))
    await nextTick()
  }

  /** Bodies of the UI commands of one type this socket sent. */
  commands(type: UiCommandType) {
    return this.sent
      .filter(data => data !== '{"type":"server:ping"}')
      .map(data => JSON.parse(data) as { eventa: { id: string, body?: unknown } })
      .filter(frame => frame.eventa.id === uiCommandContracts[type].eventa.id)
      .map(frame => frame.eventa.body)
  }

  logins() {
    return this.commands(CoreEventType.AuthLogin).map(data => ({ type: CoreEventType.AuthLogin, data }))
  }
}

describe('webSocket session recovery', () => {
  let pinia: ReturnType<typeof createPinia>

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', TestSocket)
    TestSocket.sockets.length = 0
    localStorage.clear()
    pinia = createPinia()
    setActivePinia(pinia)
    const sessions = useSessionStore()
    sessions.init()
    sessions.updateSession(sessions.activeSessionId!, { session: 'saved-session' })
    useWebsocketAdapter()
  })

  afterEach(() => {
    disposePinia(pinia)
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function connect(accountReady = false) {
    const socket = TestSocket.sockets.at(-1)!
    socket.open()
    await socket.receive('server:connected', {
      sessionId: useSessionStore().activeSessionId,
      accountReady,
    })
    return socket
  }

  it('reconnects after repeated transport failures without changing the stored session', async () => {
    const first = await connect()
    first.close()
    await vi.advanceTimersByTimeAsync(2000)
    expect(TestSocket.sockets).toHaveLength(2)
    TestSocket.sockets[1].close()
    await vi.advanceTimersByTimeAsync(2000)
    expect(TestSocket.sockets).toHaveLength(3)
    const recovered = await connect()
    expect(recovered.url).toBe(first.url)
    expect(recovered.logins()).toEqual([{ type: CoreEventType.AuthLogin, data: { session: 'saved-session' } }])
    expect(useSessionStore().activeSession?.session).toBe('saved-session')
  })

  it('restores a saved session on an unready server even when readiness was already false', async () => {
    const socket = await connect()
    useAccountStore().init()
    expect(socket.logins()).toHaveLength(1)
    // Every frame except the heartbeat is an Eventa frame; the legacy
    // type/data envelope and server:event:register are gone.
    expect(socket.sent.filter(data => data !== '{"type":"server:ping"}').every(data => 'deliveryId' in JSON.parse(data))).toBe(true)
  })

  it('replaces a silent connection after a missed heartbeat', async () => {
    const socket = await connect()
    await vi.advanceTimersByTimeAsync(30000)
    expect(socket.sent).toContain('{"type":"server:ping"}')
    await vi.advanceTimersByTimeAsync(12000)
    expect(TestSocket.sockets).toHaveLength(2)
  })

  it('keeps a responsive connection and resumes immediately when the network returns', async () => {
    const socket = await connect()
    await vi.advanceTimersByTimeAsync(30000)
    await socket.receiveRaw('{"type":"server:pong"}')
    await vi.advanceTimersByTimeAsync(10000)
    expect(TestSocket.sockets).toHaveLength(1)
    socket.close()
    await nextTick()
    window.dispatchEvent(new Event('online'))
    expect(TestSocket.sockets).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(2000)
    expect(TestSocket.sockets).toHaveLength(2)
  })

  it('retries consecutive login failures, and stops on invalid authorization', async () => {
    const socket = await connect()
    await socket.receive(CoreEventType.AuthError)
    await vi.advanceTimersByTimeAsync(2000)
    expect(socket.logins()).toHaveLength(2)
    await socket.receive(CoreEventType.AuthError)
    await vi.advanceTimersByTimeAsync(4000)
    expect(socket.logins()).toHaveLength(3)
    await socket.receive(CoreEventType.AuthError)
    await socket.receive(CoreEventType.AuthDisconnected)
    await vi.advanceTimersByTimeAsync(30000)
    expect(socket.logins()).toHaveLength(3)
  })

  it('does not retry a removed account or keep retry timers after disposal', async () => {
    const socket = await connect()
    await socket.receive(CoreEventType.AuthError)
    useAccountStore().handleAuth().logout()
    await nextTick()
    await vi.advanceTimersByTimeAsync(10000)
    expect(socket.logins()).toHaveLength(1)
    disposePinia(pinia)
    const count = TestSocket.sockets.length
    await vi.advanceTimersByTimeAsync(30000)
    expect(TestSocket.sockets).toHaveLength(count)
  })

  it('opens only one socket for the new account and ignores late messages from the old socket', async () => {
    const first = await connect()
    await first.receive(CoreEventType.AuthError)
    useAccountStore().handleAuth().addNewAccount()
    await nextTick()
    expect(TestSocket.sockets).toHaveLength(2)
    const second = await connect()
    await first.receive(CoreEventType.SessionUpdate, { session: 'old-account-session' })
    await vi.advanceTimersByTimeAsync(10000)
    expect(second.logins()).toHaveLength(0)
    expect(useSessionStore().activeSession?.session).toBeUndefined()
  })

  it('does not replay actions queued during an outage into the next connection', async () => {
    const socket = await connect()
    socket.close()
    await nextTick()
    expect(() => useWebsocketAdapter().sendEvent(CoreEventType.AuthLogout))
      .toThrow('WebSocket is not connected')
    await vi.advanceTimersByTimeAsync(2000)
    const recovered = await connect()
    expect(recovered.commands(CoreEventType.AuthLogout)).toEqual([])
  })

  it('removes the local session even when logout cannot reach the server', async () => {
    const socket = await connect()
    socket.close()
    await nextTick()
    expect(() => useAccountStore().handleAuth().logout()).toThrow('WebSocket is not connected')
    expect(useSessionStore().activeSession).toBeUndefined()
    await vi.advanceTimersByTimeAsync(10000)
    expect(TestSocket.sockets).toHaveLength(1)
  })

  it('does not turn an interactive phone login error into saved-session recovery', async () => {
    const socket = await connect()
    useAccountStore().handleAuth().login('+15555550123')
    await socket.receive(CoreEventType.AuthError)
    await vi.advanceTimersByTimeAsync(30000)
    expect(socket.logins()).toHaveLength(2)
    expect(useAccountStore().auth.isLoading).toBe(false)
  })

  it('reuses a server-ready session without sending AuthLogin and skips duplicate login while server is restoring', async () => {
    const readySocket = await connect(true)
    expect(readySocket.logins()).toEqual([])
    expect(useAccountStore().isReady).toBe(true)
    expect(useAccountStore().serverRestoring).toBe(false)

    // Simulate connecting while the server is restoring a stored Telegram session after restart.
    const restoringSocket = TestSocket.sockets.at(-1)!
    await restoringSocket.receive('server:connected', {
      sessionId: useSessionStore().activeSessionId,
      accountReady: false,
      restoring: true,
    })
    useAccountStore().init()
    expect(useAccountStore().serverRestoring).toBe(true)
    expect(useAccountStore().auth.isLoading).toBe(true)
    expect(restoringSocket.logins()).toEqual([])

    // Once the server finishes restoring, AccountReady transitions cleanly to ready.
    await restoringSocket.receive(CoreEventType.AccountReady, { accountId: 'acc-1' })
    expect(useAccountStore().isReady).toBe(true)
    expect(useAccountStore().serverRestoring).toBe(false)
  })

  it('unlocks manual login if server session restoration fails and marks explicit new accounts with mode=new', async () => {
    const socket = TestSocket.sockets.at(-1)!
    socket.open()
    await socket.receive('server:connected', {
      sessionId: useSessionStore().activeSessionId,
      accountReady: false,
      restoring: true,
    })
    expect(useAccountStore().serverRestoring).toBe(true)

    await socket.receive(CoreEventType.AuthError)
    expect(useAccountStore().serverRestoring).toBe(false)
    expect(useAccountStore().auth.isLoading).toBe(false)

    // Adding a new account passes mode=new so the server does not reattach to the previous account.
    useAccountStore().handleAuth().addNewAccount()
    await nextTick()
    const freshSocket = TestSocket.sockets.at(-1)!
    expect(freshSocket.url).toContain('&mode=new')
  })
})
