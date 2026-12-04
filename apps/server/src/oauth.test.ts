import type { TelegramApplication } from '@tg-search/core'
import type { JWTPayload } from 'jose'

import type { OAuthConfig } from './auth/better-auth'
import type { RemoteApplication } from './remote/application'

import { createHash } from 'node:crypto'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { authOauthChatGrantTable, authSchema, models, remoteAuditEventsTable } from '@tg-search/core'
import { H3 } from 'h3'
import { decodeJwt } from 'jose'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mockDB } from '../../../packages/core/src/db/mock'
import { accountJoinedChatsTable } from '../../../packages/core/src/schemas/account-joined-chats'
import { accountsTable } from '../../../packages/core/src/schemas/accounts'
import { joinedChatsTable } from '../../../packages/core/src/schemas/joined-chats'
import { CLI_CLIENT_ID, oauthUrls } from './auth/better-auth'
import { canonicalizeOAuthQuery, hashOAuthQuery } from './auth/chat-grants'
import { mountOAuth } from './oauth'

const publicUrl = 'http://localhost:3000'
const config: OAuthConfig = {
  mode: 'oauth',
  publicUrl,
  secret: 'synthetic-better-auth-secret-'.repeat(2),
  adminTelegramIds: new Set(),
}
const { resource } = oauthUrls(config)
const message = { id: '42', chatId: '7', senderId: '3', senderName: 'Test', timestamp: 1700000000, text: 'project progress', forward: { isForward: false }, media: [], links: [] }

/** Minimal cookie jar: Better Auth keeps OAuth state and the session in cookies. */
function cookieJar() {
  const cookies = new Map<string, string>()
  return {
    store(response: Response) {
      for (const header of response.headers.getSetCookie()) {
        const [pair] = header.split(';')
        const index = pair.indexOf('=')
        cookies.set(pair.slice(0, index), pair.slice(index + 1))
      }
    },
    header: () => [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
  }
}

async function fixture() {
  const db = await mockDB({ ...authSchema, authOauthChatGrantTable, accountsTable, joinedChatsTable, accountJoinedChatsTable, remoteAuditEventsTable })
  const searchLocalMessages = vi.fn<TelegramApplication['searchLocalMessages']>(async input => ({
    ok: true,
    data: { items: [{ ...message, chatId: input.chatIds?.[0] ?? message.chatId }], nextCursor: null },
  }))
  const listChats = vi.fn<RemoteApplication['listChats']>(async () => ({
    ok: false,
    error: { code: 'TELEGRAM_NOT_CONNECTED', message: 'Not connected', retryable: false },
  }))
  const listStoredChats = vi.fn<RemoteApplication['listStoredChats']>(async (_input, chatIds) => ({
    ok: true,
    data: { items: chatIds.map(id => ({ id, name: `Chat ${id}`, type: 'supergroup' as const })), nextCursor: null },
  }))
  const getMessages = vi.fn<TelegramApplication['getMessages']>(async input => ({
    ok: true,
    data: { source: input.source, items: [{ ...message, chatId: input.chatId }], missingIds: [] },
  }))
  const application = { searchLocalMessages, listChats, listStoredChats, getMessages } as unknown as RemoteApplication
  const getApplication = vi.fn((_accountId: string) => application)
  const app = new H3()
  const { guard, issueSignInTicket } = await mountOAuth(app, { db, config, getApplication })
  const request = (path: string, init: RequestInit = {}) => app.fetch(new Request(new URL(path, publicUrl), init))

  /** Registers a public PKCE OAuth client like ChatGPT or LobeHub. */
  async function registerPublicClient(clientId: string, name = 'Chat Client', scopes = ['offline_access', 'chats:read', 'messages:read']) {
    const now = new Date()
    await db.insert(authSchema.oauthClient).values({
      id: clientId,
      clientId,
      name,
      redirectUris: ['https://client.example/callback'],
      tokenEndpointAuthMethod: 'none',
      grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'],
      scopes,
      createdAt: now,
      updatedAt: now,
    })
    await db.insert(authSchema.oauthClientResource).values({ id: `${clientId}:mcp`, clientId, resourceId: resource, createdAt: now })
  }

  /** Completes PKCE authorization + chat-grant selection + consent + token exchange for an already signed-in session. */
  async function authorizeWithChatGrant(
    jar: ReturnType<typeof cookieJar>,
    options: { clientId: string, scope: string, allChats: boolean, chatIds?: string[], state?: string },
  ) {
    const verifier = `${options.state ?? 'v'}`.padEnd(64, 'v')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const authorize = new URLSearchParams({
      response_type: 'code',
      client_id: options.clientId,
      redirect_uri: 'https://client.example/callback',
      scope: options.scope,
      state: options.state ?? 'client-state',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      resource,
    })
    const toConsent = await request(`/api/auth/oauth2/authorize?${authorize}`, { headers: { cookie: jar.header() } })
    expect(toConsent.status).toBe(302)
    const consentUrl = new URL(toConsent.headers.get('location')!, publicUrl)
    expect(consentUrl.pathname).toBe('/auth/consent')
    const oauthQuery = consentUrl.search.slice(1)

    const grantResponse = await request('/api/auth/oauth2/chat-grant', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl },
      body: JSON.stringify({ oauth_query: oauthQuery, allChats: options.allChats, chatIds: options.chatIds }),
    })
    expect(grantResponse.status).toBe(200)
    const { grantId } = await grantResponse.json() as { grantId: string }

    const consent = await request('/api/auth/oauth2/consent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl },
      body: JSON.stringify({ accept: true, oauth_query: oauthQuery }),
    })
    expect(consent.status).toBe(200)
    const callback = new URL((await consent.json() as { url: string }).url)
    expect(callback.origin + callback.pathname).toBe('https://client.example/callback')

    const token = await request('/api/auth/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: callback.searchParams.get('code')!,
        redirect_uri: 'https://client.example/callback',
        client_id: options.clientId,
        code_verifier: verifier,
        resource,
      }).toString(),
    })
    expect(token.status).toBe(200)
    const tokens = await token.json() as { access_token: string, refresh_token?: string }
    return { grantId, ...tokens }
  }

  /** Exchanges a sign-in ticket, as the Web UI does after its MTProto login, and returns the session cookies. */
  async function exchange(ticket: string, oauthQuery?: string) {
    return request('/api/auth/sign-in/telegram-session', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'origin': publicUrl },
      body: JSON.stringify({ ticket, ...(oauthQuery ? { oauth_query: oauthQuery } : {}) }),
    })
  }

  async function signIn(telegramId: number, oauthQuery?: string) {
    const jar = cookieJar()
    const response = await exchange(await issueSignInTicket({ telegramId: String(telegramId), name: 'Test User' }), oauthQuery)
    expect(response.status).toBe(200)
    jar.store(response)
    return { jar, body: await response.json() as { userId?: string, redirect?: boolean, url?: string } }
  }

  /** Runs the device authorization grant for the CLI client as the signed-in user. */
  async function deviceToken(jar: ReturnType<typeof cookieJar>, scope: string) {
    const form = (values: Record<string, string>) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(values).toString() })
    const issued = await request('/api/auth/device/code', form({ client_id: CLI_CLIENT_ID, scope, resource }))
    expect(issued.status).toBe(200)
    const device = await issued.json() as { device_code: string, user_code: string, verification_uri: string }
    // The Web UI serves the approval page; `/login` is the Telegram MTProto login.
    expect(device.verification_uri).toBe(`${publicUrl}/auth/device`)
    const bound = await request(`/api/auth/device?user_code=${device.user_code}`, { headers: { cookie: jar.header() } })
    expect(bound.status).toBe(200)
    const approved = await request('/api/auth/device/approve', { method: 'POST', headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl }, body: JSON.stringify({ userCode: device.user_code }) })
    expect(approved.status).toBe(200)
    const token = await request('/api/auth/oauth2/token', form({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: device.device_code, client_id: CLI_CLIENT_ID }))
    expect(token.status).toBe(200)
    return (await token.json() as { access_token: string }).access_token
  }

  function mcpClient(accessToken: string) {
    const client = new Client({ name: 'oauth-flow-test', version: '0.0.0' })
    const transport = new StreamableHTTPClientTransport(new URL('/mcp', publicUrl), {
      fetch: async (url, init) => app.fetch(new Request(url, init)),
      requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
    })
    return { client, connect: () => client.connect(transport) }
  }

  return {
    db,
    app,
    request,
    guard,
    issueSignInTicket,
    exchange,
    signIn,
    deviceToken,
    mcpClient,
    getApplication,
    searchLocalMessages,
    listChats,
    listStoredChats,
    getMessages,
    registerPublicClient,
    authorizeWithChatGrant,
  }
}

