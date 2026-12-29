import type { Logger } from '@guiiai/logg'
import type { Result } from '@unbird/result'
import type { Api } from 'teleproto'

import type { MessageProcessSource } from '../types/account-settings'
import type { SyncOptions } from '../types/events'
import type { CoreMessage } from '../types/message'

export type MessageResolverPhase = 'pre-persist' | 'enrich' | 'index'
export type MessageResolverCost = 'local' | 'network' | 'paid-api'

export interface MessageResolverOpts {
  /**
   * Core message projection, UI/DB friendly.
   */
  messages: CoreMessage[]
  /**
   * Raw Telegram messages, kept only for resolvers that need access
   * to original Api.Message structures (e.g. media download).
   * Always index-aligned with `messages`.
   */
  rawMessages: Api.Message[]
  syncOptions?: SyncOptions
  /**
   * If true, forces resolvers to skip database cache and re-fetch from source.
   * Used when media files are missing from storage (404) to force re-download from Telegram.
   */
  forceRefetch?: boolean
  /**
   * Origin of the message processing batch, used for policy evaluation.
   */
  source?: MessageProcessSource
}

export interface MessageResolver {
  /**
   * Pipeline execution phase:
   * - 'pre-persist': runs before DB write & client push (e.g. user resolution)
   * - 'enrich': fetches/derives external artifacts (e.g. media, link/firecrawl)
   * - 'index': builds search indexes/vectors from persisted messages & artifacts
   *
   * Defaults to 'index' when omitted.
   */
  phase?: MessageResolverPhase
  /**
   * Upstream resolver names that must have processed a message before this resolver runs on it.
   */
  dependsOn?: string[]
  /**
   * Relative resource cost class, used by middlewares for concurrency & observability.
   */
  cost?: MessageResolverCost
  /**
   * Cheap per-message predicate evaluated before invoking run/stream.
   */
  match?: (message: CoreMessage, rawMessage?: Api.Message) => boolean
  run?: (opts: MessageResolverOpts) => Promise<Result<CoreMessage[]>>
  stream?: (opts: MessageResolverOpts) => AsyncGenerator<CoreMessage>
}

export type MessageResolverRegistryFn = ReturnType<typeof useMessageResolverRegistry>

export function useMessageResolverRegistry(logger: Logger) {
  logger = logger.withContext('core:resolver:registry')

  const registry = new Map<string, MessageResolver>()

  return {
    register: (name: string, resolver: MessageResolver) => {
      logger.withFields({
        name,
        phase: resolver.phase ?? 'index',
        cost: resolver.cost ?? 'local',
        dependsOn: resolver.dependsOn,
      }).verbose('Register resolver')
      registry.set(name, resolver)
    },

    registry,
  }
}

export * from './middleware'
export * from './policy'
