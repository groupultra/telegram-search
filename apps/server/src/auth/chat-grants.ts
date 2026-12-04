import type { Buffer } from 'node:buffer'

import type { CoreDB, OAuthChatGrantRow } from '@tg-search/core'
import type { BetterAuthPlugin } from 'better-auth'

import type { RemoteApplication } from '../remote/application'

import { randomBytes, scrypt } from 'node:crypto'
import { promisify } from 'node:util'

import { getOAuthProviderState } from '@better-auth/oauth-provider'
import { models } from '@tg-search/core'
import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api'
import { array, boolean, maxLength, minLength, object, optional, pipe, regex, string } from 'valibot'

import { TELEGRAM_PROVIDER_ID } from './telegram-session'

/** Access-token claim naming the per-authorization chat grant (`auth_oauth_chat_grants.id`). */
export const CHAT_GRANT_ID_CLAIM = 'chat_grant_id'

const CHAT_SCOPED_RESOURCE_SCOPES = new Set(['chats:read', 'messages:read', 'media:read'])
const CONSENT_CHAT_LIMIT = 500
const LIVE_CHAT_TIMEOUT_MS = 8_000
const MAX_GRANTED_CHATS = 500
const PENDING_GRANT_TTL_MS = 15 * 60_000

const chatIdSchema = pipe(string(), regex(/^-?\d{1,20}$/))

const createChatGrantBodySchema = object({
  oauth_query: pipe(string(), minLength(1), maxLength(8192)),
  allChats: boolean(),
  chatIds: optional(pipe(array(chatIdSchema), maxLength(MAX_GRANTED_CHATS))),
})

const revokeChatGrantBodySchema = object({
  grantId: pipe(string(), minLength(1), maxLength(128)),
})

export type ChatGrantRecord = OAuthChatGrantRow
export type ConsentChatType = 'user' | 'bot' | 'channel' | 'group' | 'supergroup'

export interface ConsentChatItem {
  id: string
  name: string
  type: ConsentChatType
  username?: string
  lastMessageAt?: number
}

export interface ActiveChatGrantSummary {
  id: string
  clientId: string
  clientName: string
  clientUri?: string
  allChats: boolean
  chats: Array<{ id: string, name?: string, type?: string }>
  scopes: string[]
  createdAt: string
}

export function hasChatScopedAccess(scopes: Iterable<string>): boolean {
  for (const scope of scopes) {
    if (CHAT_SCOPED_RESOURCE_SCOPES.has(scope))
      return true
  }
  return false
}

const scryptAsync = promisify(scrypt)
const PENDING_QUERY_SALT = 'tgs:oauth-pending-query:v1'

/**
 * Interaction prompts, age checks, and Better Auth signed-query metadata that change
 * between `/oauth2/chat-grant`, `/oauth2/consent`, and Better Auth's internal
 * post-consent `authorize()` pass (for example `removePromptFromQuery(query, 'consent')`).
 */
const TRANSIENT_OAUTH_QUERY_PARAMS = new Set([
  'prompt',
  'max_age',
  'sig',
  'exp',
  'ba_iat',
  'ba_pl',
  'ba_param',
])

/**
 * Produces a deterministic representation of an OAuth authorization query containing
 * only the request's invariant parameters, so pending chat-grant lookups stay matched
 * after Better Auth strips satisfied `prompt`/`max_age` values or re-signs the query.
 */
export function canonicalizeOAuthQuery(rawQuery: string): string {
  const params = new URLSearchParams(rawQuery)
  const entries = [...params.entries()]
    .filter(([key]) => !TRANSIENT_OAUTH_QUERY_PARAMS.has(key))
    .sort(([keyA, valueA], [keyB, valueB]) => {
      if (keyA !== keyB)
        return keyA < keyB ? -1 : 1
      if (valueA !== valueB)
        return valueA < valueB ? -1 : 1
      return 0
    })

  const canonical = new URLSearchParams()
  for (const [key, value] of entries)
    canonical.append(key, value)
  return canonical.toString()
}

export async function hashOAuthQuery(rawQuery: string): Promise<string> {
  const derived = await scryptAsync(canonicalizeOAuthQuery(rawQuery), PENDING_QUERY_SALT, 32) as Buffer
  return derived.toString('hex')
}

