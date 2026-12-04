// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createI18n } from 'vue-i18n'

import enLocale from '../../locales/en.json'
import koLocale from '../../locales/ko.json'
import zhCnLocale from '../../locales/zh-CN.json'

import {
  continueAccountSelection,
  decideDeviceAuthorization,
  exchangeSignInTicket,
  filterConsentChats,
  getConsentChats,
  getDeviceAuthorization,
  getServerAuthStatus,
  getServerSessionUser,
  hasChatScopedScopes,
  hasPromptValue,
  isServerAuthRoute,
  listChatGrants,
  revokeChatGrant,
  safeRedirectPath,
  saveChatGrant,
  ServerAuthError,
  submitConsent,
} from '../server-auth'

function mockFetch(handler: (url: string, init: RequestInit) => Response) {
  const calls: Array<{ url: string, init: RequestInit }> = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init })
    return handler(url, init)
  }))
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('server sign-in state', () => {
  it('distinguishes a server without OAuth from a signed-out and a signed-in one', async () => {
    // TGS_AUTH=none has no auth routes, so the session endpoint answers 404 and the bridge must start as before.
    mockFetch(() => new Response('not found', { status: 404 }))
    expect(await getServerAuthStatus()).toBe('disabled')

    mockFetch(() => Response.json(null))
    expect(await getServerAuthStatus()).toBe('signed-out')

    const calls = mockFetch(() => Response.json({ user: { id: 'user-1' }, session: {} }))
    expect(await getServerAuthStatus()).toBe('signed-in')
    expect(calls[0]).toMatchObject({ url: '/api/auth/get-session', init: { credentials: 'same-origin' } })
  })

  it('reports other server failures instead of treating them as disabled', async () => {
    mockFetch(() => Response.json({ code: 'INTERNAL', message: 'boom' }, { status: 500 }))
    await expect(getServerAuthStatus()).rejects.toBeInstanceOf(ServerAuthError)
  })
})

describe('redirect handling', () => {
  it.each([
    ['/sync', '/sync'],
    ['/chat/1?x=1', '/chat/1?x=1'],
    ['//evil.example/path', '/'],
    ['/\\evil.example', '/'],
    ['https://evil.example', '/'],
    [undefined, '/'],
  ])('keeps only same-origin paths: %s', (value, expected) => {
    expect(safeRedirectPath(value)).toBe(expected)
  })

  it('matches only the OAuth pages as public routes', () => {
    expect(isServerAuthRoute('/auth/sign-in')).toBe(true)
    expect(isServerAuthRoute('/auth/device')).toBe(true)
    expect(isServerAuthRoute('/authors')).toBe(false)
    expect(isServerAuthRoute('/login')).toBe(false)
  })
})

