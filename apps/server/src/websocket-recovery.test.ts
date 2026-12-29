// @vitest-environment node

import { useLogger } from '@guiiai/logg'
import { generateDefaultConfig } from '@tg-search/common'
import { CoreEventType, destroyCoreInstance, uiNotificationContracts } from '@tg-search/core'
import { plugin as wsPlugin } from 'crossws/server'
import { H3, serve } from 'h3'
import { expect, it } from 'vitest'

import { accountStates, findReusableSingleUserAccount } from './account'
import { setupWsRoutes, updateAccountState } from './app'

it('answers heartbeats over a real WebSocket and retains the account across reconnects', async () => {
  const app = new H3()
  setupWsRoutes(app, generateDefaultConfig())
  const server = serve(app, {
    hostname: '127.0.0.1',
    port: 0,
    plugins: [
      // @ts-expect-error - crossws extends the response at runtime
      wsPlugin({ resolve: async request => (await app.fetch(request)).crossws }),
    ],
  })
  await server.ready()
  const url = new URL('/ws?sessionId=recovery-test', server.url)
  url.protocol = 'ws:'
  const sockets: WebSocket[] = []

  function nextMessage(socket: WebSocket) {
    return new Promise<string>((resolve, reject) => {
      socket.addEventListener('message', event => resolve(String(event.data)), { once: true })
      socket.addEventListener('error', reject, { once: true })
    })
  }

  async function connect() {
    const socket = new WebSocket(url)
    sockets.push(socket)
    const handshake = JSON.parse(await nextMessage(socket))
    expect(handshake.eventa).toMatchObject({
      id: uiNotificationContracts['server:connected'].id,
      body: { sessionId: 'recovery-test', accountReady: false },
    })
    return socket
  }

  try {
    const first = await connect()
    const account = accountStates.get('recovery-test')!
    const pong = nextMessage(first)
    first.send('{"type":"server:ping"}')
    expect(await pong).toBe('{"type":"server:pong"}')
    const closed = new Promise(resolve => first.addEventListener('close', resolve, { once: true }))
    first.close()
    await closed
    const second = await connect()
    expect(accountStates.get('recovery-test')).toBe(account)
    const nextPong = nextMessage(second)
    second.send('{"type":"server:ping"}')
    expect(await nextPong).toBe('{"type":"server:pong"}')
    const readyListeners = account.ctx.emitter.listenerCount(CoreEventType.AccountReady)
    for (let attempt = 0; attempt < 20; attempt++)
      await updateAccountState(useLogger(), account, 'recovery-test', CoreEventType.AuthLogin)
    expect(account.ctx.emitter.listenerCount(CoreEventType.AccountReady)).toBe(readyListeners)
  }
  finally {
    for (const socket of sockets)
      socket.close()
    await server.close()
    const account = accountStates.get('recovery-test')
    if (account)
      await destroyCoreInstance(account.ctx)
    accountStates.delete('recovery-test')
  }
})

it('reuses an existing ready server runtime for a new browser sessionId unless mode=new is requested', async () => {
  const app = new H3()
  setupWsRoutes(app, generateDefaultConfig(), {
    resolveExistingRuntime: async () => {
      const reusable = findReusableSingleUserAccount()
      return reusable ? { ...reusable, restoring: false } : undefined
    },
  })
  const server = serve(app, {
    hostname: '127.0.0.1',
    port: 0,
    plugins: [
      // @ts-expect-error - crossws extends the response at runtime
      wsPlugin({ resolve: async request => (await app.fetch(request)).crossws }),
    ],
  })
  await server.ready()
  const sockets: WebSocket[] = []

  function collectMessages(socket: WebSocket, count: number) {
    return new Promise<Array<{ eventa?: { id?: string, body?: unknown } }>>((resolve, reject) => {
      const frames: Array<{ eventa?: { id?: string, body?: unknown } }> = []
      const onMessage = (event: MessageEvent) => {
        frames.push(JSON.parse(String(event.data)))
        if (frames.length === count) {
          socket.removeEventListener('message', onMessage)
          resolve(frames)
        }
      }
      socket.addEventListener('message', onMessage)
      socket.addEventListener('error', reject, { once: true })
    })
  }

  function wsUrl(path: string) {
    const url = new URL(path, server.url)
    url.protocol = 'ws:'
    return url
  }

  try {
    // Browser A establishes an authorized runtime on the server.
    const browserA = new WebSocket(wsUrl('/ws?sessionId=reuse-browser-a'))
    sockets.push(browserA)
    await collectMessages(browserA, 1)
    const runtimeA = accountStates.get('reuse-browser-a')!
    runtimeA.accountReady = true
    runtimeA.ctx.setCurrentAccountId('db-account-a')
    runtimeA.ctx.setMyUser({ id: '12345', name: 'Alice', username: 'alice' } as never)

    // Browser B opens with a brand-new local sessionId and should attach to Browser A's ready runtime
    // without needing a second Telegram login, receiving both server:connected(accountReady: true) and EntityMeData.
    const browserB = new WebSocket(wsUrl('/ws?sessionId=reuse-browser-b'))
    sockets.push(browserB)
    const framesB = await collectMessages(browserB, 2)
    expect(framesB[0].eventa).toMatchObject({
      id: uiNotificationContracts['server:connected'].id,
      body: { sessionId: 'reuse-browser-b', accountReady: true },
    })
    expect(framesB[1].eventa).toMatchObject({
      id: uiNotificationContracts[CoreEventType.EntityMeData].id,
      body: { id: '12345', name: 'Alice', username: 'alice' },
    })
    expect(accountStates.has('reuse-browser-b')).toBe(false)
    expect(runtimeA.activePeers.size).toBe(2)

    // Explicit add-account flow passes mode=new and gets a fresh, unready runtime instead of reusing.
    const freshLogin = new WebSocket(wsUrl('/ws?sessionId=reuse-browser-new&mode=new'))
    sockets.push(freshLogin)
    const [freshFrame] = await collectMessages(freshLogin, 1)
    expect(freshFrame.eventa).toMatchObject({
      id: uiNotificationContracts['server:connected'].id,
      body: { sessionId: 'reuse-browser-new', accountReady: false },
    })
    expect(accountStates.has('reuse-browser-new')).toBe(true)
  }
  finally {
    for (const socket of sockets)
      socket.close()
    await server.close()
    for (const key of ['reuse-browser-a', 'reuse-browser-b', 'reuse-browser-new']) {
      const account = accountStates.get(key)
      if (account)
        await destroyCoreInstance(account.ctx)
      accountStates.delete(key)
    }
  }
})
