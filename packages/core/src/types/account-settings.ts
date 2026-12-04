import type { InferOutput } from 'valibot'

import { array, boolean, enum as enumType, number, object, optional, picklist, record, string } from 'valibot'

export enum EmbeddingDimension {
  DIMENSION_1536 = 1536,
  DIMENSION_1024 = 1024,
  DIMENSION_768 = 768,
}

export const embeddingConfigSchema = object({
  model: optional(string(), 'text-embedding-3-small'),
  dimension: optional(enumType(EmbeddingDimension), EmbeddingDimension.DIMENSION_1536),
  apiKey: optional(string(), ''),
  apiBase: optional(string(), ''),
  batchSize: optional(number(), 10),
})

export const llmConfigSchema = object({
  model: optional(string(), 'gpt-4o-mini'),
  apiKey: optional(string(), ''),
  apiBase: optional(string(), 'https://api.openai.com/v1'),
  temperature: optional(number(), 0.7),
  maxTokens: optional(number(), 2000),
})

export const visionLLMConfigSchema = object({
  model: optional(string(), 'qwen-vl-max'),
  apiKey: optional(string(), ''),
  apiBase: optional(string(), ''),
  temperature: optional(number(), 0.7),
  maxTokens: optional(number(), 1024),
})

export const firecrawlConfigSchema = object({
  apiKey: optional(string(), ''),
  // Override to point at a self-hosted Firecrawl instance.
  apiBase: optional(string(), 'https://api.firecrawl.dev'),
})

export const capabilityModeSchema = picklist(['off', 'all', 'allowlist', 'denylist'])
export const messageSourceSchema = picklist(['realtime', 'takeout', 'catchup', 'reprocess'])
export const chatTypeScopeSchema = picklist(['user', 'bot', 'channel', 'group', 'supergroup'])

export const capabilityPolicySchema = object({
  mode: optional(capabilityModeSchema, 'all'),
  chatIds: optional(array(string()), []),
  folderIds: optional(array(number()), []),
  chatTypes: optional(array(chatTypeScopeSchema), []),
  sources: optional(array(messageSourceSchema)),
})

export const capabilitiesConfigSchema = record(string(), capabilityPolicySchema)

export type CapabilityMode = InferOutput<typeof capabilityModeSchema>
export type MessageProcessSource = InferOutput<typeof messageSourceSchema>
export type ChatTypeScope = InferOutput<typeof chatTypeScopeSchema>
export type CapabilityPolicy = InferOutput<typeof capabilityPolicySchema>
export type CapabilitiesConfig = InferOutput<typeof capabilitiesConfigSchema>

export const DEFAULT_CAPABILITY_POLICIES: Record<string, CapabilityPolicy> = {
  'user': { mode: 'all', chatIds: [], folderIds: [], chatTypes: [] },
  'jieba': { mode: 'all', chatIds: [], folderIds: [], chatTypes: [] },
  'media': { mode: 'all', chatIds: [], folderIds: [], chatTypes: [] },
  'embedding': { mode: 'all', chatIds: [], folderIds: [], chatTypes: [] },
  'photo-embedding': { mode: 'off', chatIds: [], folderIds: [], chatTypes: [] },
  'link': { mode: 'off', chatIds: [], folderIds: [], chatTypes: [] },
  // Avatar resolver is disabled by default: client-driven, on-demand fetching.
  'avatar': { mode: 'off', chatIds: [], folderIds: [], chatTypes: [] },
}

export function createDefaultCapabilitiesConfig(): CapabilitiesConfig {
  return Object.fromEntries(
    Object.entries(DEFAULT_CAPABILITY_POLICIES).map(([key, policy]) => [
      key,
      {
        mode: policy.mode,
        chatIds: [...policy.chatIds],
        folderIds: [...policy.folderIds],
        chatTypes: [...policy.chatTypes],
        ...(policy.sources ? { sources: [...policy.sources] } : {}),
      },
    ]),
  )
}

export const receiveMessagesConfigSchema = object({
  receiveAll: optional(boolean(), true),
  downloadMedia: optional(boolean(), true),
})

export const syncOptionsSchema = object({
  syncMedia: optional(boolean(), true),
  maxMediaSize: optional(number(), 0),
  skipEmbedding: optional(boolean()),
  skipJieba: optional(boolean()),
})

export const messageProcessingSchema = object({
  receiveMessages: optional(receiveMessagesConfigSchema, {}),
  capabilities: optional(capabilitiesConfigSchema, createDefaultCapabilitiesConfig),
  defaults: optional(syncOptionsSchema, { syncMedia: true, maxMediaSize: 0 }),
})

export const botConfigSchema = object({
  enabled: optional(boolean(), false),
  token: optional(string()),
  notifyChatId: optional(string()),
  lastSearchChatId: optional(string()), // Remember last selected chat for search
})

export const accountSettingsSchema = object({
  embedding: optional(embeddingConfigSchema, {}),
  llm: optional(llmConfigSchema, {}),
  visionLLM: optional(visionLLMConfigSchema, {}),
  firecrawl: optional(firecrawlConfigSchema, {}),
  bot: optional(botConfigSchema, {}),
  messageProcessing: optional(messageProcessingSchema, {}),
})

export type EmbeddingConfig = InferOutput<typeof embeddingConfigSchema>
export type LLMConfig = InferOutput<typeof llmConfigSchema>
export type VisionLLMConfig = InferOutput<typeof visionLLMConfigSchema>
export type FirecrawlConfig = InferOutput<typeof firecrawlConfigSchema>
export type AccountSettings = InferOutput<typeof accountSettingsSchema>