describe('authorization calls', () => {
  it('exchanges a sign-in ticket and returns the resumed authorization step', async () => {
    const calls = mockFetch(() => Response.json({ redirect: true, url: '/auth/consent?client_id=c&sig=s2' }))
    expect(await exchangeSignInTicket('ticket-value', 'client_id=c&sig=s')).toEqual({ redirectUrl: '/auth/consent?client_id=c&sig=s2' })
    expect(calls[0]).toMatchObject({ url: '/api/auth/sign-in/telegram-session', init: { method: 'POST' } })
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ ticket: 'ticket-value', oauth_query: 'client_id=c&sig=s' })

    mockFetch(() => Response.json({ userId: 'user-1' }))
    expect(await exchangeSignInTicket('ticket-value')).toEqual({ redirectUrl: undefined })
  })

  it('submits consent with the signed query and returns the client redirect', async () => {
    const calls = mockFetch(() => Response.json({ redirect: true, url: 'https://client.example/callback?code=c' }))
    expect(await submitConsent({ accept: true, oauthQuery: 'client_id=c&sig=s' })).toBe('https://client.example/callback?code=c')
    expect(calls[0].url).toBe('/api/auth/oauth2/consent')
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ accept: true, oauth_query: 'client_id=c&sig=s' })
  })

  it('continues account selection with selected=true and reads signed-in session user', async () => {
    const calls = mockFetch(url => url === '/api/auth/get-session'
      ? Response.json({ user: { id: 'u1', name: 'Alice' } })
      : Response.json({ redirect: true, url: '/auth/consent?client_id=c&sig=s2' }))
    expect(await getServerSessionUser()).toEqual({ id: 'u1', name: 'Alice' })
    expect(await continueAccountSelection('client_id=c&prompt=select_account&sig=s')).toBe('/auth/consent?client_id=c&sig=s2')
    expect(calls[1]).toMatchObject({ url: '/api/auth/oauth2/continue', init: { method: 'POST' } })
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ selected: true, oauth_query: 'client_id=c&prompt=select_account&sig=s' })
    expect(hasPromptValue('select_account consent', 'select_account')).toBe(true)
    expect(hasPromptValue('consent', 'select_account')).toBe(false)
    expect(hasPromptValue(undefined, 'select_account')).toBe(false)
  })

  it('requires a sign-in before looking up a device code', async () => {
    // The server answers the lookup without a session but binds the code to no one, so the page showed
    // Approve and the approval then failed with 401 ("Could not save your decision").
    const calls = mockFetch(url => url === '/api/auth/get-session' ? Response.json(null) : Response.json({ user_code: 'ABCDEFGH', status: 'pending' }))
    await expect(getDeviceAuthorization('ABCDEFGH')).rejects.toMatchObject({ status: 401 })
    expect(calls.map(call => call.url)).toEqual(['/api/auth/get-session'])
  })

  it('normalizes device codes and maps the requested scopes', async () => {
    const calls = mockFetch(url => url === '/api/auth/get-session'
      ? Response.json({ user: { id: 'user-1' } })
      : url.startsWith('/api/auth/device?')
        ? Response.json({ user_code: 'ABCDEFGH', status: 'pending', client_id: 'tgs-cli', scope: 'messages:read offline_access' })
        : Response.json({ success: true }))
    expect(await getDeviceAuthorization(' abcd-efgh ')).toEqual({ userCode: 'ABCDEFGH', status: 'pending', clientId: 'tgs-cli', scopes: ['messages:read', 'offline_access'] })
    expect(calls[1].url).toBe('/api/auth/device?user_code=ABCDEFGH')

    await decideDeviceAuthorization('abcd-efgh', false)
    expect(calls[2]).toMatchObject({ url: '/api/auth/device/deny' })
    expect(JSON.parse(calls[2].init.body as string)).toEqual({ userCode: 'ABCDEFGH' })
  })

  it('surfaces the status of a rejected call so pages can send the user to sign in', async () => {
    mockFetch(() => Response.json({ code: 'UNAUTHORIZED', message: 'Unauthorized' }, { status: 401 }))
    await expect(getDeviceAuthorization('ABCDEFGH')).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' })
  })

  it('loads consent chats, saves chat grants, lists active grants, and revokes one grant', async () => {
    const calls = mockFetch((url) => {
      if (url === '/api/auth/oauth2/consent-chats')
        return Response.json({ accountConnected: true, source: 'live', chats: [{ id: '-1001', name: 'Ops Group', type: 'supergroup' }] })
      if (url === '/api/auth/oauth2/chat-grant')
        return Response.json({ grantId: 'cg_1', allChats: false, chatIds: ['-1001'] })
      if (url === '/api/auth/oauth2/chat-grants')
        return Response.json({ grants: [{ id: 'cg_1', clientId: 'c', clientName: 'LobeHub', allChats: false, chats: [{ id: '-1001', name: 'Ops Group' }], scopes: ['messages:read'], createdAt: '2026-12-04T00:00:00.000Z' }] })
      return Response.json({ revoked: true })
    })

    expect(await getConsentChats()).toEqual({ accountConnected: true, source: 'live', chats: [{ id: '-1001', name: 'Ops Group', type: 'supergroup' }] })
    expect(await saveChatGrant({ oauthQuery: 'client_id=c&sig=s', allChats: false, chatIds: ['-1001'] })).toEqual({ grantId: 'cg_1', allChats: false, chatIds: ['-1001'] })
    expect(JSON.parse(calls[1].init.body as string)).toEqual({ oauth_query: 'client_id=c&sig=s', allChats: false, chatIds: ['-1001'] })
    expect(await listChatGrants()).toHaveLength(1)
    await revokeChatGrant('cg_1')
    expect(calls[3]).toMatchObject({ url: '/api/auth/oauth2/chat-grants/revoke', init: { method: 'POST' } })
    expect(JSON.parse(calls[3].init.body as string)).toEqual({ grantId: 'cg_1' })
  })
})

describe('chat grant helpers', () => {
  it('identifies chat-scoped resource scopes', () => {
    expect(hasChatScopedScopes(['openid', 'profile'])).toBe(false)
    expect(hasChatScopedScopes(['openid', 'messages:read'])).toBe(true)
    expect(hasChatScopedScopes(['chats:read'])).toBe(true)
    expect(hasChatScopedScopes(['media:read'])).toBe(true)
  })

  it('filters consent chats by category and search query', () => {
    const chats = [
      { id: '-1001', name: 'Engineering Group', type: 'supergroup' as const, username: 'eng_team' },
      { id: '-1002', name: 'Small Group', type: 'group' as const },
      { id: '-1003', name: 'Release News', type: 'channel' as const, username: 'releases' },
      { id: '42', name: 'Alice', type: 'user' as const, username: 'alice' },
      { id: '99', name: 'Helper Bot', type: 'bot' as const, username: 'helper_bot' },
    ]
    expect(filterConsentChats(chats, { category: 'groups' }).map(c => c.id)).toEqual(['-1001', '-1002'])
    expect(filterConsentChats(chats, { category: 'channels' }).map(c => c.id)).toEqual(['-1003'])
    expect(filterConsentChats(chats, { category: 'direct' }).map(c => c.id)).toEqual(['42', '99'])
    expect(filterConsentChats(chats, { query: '@eng_team' }).map(c => c.id)).toEqual(['-1001'])
    expect(filterConsentChats(chats, { query: '-1003' }).map(c => c.id)).toEqual(['-1003'])
  })

  it('compiles all serverAuth locale messages without vue-i18n syntax errors', () => {
    // An unescaped `@username` in a locale string triggered vue-i18n linked-message SyntaxError: 10
    // at runtime and prevented ChatGrantPicker from rendering on /auth/consent.
    const locales = { 'en': enLocale, 'zh-CN': zhCnLocale, 'ko': koLocale } as const
    const i18n = createI18n({ legacy: false, locale: 'en', messages: locales })

    function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
      return Object.entries(obj).flatMap(([key, value]) => {
        const next = prefix ? `${prefix}.${key}` : key
        return typeof value === 'object' && value !== null ? collectKeys(value as Record<string, unknown>, next) : [next]
      })
    }

    const keys = collectKeys(enLocale.serverAuth, 'serverAuth')
    for (const locale of Object.keys(locales) as Array<keyof typeof locales>) {
      i18n.global.locale.value = locale
      for (const key of keys)
        expect(() => i18n.global.t(key, { client: 'LobeHub', host: 'lobehub.com', count: 2, name: 'Alice' })).not.toThrow()
    }
  })
})