function normalizeChatIds(chatIds: readonly string[]): string[] {
  return [...new Set(chatIds)].sort()
}

export async function findChatGrantById(db: CoreDB, grantId: string): Promise<ChatGrantRecord | undefined> {
  return models.oauthChatGrantModels.findById(db, grantId)
}

export async function findPendingChatGrant(db: CoreDB, userId: string, canonicalQuery: string): Promise<ChatGrantRecord | undefined> {
  const row = await models.oauthChatGrantModels.findLatestPending(db, userId, await hashOAuthQuery(canonicalQuery))
  if (!row || Date.now() - row.createdAt.getTime() > PENDING_GRANT_TTL_MS)
    return undefined
  return row
}

export async function createPendingChatGrant(db: CoreDB, input: {
  userId: string
  clientId: string
  canonicalQuery: string
  allChats: boolean
  chatIds: readonly string[]
}): Promise<ChatGrantRecord> {
  const normalizedChatIds = input.allChats ? [] : normalizeChatIds(input.chatIds)
  if (!input.allChats && normalizedChatIds.length === 0)
    throw new APIError('BAD_REQUEST', { code: 'EMPTY_CHAT_SELECTION', message: 'Select at least one chat or allow all chats' })

  return models.oauthChatGrantModels.createPending(db, {
    id: `cg_${randomBytes(18).toString('base64url')}`,
    userId: input.userId,
    clientId: input.clientId,
    allChats: input.allChats,
    chatIds: normalizedChatIds,
    pendingQueryHash: await hashOAuthQuery(input.canonicalQuery),
    createdAt: new Date(),
  })
}

export async function listActiveChatGrants(db: CoreDB, userId: string, accountId?: string): Promise<ActiveChatGrantSummary[]> {
  const rows = await models.oauthChatGrantModels.listActiveConsented(db, userId)
  const chatMetadata = new Map<string, { name: string, type: string }>()
  if (accountId && rows.some(row => !row.allChats && row.chatIds.length > 0)) {
    const stored = (await models.chatModels.fetchChatsByAccountId(db, accountId)).orUndefined()
    if (stored) {
      for (const chat of stored)
        chatMetadata.set(chat.chat_id, { name: chat.chat_name, type: chat.chat_type })
    }
  }

  return rows.map(row => ({
    id: row.id,
    clientId: row.clientId,
    clientName: row.clientName ?? row.clientId,
    clientUri: row.clientUri ?? undefined,
    allChats: row.allChats,
    chats: row.allChats
      ? []
      : row.chatIds.map((chatId) => {
          const meta = chatMetadata.get(chatId)
          return meta ? { id: chatId, name: meta.name, type: meta.type } : { id: chatId }
        }),
    scopes: row.scopes,
    createdAt: row.createdAt.toISOString(),
  }))
}

export async function revokeChatGrant(db: CoreDB, userId: string, grantId: string): Promise<boolean> {
  return models.oauthChatGrantModels.revoke(db, userId, grantId, new Date())
}

async function resolveUserAccountId(db: CoreDB, userId: string): Promise<string | undefined> {
  const telegramId = await models.oauthChatGrantModels.findLinkedTelegramId(db, userId, TELEGRAM_PROVIDER_ID)
  if (!telegramId)
    return undefined
  return models.accountModels.findAccountIdByPlatformUserId(db, TELEGRAM_PROVIDER_ID, telegramId)
}

async function listConsentChats(db: CoreDB, accountId: string, getApplication?: (accountId: string) => RemoteApplication): Promise<{ source: 'live' | 'stored', chats: ConsentChatItem[] }> {
  if (getApplication) {
    const live = await getApplication(accountId).listChats(
      { limit: CONSENT_CHAT_LIMIT },
      { deadlineAt: Date.now() + LIVE_CHAT_TIMEOUT_MS },
    ).catch(() => undefined)
    if (live?.ok && live.data.items.length > 0) {
      return {
        source: 'live',
        chats: live.data.items.map(chat => ({
          id: chat.id,
          name: chat.name,
          type: chat.type,
          username: chat.username,
          lastMessageAt: chat.lastMessageAt,
        })),
      }
    }
  }

  const stored = (await models.chatModels.fetchChatsByAccountId(db, accountId)).orUndefined()
  if (!stored)
    throw new APIError('INTERNAL_SERVER_ERROR', { message: 'Failed to load chats for authorization' })

  return {
    source: 'stored',
    chats: stored.slice(0, CONSENT_CHAT_LIMIT).map(chat => ({
      id: chat.chat_id,
      name: chat.chat_name,
      type: chat.chat_type,
      username: chat.chat_username ?? undefined,
      lastMessageAt: chat.dialog_date || undefined,
    })),
  }
}