describe('oAuth authorization, MCP, and remote API', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('publishes protected-resource metadata and challenges requests without a token', async () => {
    const f = await fixture()
    const metadata = await f.request('/.well-known/oauth-protected-resource/mcp')
    expect(metadata.status).toBe(200)
    // ChatGPT requested every listed scope; listing `database:admin`, which self-registered clients may not
    // hold, failed its authorization with invalid_scope before the sign-in page.
    expect(await metadata.json()).toMatchObject({ resource, authorization_servers: [`${publicUrl}/api/auth`], scopes_supported: ['chats:read', 'messages:read', 'media:read'] })
    const serverMetadata = await (await f.request('/.well-known/oauth-authorization-server/api/auth')).json() as { scopes_supported: string[] }
    expect(serverMetadata.scopes_supported).not.toContain('database:admin')

    const unauthorized = await f.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', 'accept': 'application/json, text/event-stream' }, body: '{}' })
    expect(unauthorized.status).toBe(401)
    expect(unauthorized.headers.get('www-authenticate')).toContain('resource_metadata=')

    const remote = await f.request('/v1/remote/messages.search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(remote.status).toBe(401)
    expect(f.getApplication).not.toHaveBeenCalled()
  })

  it('signs in with a ticket from the MTProto login and keys the account by the Telegram ID', async () => {
    const f = await fixture()
    const first = await f.signIn(987654321)
    const [user] = await f.db.select().from(authSchema.user)
    expect(user).toMatchObject({ id: first.body.userId, email: 'tg-987654321@users.telegram.invalid', emailVerified: false, name: 'Test User' })
    const [account] = await f.db.select().from(authSchema.account)
    expect(account).toMatchObject({ providerId: 'telegram', accountId: '987654321', userId: user.id })
    expect(first.jar.header()).toContain('session_token')
    expect(await (await f.request('/api/auth/get-session', { headers: { cookie: first.jar.header() } })).json()).toMatchObject({ user: { id: user.id } })

    // A later login of the same Telegram account signs in to the same user.
    const second = await f.signIn(987654321)
    expect(second.body.userId).toBe(user.id)
    expect(await f.db.select().from(authSchema.user)).toHaveLength(1)
  })

  it('accepts each ticket once and rejects forged or expired tickets', async () => {
    const f = await fixture()
    const ticket = await f.issueSignInTicket({ telegramId: '987654321' })
    expect((await f.exchange(ticket)).status).toBe(200)
    // A replayed ticket would let anyone who saw it sign in as that Telegram user.
    expect((await f.exchange(ticket)).status).toBe(401)
    expect((await f.exchange('A'.repeat(43))).status).toBe(401)

    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const stale = await f.issueSignInTicket({ telegramId: '987654321' })
      vi.setSystemTime(Date.now() + 121_000)
      expect((await f.exchange(stale)).status).toBe(401)
    }
    finally {
      vi.useRealTimers()
    }
    // Only a hash of the ticket is stored, so a database reader cannot replay it.
    const rows = await f.db.select().from(authSchema.verification)
    expect(rows.every(row => !row.identifier.includes(ticket))).toBe(true)
  })

  it('resumes an MCP client authorization after sign-in and issues a token through consent', async () => {
    const f = await fixture()
    // A public client like ChatGPT, registered directly instead of through a metadata document.
    const now = new Date()
    await f.db.insert(authSchema.oauthClient).values({ id: 'chat-client', clientId: 'chat-client', name: 'Chat Client', redirectUris: ['https://client.example/callback'], tokenEndpointAuthMethod: 'none', grantTypes: ['authorization_code', 'refresh_token'], responseTypes: ['code'], scopes: ['offline_access', 'messages:read'], createdAt: now, updatedAt: now })
    await f.db.insert(authSchema.oauthClientResource).values({ id: 'chat-client:mcp', clientId: 'chat-client', resourceId: resource, createdAt: now })
    const verifier = 'v'.repeat(64)
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const authorize = new URLSearchParams({ response_type: 'code', client_id: 'chat-client', redirect_uri: 'https://client.example/callback', scope: 'messages:read', state: 'client-state', code_challenge: challenge, code_challenge_method: 'S256', resource })

    const toSignIn = await f.request(`/api/auth/oauth2/authorize?${authorize}`)
    expect(toSignIn.status).toBe(302)
    const signInUrl = new URL(toSignIn.headers.get('location')!, publicUrl)
    expect(signInUrl.pathname).toBe('/auth/sign-in')

    // The provider resumes the authorization request once the ticket sign-in sets the session cookie.
    const { jar, body } = await f.signIn(987654321, signInUrl.search.slice(1))
    expect(body.redirect).toBe(true)
    const consentUrl = new URL(body.url!, publicUrl)
    expect(consentUrl.pathname).toBe('/auth/consent')

    // Submitting consent before selecting a chat scope fails closed and sends the user back to `/auth/consent`.
    const withoutGrant = await f.request('/api/auth/oauth2/consent', { method: 'POST', headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl }, body: JSON.stringify({ accept: true, oauth_query: consentUrl.search.slice(1) }) })
    expect(withoutGrant.status).toBe(200)
    const retryUrl = new URL((await withoutGrant.json() as { url: string }).url, publicUrl)
    expect(retryUrl.pathname).toBe('/auth/consent')

    // Recording the chat grant binds this authorization to the chosen chat scope before consent completes.
    const grantResponse = await f.request('/api/auth/oauth2/chat-grant', { method: 'POST', headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl }, body: JSON.stringify({ oauth_query: retryUrl.search.slice(1), allChats: true }) })
    expect(grantResponse.status).toBe(200)
    const { grantId } = await grantResponse.json() as { grantId: string }

    const consent = await f.request('/api/auth/oauth2/consent', { method: 'POST', headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl }, body: JSON.stringify({ accept: true, oauth_query: retryUrl.search.slice(1) }) })
    expect(consent.status).toBe(200)
    const callback = new URL((await consent.json() as { url: string }).url)
    expect(callback.origin + callback.pathname).toBe('https://client.example/callback')
    expect(callback.searchParams.get('state')).toBe('client-state')

    // A tampered authorization request fails the provider's signature check before the ticket is spent.
    const forged = signInUrl.search.slice(1).replace('scope=messages%3Aread', 'scope=database%3Aadmin')
    const ticket = await f.issueSignInTicket({ telegramId: '987654321' })
    expect((await f.exchange(ticket, forged)).status).toBe(400)
    expect((await f.exchange(ticket)).status).toBe(200)

    const token = await f.request('/api/auth/oauth2/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: callback.searchParams.get('code')!, redirect_uri: 'https://client.example/callback', client_id: 'chat-client', code_verifier: verifier, resource }).toString() })
    expect(token.status).toBe(200)
    expect(decodeJwt((await token.json() as { access_token: string }).access_token)).toMatchObject({ aud: resource, azp: 'chat-client', telegram_id: '987654321', chat_grant_id: grantId })
  })

  it('issues an audience-bound JWT through the device grant and serves MCP tools for the owner account', async () => {
    const f = await fixture()
    const { jar } = await f.signIn(987654321)
    const accessToken = await f.deviceToken(jar, 'messages:read offline_access')
    const claims: JWTPayload = decodeJwt(accessToken)
    expect(claims).toMatchObject({ aud: resource, azp: CLI_CLIENT_ID, telegram_id: '987654321', scope: 'messages:read offline_access' })

    const account = await models.accountModels.recordAccount(f.db, 'telegram', '987654321')
    const { client, connect } = f.mcpClient(accessToken)
    await connect()
    const tools = (await client.listTools()).tools.map(tool => tool.name)
    // Only the granted scope's tools are listed: no chats, media, or database administration.
    expect(tools).toContain('messages_search')
    expect(tools).not.toContain('chats_list')
    expect(tools).not.toContain('database_indexes_drop')

    const result = await client.callTool({ name: 'messages_search', arguments: { query: 'progress' } })
    expect(result.isError).toBe(false)
    expect(result.structuredContent).toMatchObject({ items: [expect.objectContaining({ id: '42' })] })
    expect(f.getApplication).toHaveBeenCalledWith(account.id)

    const invalid = await client.callTool({ name: 'messages_search', arguments: { query: 42 } })
    expect(invalid.isError).toBe(true)
    expect(invalid.structuredContent).toMatchObject({ ok: false, error: { code: 'INVALID_ARGUMENT' } })

    const audit = await f.db.select().from(remoteAuditEventsTable)
    expect(audit.map(row => [row.credential_id, row.account_id, row.method, row.decision])).toEqual([
      [CLI_CLIENT_ID, account.id, 'messages.search', 'allowed'],
      [CLI_CLIENT_ID, account.id, 'messages.search', 'denied'],
    ])
    await client.close()

    const remote = await f.request('/v1/remote/messages.search', { method: 'POST', headers: { 'authorization': `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ query: 'progress' }) })
    expect(remote.status).toBe(200)
    const denied = await f.request('/v1/remote/chats.list', { method: 'POST', headers: { 'authorization': `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: '{}' })
    expect(denied.status).toBe(403)
  })

  it('hides internal failures from MCP clients', async () => {
    const f = await fixture()
    const { jar } = await f.signIn(987654321)
    const accessToken = await f.deviceToken(jar, 'messages:read')
    await models.accountModels.recordAccount(f.db, 'telegram', '987654321')
    // The SDK forwards a thrown error's message; a database error can carry SQL and account IDs.
    f.searchLocalMessages.mockRejectedValueOnce(new Error('select * from chat_messages where account_id = $1'))
    const { client, connect } = f.mcpClient(accessToken)
    await connect()
    const result = await client.callTool({ name: 'messages_search', arguments: { query: 'progress' } })
    expect(result.isError).toBe(true)
    expect(result.structuredContent).toMatchObject({ ok: false, error: { code: 'INTERNAL_ERROR' } })
    expect(JSON.stringify(result)).not.toContain('chat_messages')
    await client.close()
  })

  it('keeps device login working after TGS_PUBLIC_URL changes', async () => {
    // The CLI client's resource link used one fixed row; after a URL change it pointed at the old resource
    // and every device login failed with invalid_target.
    const f = await fixture()
    const movedUrl = 'http://localhost:3001'
    const moved = { ...config, publicUrl: movedUrl }
    const app = new H3()
    await mountOAuth(app, { db: f.db, config: moved, getApplication: f.getApplication })
    const issued = await app.fetch(new Request(`${movedUrl}/api/auth/device/code`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: CLI_CLIENT_ID, scope: 'messages:read', resource: oauthUrls(moved).resource }).toString(),
    }))
    expect(issued.status).toBe(200)
  })

  it('refuses a token whose Telegram user has not connected an account on this server', async () => {
    const f = await fixture()
    const { jar } = await f.signIn(111111111)
    const accessToken = await f.deviceToken(jar, 'messages:read')
    // Another user's account exists; the tenancy rule must not fall back to it.
    await models.accountModels.recordAccount(f.db, 'telegram', '987654321')
    const response = await f.request('/v1/remote/messages.search', { method: 'POST', headers: { 'authorization': `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: '{}' })
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ ok: false, error: { code: 'TELEGRAM_NOT_CONNECTED' } })
    expect(f.getApplication).not.toHaveBeenCalled()
  })

  it('drops database administration from a non-administrator token', async () => {
    const f = await fixture()
    const { jar } = await f.signIn(987654321)
    const accessToken = await f.deviceToken(jar, 'messages:read database:admin')
    await models.accountModels.recordAccount(f.db, 'telegram', '987654321')
    const response = await f.request('/v1/remote/database.vector.get', { method: 'POST', headers: { 'authorization': `Bearer ${accessToken}`, 'content-type': 'application/json' }, body: '{}' })
    expect(response.status).toBe(403)
  })

  it('requires a session for Web media routes and keeps the WebSocket open for the Telegram login', async () => {
    const f = await fixture()
    const guard = f.guard.requireSession(['/v1/photos/'])
    const app = new H3().use(guard).get('/v1/photos/:id', () => 'photo')
    expect((await app.fetch(new Request(`${publicUrl}/v1/photos/1`))).status).toBe(401)

    const { jar: alice } = await f.signIn(987654321)
    const photo = await app.fetch(new Request(`${publicUrl}/v1/photos/1`, { headers: { cookie: alice.header() } }))
    expect(photo.status).toBe(200)

    // Signing in happens over the WebSocket, so a signed-out browser must be able to open it.
    await f.guard.authorizeWebSocket(new Request(`${publicUrl}/ws?sessionId=s1`))
    await f.guard.authorizeWebSocket(new Request(`${publicUrl}/ws?sessionId=s1`, { headers: { origin: publicUrl } }))
    // A page on another origin must not drive a user's Telegram runtime; crossws only honors a thrown Response.
    const crossOrigin = f.guard.authorizeWebSocket(new Request(`${publicUrl}/ws?sessionId=s1`, { headers: { origin: 'https://evil.localhost:3000' } }))
    await expect(crossOrigin).rejects.toBeInstanceOf(Response)
    await expect(f.guard.authorizeWebSocket(new Request(`${publicUrl}/ws?sessionId=s1`, { headers: { origin: 'https://evil.localhost:3000' } }))).rejects.toMatchObject({ status: 403 })
  })

  it('scopes MCP and REST tokens to selected chats, isolates repeated grants for the same client, preserves scope on refresh, and supports per-grant revocation', async () => {
    const f = await fixture()
    await f.registerPublicClient('lobehub-client', 'LobeHub')
    const { jar: alice } = await f.signIn(987654321)
    const { jar: bob } = await f.signIn(111111111)
    const account = await models.accountModels.recordAccount(f.db, 'telegram', '987654321')
    await models.chatModels.recordChats(f.db, [
      { id: -1001, name: 'Engineering Group', type: 'supergroup', lastMessageDate: new Date(1700000000000) },
      { id: -1002, name: 'Product Group', type: 'supergroup', lastMessageDate: new Date(1700000100000) },
      { id: 555, name: 'Private DM', type: 'user', lastMessageDate: new Date(1700000200000) },
    ], account.id)

    // Stored fallback works even when live Telegram dialogs are not connected.
    const storedChats = await f.request('/api/auth/oauth2/consent-chats', { headers: { cookie: alice.header() } })
    expect(storedChats.status).toBe(200)
    expect(await storedChats.json()).toMatchObject({
      accountConnected: true,
      source: 'stored',
      chats: expect.arrayContaining([
        expect.objectContaining({ id: '-1001', name: 'Engineering Group', type: 'supergroup' }),
        expect.objectContaining({ id: '-1002', name: 'Product Group', type: 'supergroup' }),
      ]),
    })

    // Live dialogs take precedence when available.
    f.listChats.mockResolvedValueOnce({
      ok: true,
      data: { items: [{ id: '-1001', name: 'Engineering Group Live', type: 'supergroup' }], nextCursor: null },
    })
    const liveChats = await f.request('/api/auth/oauth2/consent-chats', { headers: { cookie: alice.header() } })
    expect(liveChats.status).toBe(200)
    expect(await liveChats.json()).toMatchObject({
      accountConnected: true,
      source: 'live',
      chats: [{ id: '-1001', name: 'Engineering Group Live', type: 'supergroup' }],
    })

    // Rejects empty chat selections when allChats is false.
    const authorizeCheck = new URLSearchParams({
      response_type: 'code',
      client_id: 'lobehub-client',
      redirect_uri: 'https://client.example/callback',
      scope: 'chats:read messages:read',
      state: 'empty-check',
      code_challenge: createHash('sha256').update('e'.repeat(64)).digest('base64url'),
      code_challenge_method: 'S256',
      resource,
    })
    const emptyRedirect = await f.request(`/api/auth/oauth2/authorize?${authorizeCheck}`, { headers: { cookie: alice.header() } })
    const emptyQuery = new URL(emptyRedirect.headers.get('location')!, publicUrl).search.slice(1)
    const emptyGrant = await f.request('/api/auth/oauth2/chat-grant', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': alice.header(), 'origin': publicUrl },
      body: JSON.stringify({ oauth_query: emptyQuery, allChats: false, chatIds: [] }),
    })
    expect(emptyGrant.status).toBe(400)

    // First authorization for LobeHub: only Engineering Group (-1001).
    const grantA = await f.authorizeWithChatGrant(alice, {
      clientId: 'lobehub-client',
      scope: 'chats:read messages:read offline_access',
      allChats: false,
      chatIds: ['-1001'],
      state: 'group-a',
    })
    // Second authorization for the SAME client: only Product Group (-1002).
    const grantB = await f.authorizeWithChatGrant(alice, {
      clientId: 'lobehub-client',
      scope: 'chats:read messages:read offline_access',
      allChats: false,
      chatIds: ['-1002'],
      state: 'group-b',
    })
    expect(grantA.grantId).not.toBe(grantB.grantId)
    expect(decodeJwt(grantA.access_token)).toMatchObject({ chat_grant_id: grantA.grantId })
    expect(decodeJwt(grantB.access_token)).toMatchObject({ chat_grant_id: grantB.grantId })

    // Token A reads -1001, auto-scopes search to ['-1001'], lists only -1001, and is denied on -1002 and Private DM.
    const { client: mcpA, connect: connectA } = f.mcpClient(grantA.access_token)
    await connectA()
    const allowedSearchA = await mcpA.callTool({ name: 'messages_search', arguments: { query: 'hello' } })
    expect(allowedSearchA.isError).toBe(false)
    expect(f.searchLocalMessages).toHaveBeenLastCalledWith(expect.objectContaining({ chatIds: ['-1001'] }), expect.anything())

    const deniedChatA = await mcpA.callTool({ name: 'messages_get', arguments: { source: 'local', chatId: '-1002', messageIds: ['1'] } })
    expect(deniedChatA.isError).toBe(true)
    expect(deniedChatA.structuredContent).toMatchObject({ ok: false, error: { code: 'PERMISSION_DENIED' } })

    const deniedDmA = await mcpA.callTool({ name: 'messages_get', arguments: { source: 'local', chatId: '555', messageIds: ['1'] } })
    expect(deniedDmA.isError).toBe(true)

    const listedA = await mcpA.callTool({ name: 'chats_list', arguments: {} })
    expect(listedA.isError).toBe(false)
    expect(listedA.structuredContent).toMatchObject({ items: [expect.objectContaining({ id: '-1001' })] })
    await mcpA.close()

    // Token B reads -1002 and cannot read -1001.
    const allowedB = await f.request('/v1/remote/messages.get', {
      method: 'POST',
      headers: { 'authorization': `Bearer ${grantB.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'local', chatId: '-1002', messageIds: ['1'] }),
    })
    expect(allowedB.status).toBe(200)
    const deniedB = await f.request('/v1/remote/messages.get', {
      method: 'POST',
      headers: { 'authorization': `Bearer ${grantB.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'local', chatId: '-1001', messageIds: ['1'] }),
    })
    expect(deniedB.status).toBe(403)

    // Refreshing Token A keeps the exact same chat_grant_id and chat restriction.
    expect(grantA.refresh_token).toBeTruthy()
    const refreshed = await f.request('/api/auth/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: grantA.refresh_token!,
        client_id: 'lobehub-client',
        resource,
      }).toString(),
    })
    expect(refreshed.status).toBe(200)
    const refreshedTokens = await refreshed.json() as { access_token: string, refresh_token?: string }
    expect(decodeJwt(refreshedTokens.access_token)).toMatchObject({ chat_grant_id: grantA.grantId })
    expect((await f.request('/v1/remote/messages.get', {
      method: 'POST',
      headers: { 'authorization': `Bearer ${refreshedTokens.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'local', chatId: '-1002', messageIds: ['1'] }),
    })).status).toBe(403)

    // Active grant listing shows both grants with resolved chat names.
    const listResponse = await f.request('/api/auth/oauth2/chat-grants', { headers: { cookie: alice.header() } })
    expect(listResponse.status).toBe(200)
    const { grants } = await listResponse.json() as { grants: Array<{ id: string, clientName: string, allChats: boolean, chats: Array<{ id: string, name?: string }> }> }
    expect(grants).toHaveLength(2)
    expect(grants).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: grantA.grantId, clientName: 'LobeHub', allChats: false, chats: [expect.objectContaining({ id: '-1001', name: 'Engineering Group' })] }),
      expect.objectContaining({ id: grantB.grantId, clientName: 'LobeHub', allChats: false, chats: [expect.objectContaining({ id: '-1002', name: 'Product Group' })] }),
    ]))

    // Another user cannot revoke Alice's grant.
    const foreignRevoke = await f.request('/api/auth/oauth2/chat-grants/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': bob.header(), 'origin': publicUrl },
      body: JSON.stringify({ grantId: grantA.grantId }),
    })
    expect(foreignRevoke.status).toBe(404)

    // Revoking Grant A immediately rejects Grant A tokens and refresh while leaving Grant B intact.
    const revokeA = await f.request('/api/auth/oauth2/chat-grants/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': alice.header(), 'origin': publicUrl },
      body: JSON.stringify({ grantId: grantA.grantId }),
    })
    expect(revokeA.status).toBe(200)

    const revokedCall = await f.request('/v1/remote/messages.get', {
      method: 'POST',
      headers: { 'authorization': `Bearer ${refreshedTokens.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'local', chatId: '-1001', messageIds: ['1'] }),
    })
    expect(revokedCall.status).toBe(401)
    expect(await revokedCall.json()).toMatchObject({ ok: false, error: { code: 'CHAT_GRANT_REVOKED' } })

    if (refreshedTokens.refresh_token) {
      const revokedRefresh = await f.request('/api/auth/oauth2/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshedTokens.refresh_token,
          client_id: 'lobehub-client',
          resource,
        }).toString(),
      })
      expect(revokedRefresh.status).toBe(400)
    }

    // Grant B for the same client still works unaffected.
    const stillAllowedB = await f.request('/v1/remote/messages.get', {
      method: 'POST',
      headers: { 'authorization': `Bearer ${grantB.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'local', chatId: '-1002', messageIds: ['1'] }),
    })
    expect(stillAllowedB.status).toBe(200)
  })

  it('supports prompt=select_account for both signed-out and signed-in clients before continuing to chat consent', async () => {
    // Better Auth advertises `select_account` in `prompt_values_supported`, and clients that pass
    // `prompt=select_account` failed with `unsupported_prompt_select_account` when `selectAccount` was unset.
    const f = await fixture()
    await f.registerPublicClient('select-client', 'Select Client')
    const verifier = 's'.repeat(64)
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const authorize = new URLSearchParams({
      response_type: 'code',
      client_id: 'select-client',
      redirect_uri: 'https://client.example/callback',
      scope: 'chats:read messages:read',
      state: 'select-state',
      prompt: 'select_account',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      resource,
    })

    // Signed-out user: redirects to `/auth/sign-in`, then sign-in resumes straight to `/auth/consent`.
    const signedOutRedirect = await f.request(`/api/auth/oauth2/authorize?${authorize}`)
    expect(signedOutRedirect.status).toBe(302)
    const signInUrl = new URL(signedOutRedirect.headers.get('location')!, publicUrl)
    expect(signInUrl.pathname).toBe('/auth/sign-in')
    const { jar, body: resumed } = await f.signIn(987654321, signInUrl.search.slice(1))
    expect(resumed.redirect).toBe(true)
    expect(new URL(resumed.url!, publicUrl).pathname).toBe('/auth/consent')

    // Signed-in user with `prompt=select_account`: redirects to `/auth/sign-in`, then `/oauth2/continue`
    // with `{ selected: true }` advances to `/auth/consent` where per-chat selection completes the flow.
    const signedInRedirect = await f.request(`/api/auth/oauth2/authorize?${authorize}`, { headers: { cookie: jar.header() } })
    expect(signedInRedirect.status).toBe(302)
    const selectUrl = new URL(signedInRedirect.headers.get('location')!, publicUrl)
    expect(selectUrl.pathname).toBe('/auth/sign-in')

    const continued = await f.request('/api/auth/oauth2/continue', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl },
      body: JSON.stringify({ selected: true, oauth_query: selectUrl.search.slice(1) }),
    })
    expect(continued.status).toBe(200)
    const consentUrl = new URL((await continued.json() as { url: string }).url, publicUrl)
    expect(consentUrl.pathname).toBe('/auth/consent')

    const grantResponse = await f.request('/api/auth/oauth2/chat-grant', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl },
      body: JSON.stringify({ oauth_query: consentUrl.search.slice(1), allChats: false, chatIds: ['-1001'] }),
    })
    expect(grantResponse.status).toBe(200)
    const { grantId } = await grantResponse.json() as { grantId: string }

    const consent = await f.request('/api/auth/oauth2/consent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl },
      body: JSON.stringify({ accept: true, oauth_query: consentUrl.search.slice(1) }),
    })
    expect(consent.status).toBe(200)
    const callback = new URL((await consent.json() as { url: string }).url)
    expect(callback.origin + callback.pathname).toBe('https://client.example/callback')

    const token = await f.request('/api/auth/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: callback.searchParams.get('code')!,
        redirect_uri: 'https://client.example/callback',
        client_id: 'select-client',
        code_verifier: verifier,
        resource,
      }).toString(),
    })
    expect(token.status).toBe(200)
    expect(decodeJwt((await token.json() as { access_token: string }).access_token)).toMatchObject({
      aud: resource,
      azp: 'select-client',
      telegram_id: '987654321',
      chat_grant_id: grantId,
    })
  })

  it('completes consent on the first click when prompt includes consent (e.g. prompt=select_account consent or prompt=consent)', async () => {
    // Regression test: Better Auth strips `prompt=consent` (and `prompt=login`/`max_age`) inside
    // `/oauth2/consent` before running its internal `authorize()` pass. Previously `hashOAuthQuery`
    // hashed the raw query verbatim, so `postLogin.shouldRedirect` missed the pending chat grant and
    // bounced the user back to `/auth/consent` while leaving an orphaned consent row behind.
    const f = await fixture()
    await f.registerPublicClient('lobehub-client', 'LobeHub', ['openid', 'profile', 'offline_access', 'chats:read', 'messages:read', 'media:read'])
    const { jar } = await f.signIn(987654321)
    await models.accountModels.recordAccount(f.db, 'telegram', '987654321')

    const verifierA = 'a'.repeat(64)
    const challengeA = createHash('sha256').update(verifierA).digest('base64url')
    const combinedAuthorize = new URLSearchParams({
      response_type: 'code',
      client_id: 'lobehub-client',
      redirect_uri: 'https://client.example/callback',
      scope: 'chats:read messages:read media:read offline_access openid profile',
      state: 'lobehub-combined',
      prompt: 'select_account consent',
      code_challenge: challengeA,
      code_challenge_method: 'S256',
      resource,
    })

    const toSelectAccount = await f.request(`/api/auth/oauth2/authorize?${combinedAuthorize}`, { headers: { cookie: jar.header() } })
    expect(toSelectAccount.status).toBe(302)
    const signInUrl = new URL(toSelectAccount.headers.get('location')!, publicUrl)
    expect(signInUrl.pathname).toBe('/auth/sign-in')

    const continued = await f.request('/api/auth/oauth2/continue', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl },
      body: JSON.stringify({ selected: true, oauth_query: signInUrl.search.slice(1) }),
    })
    expect(continued.status).toBe(200)
    const consentUrl = new URL((await continued.json() as { url: string }).url, publicUrl)
    expect(consentUrl.pathname).toBe('/auth/consent')
    expect(consentUrl.searchParams.get('prompt')).toBe('consent')

    const grantResponse = await f.request('/api/auth/oauth2/chat-grant', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl },
      body: JSON.stringify({ oauth_query: consentUrl.search.slice(1), allChats: false, chatIds: ['-1001'] }),
    })
    expect(grantResponse.status).toBe(200)
    const { grantId } = await grantResponse.json() as { grantId: string }

    const consent = await f.request('/api/auth/oauth2/consent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl },
      body: JSON.stringify({ accept: true, oauth_query: consentUrl.search.slice(1) }),
    })
    expect(consent.status).toBe(200)
    const callback = new URL((await consent.json() as { url: string }).url, publicUrl)
    expect(callback.origin + callback.pathname).toBe('https://client.example/callback')
    expect(callback.searchParams.get('code')).toBeTruthy()
    expect(await f.db.select().from(authSchema.oauthConsent)).toHaveLength(1)
    expect(await f.db.select().from(authOauthChatGrantTable)).toHaveLength(1)

    const tokenResponse = await f.request('/api/auth/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: callback.searchParams.get('code')!,
        redirect_uri: 'https://client.example/callback',
        client_id: 'lobehub-client',
        code_verifier: verifierA,
        resource,
      }).toString(),
    })
    expect(tokenResponse.status).toBe(200)
    const { access_token: accessToken } = await tokenResponse.json() as { access_token: string }
    expect(decodeJwt(accessToken)).toMatchObject({ chat_grant_id: grantId })
    expect((await f.request('/v1/remote/messages.get', {
      method: 'POST',
      headers: { 'authorization': `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'local', chatId: '-1001', messageIds: ['1'] }),
    })).status).toBe(200)
    expect((await f.request('/v1/remote/messages.get', {
      method: 'POST',
      headers: { 'authorization': `Bearer ${accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'local', chatId: '-1002', messageIds: ['1'] }),
    })).status).toBe(403)

    // Direct `prompt=consent` (without `select_account`) also completes in a single click.
    const verifierB = 'b'.repeat(64)
    const challengeB = createHash('sha256').update(verifierB).digest('base64url')
    const directConsentAuthorize = new URLSearchParams({
      response_type: 'code',
      client_id: 'lobehub-client',
      redirect_uri: 'https://client.example/callback',
      scope: 'chats:read messages:read',
      state: 'direct-consent',
      prompt: 'consent',
      code_challenge: challengeB,
      code_challenge_method: 'S256',
      resource,
    })
    const directRedirect = await f.request(`/api/auth/oauth2/authorize?${directConsentAuthorize}`, { headers: { cookie: jar.header() } })
    expect(directRedirect.status).toBe(302)
    const directConsentUrl = new URL(directRedirect.headers.get('location')!, publicUrl)
    expect(directConsentUrl.pathname).toBe('/auth/consent')

    expect((await f.request('/api/auth/oauth2/chat-grant', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl },
      body: JSON.stringify({ oauth_query: directConsentUrl.search.slice(1), allChats: true }),
    })).status).toBe(200)
    const directConsent = await f.request('/api/auth/oauth2/consent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cookie': jar.header(), 'origin': publicUrl },
      body: JSON.stringify({ accept: true, oauth_query: directConsentUrl.search.slice(1) }),
    })
    expect(directConsent.status).toBe(200)
    const directCallback = new URL((await directConsent.json() as { url: string }).url, publicUrl)
    expect(directCallback.origin + directCallback.pathname).toBe('https://client.example/callback')
  })

  it('canonicalizes OAuth queries independently of transient prompt, max_age, signing params, and key order', async () => {
    const withPromptAndSigning = 'state=abc&client_id=c1&prompt=select_account+consent&max_age=60&scope=chats%3Aread+openid&ba_iat=123&ba_pl=sess1&ba_param=prompt&ba_param=state&exp=999&sig=deadbeef&resource=https%3A%2F%2Ftgs.example%2Fmcp'
    const strippedReordered = 'resource=https%3A%2F%2Ftgs.example%2Fmcp&scope=chats%3Aread+openid&client_id=c1&state=abc'
    const differentState = 'resource=https%3A%2F%2Ftgs.example%2Fmcp&scope=chats%3Aread+openid&client_id=c1&state=xyz'

    expect(canonicalizeOAuthQuery(withPromptAndSigning)).toBe(canonicalizeOAuthQuery(strippedReordered))
    expect(await hashOAuthQuery(withPromptAndSigning)).toBe(await hashOAuthQuery(strippedReordered))
    expect(await hashOAuthQuery(withPromptAndSigning)).not.toBe(await hashOAuthQuery(differentState))
  })
})
