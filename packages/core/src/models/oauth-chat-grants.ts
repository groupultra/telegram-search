import type { CoreDB } from '../db'

import { and, desc, eq, isNull } from 'drizzle-orm'

import { authOauthChatGrantTable, authOauthClientTable, authSchema } from '../schemas/auth'

export interface OAuthChatGrantRow {
  id: string
  userId: string
  clientId: string
  allChats: boolean
  chatIds: string[]
  pendingQueryHash: string | null
  createdAt: Date
  revokedAt: Date | null
}

export interface ActiveOAuthChatGrantRow {
  id: string
  clientId: string
  clientName: string | null
  clientUri: string | null
  allChats: boolean
  chatIds: string[]
  scopes: string[]
  createdAt: Date
}

async function findById(db: CoreDB, grantId: string): Promise<OAuthChatGrantRow | undefined> {
  const [row] = await db
    .select()
    .from(authOauthChatGrantTable)
    .where(eq(authOauthChatGrantTable.id, grantId))
    .limit(1)
  return row
}

async function findLatestPending(db: CoreDB, userId: string, pendingQueryHash: string): Promise<OAuthChatGrantRow | undefined> {
  const [row] = await db
    .select()
    .from(authOauthChatGrantTable)
    .where(and(
      eq(authOauthChatGrantTable.userId, userId),
      eq(authOauthChatGrantTable.pendingQueryHash, pendingQueryHash),
      isNull(authOauthChatGrantTable.revokedAt),
    ))
    .orderBy(desc(authOauthChatGrantTable.createdAt))
    .limit(1)
  return row
}

async function clientExists(db: CoreDB, clientId: string): Promise<boolean> {
  const [row] = await db
    .select({ clientId: authOauthClientTable.clientId })
    .from(authOauthClientTable)
    .where(eq(authOauthClientTable.clientId, clientId))
    .limit(1)
  return Boolean(row)
}

async function findLinkedTelegramId(db: CoreDB, userId: string, providerId: string): Promise<string | undefined> {
  const [row] = await db
    .select({ accountId: authSchema.account.accountId })
    .from(authSchema.account)
    .where(and(
      eq(authSchema.account.userId, userId),
      eq(authSchema.account.providerId, providerId),
    ))
    .limit(1)
  return row?.accountId
}

async function createPending(db: CoreDB, input: {
  id: string
  userId: string
  clientId: string
  allChats: boolean
  chatIds: string[]
  pendingQueryHash: string
  createdAt: Date
}): Promise<OAuthChatGrantRow> {
  return await db.transaction(async (tx) => {
    // Replace any unconsented draft for this exact authorization request without touching completed consents.
    const existing = await tx
      .select({ id: authOauthChatGrantTable.id })
      .from(authOauthChatGrantTable)
      .leftJoin(authSchema.oauthConsent, eq(authSchema.oauthConsent.referenceId, authOauthChatGrantTable.id))
      .where(and(
        eq(authOauthChatGrantTable.userId, input.userId),
        eq(authOauthChatGrantTable.pendingQueryHash, input.pendingQueryHash),
        isNull(authSchema.oauthConsent.id),
      ))
    for (const row of existing)
      await tx.delete(authOauthChatGrantTable).where(eq(authOauthChatGrantTable.id, row.id))

    const [created] = await tx.insert(authOauthChatGrantTable).values({
      id: input.id,
      userId: input.userId,
      clientId: input.clientId,
      allChats: input.allChats,
      chatIds: input.chatIds,
      pendingQueryHash: input.pendingQueryHash,
      createdAt: input.createdAt,
      revokedAt: null,
    }).returning()
    return created
  })
}

async function listActiveConsented(db: CoreDB, userId: string): Promise<ActiveOAuthChatGrantRow[]> {
  return await db
    .select({
      id: authOauthChatGrantTable.id,
      clientId: authOauthChatGrantTable.clientId,
      clientName: authOauthClientTable.name,
      clientUri: authOauthClientTable.uri,
      allChats: authOauthChatGrantTable.allChats,
      chatIds: authOauthChatGrantTable.chatIds,
      scopes: authSchema.oauthConsent.scopes,
      createdAt: authOauthChatGrantTable.createdAt,
    })
    .from(authOauthChatGrantTable)
    .innerJoin(authSchema.oauthConsent, and(
      eq(authSchema.oauthConsent.referenceId, authOauthChatGrantTable.id),
      eq(authSchema.oauthConsent.userId, userId),
    ))
    .leftJoin(authOauthClientTable, eq(authOauthClientTable.clientId, authOauthChatGrantTable.clientId))
    .where(and(
      eq(authOauthChatGrantTable.userId, userId),
      isNull(authOauthChatGrantTable.revokedAt),
    ))
    .orderBy(desc(authOauthChatGrantTable.createdAt))
}

async function revoke(db: CoreDB, userId: string, grantId: string, revokedAt: Date): Promise<boolean> {
  return await db.transaction(async (tx) => {
    const updated = await tx
      .update(authOauthChatGrantTable)
      .set({ revokedAt })
      .where(and(
        eq(authOauthChatGrantTable.id, grantId),
        eq(authOauthChatGrantTable.userId, userId),
        isNull(authOauthChatGrantTable.revokedAt),
      ))
      .returning()
    if (updated.length === 0)
      return false

    await tx
      .update(authSchema.oauthRefreshToken)
      .set({ revoked: revokedAt })
      .where(and(
        eq(authSchema.oauthRefreshToken.userId, userId),
        eq(authSchema.oauthRefreshToken.referenceId, grantId),
        isNull(authSchema.oauthRefreshToken.revoked),
      ))
    await tx
      .update(authSchema.oauthAccessToken)
      .set({ revoked: revokedAt })
      .where(and(
        eq(authSchema.oauthAccessToken.userId, userId),
        eq(authSchema.oauthAccessToken.referenceId, grantId),
        isNull(authSchema.oauthAccessToken.revoked),
      ))
    await tx
      .delete(authSchema.oauthConsent)
      .where(and(
        eq(authSchema.oauthConsent.userId, userId),
        eq(authSchema.oauthConsent.referenceId, grantId),
      ))
    return true
  })
}

export const oauthChatGrantModels = {
  findById,
  findLatestPending,
  clientExists,
  findLinkedTelegramId,
  createPending,
  listActiveConsented,
  revoke,
}

export type OAuthChatGrantModels = typeof oauthChatGrantModels