export interface OAuthChatGrantsPluginOptions {
  db: CoreDB
  getApplication?: (accountId: string) => RemoteApplication
}

/**
 * Better Auth plugin adding per-chat OAuth grant selection and management endpoints:
 * - `GET /oauth2/consent-chats`: chats the signed-in user may choose on the consent screen
 * - `POST /oauth2/chat-grant`: binds the selected chat scope to the verified `oauth_query`
 * - `GET /oauth2/chat-grants`: lists active consented grants for the signed-in user
 * - `POST /oauth2/chat-grants/revoke`: revokes one grant and its tokens immediately
 */
export function oauthChatGrantsPlugin({ db, getApplication }: OAuthChatGrantsPluginOptions): BetterAuthPlugin {
  return {
    id: 'oauth-chat-grants',
    endpoints: {
      consentChats: createAuthEndpoint('/oauth2/consent-chats', {
        method: 'GET',
        use: [sessionMiddleware],
      }, async (ctx) => {
        const accountId = await resolveUserAccountId(db, ctx.context.session.user.id)
        if (!accountId)
          return ctx.json({ accountConnected: false, source: 'none' as const, chats: [] as ConsentChatItem[] })
        const { source, chats } = await listConsentChats(db, accountId, getApplication)
        return ctx.json({ accountConnected: true, source, chats })
      }),

      createChatGrant: createAuthEndpoint('/oauth2/chat-grant', {
        method: 'POST',
        body: createChatGrantBodySchema,
        use: [sessionMiddleware],
      }, async (ctx) => {
        const oauthState = await getOAuthProviderState()
        if (!oauthState?.query)
          throw new APIError('BAD_REQUEST', { code: 'MISSING_OAUTH_QUERY', message: 'Signed OAuth authorization request is required' })

        const clientId = new URLSearchParams(oauthState.query).get('client_id')
        if (!clientId)
          throw new APIError('BAD_REQUEST', { code: 'INVALID_CLIENT', message: 'client_id is required' })

        if (!await models.oauthChatGrantModels.clientExists(db, clientId))
          throw new APIError('BAD_REQUEST', { code: 'INVALID_CLIENT', message: 'Unknown OAuth client' })

        const grant = await createPendingChatGrant(db, {
          userId: ctx.context.session.user.id,
          clientId,
          canonicalQuery: oauthState.query,
          allChats: ctx.body.allChats,
          chatIds: ctx.body.chatIds ?? [],
        })
        return ctx.json({ grantId: grant.id, allChats: grant.allChats, chatIds: grant.chatIds })
      }),

      listChatGrants: createAuthEndpoint('/oauth2/chat-grants', {
        method: 'GET',
        use: [sessionMiddleware],
      }, async (ctx) => {
        const accountId = await resolveUserAccountId(db, ctx.context.session.user.id)
        const grants = await listActiveChatGrants(db, ctx.context.session.user.id, accountId)
        return ctx.json({ grants })
      }),

      revokeChatGrant: createAuthEndpoint('/oauth2/chat-grants/revoke', {
        method: 'POST',
        body: revokeChatGrantBodySchema,
        use: [sessionMiddleware],
      }, async (ctx) => {
        const revoked = await revokeChatGrant(db, ctx.context.session.user.id, ctx.body.grantId)
        if (!revoked)
          throw new APIError('NOT_FOUND', { code: 'CHAT_GRANT_NOT_FOUND', message: 'Authorization grant was not found' })
        return ctx.json({ revoked: true })
      }),
    },
  }
}
