import type { Logger } from '@guiiai/logg'
import type { Api } from 'teleproto'

import type { CoreContext } from '../context'
import type {
  ChatScopeMetadata,
  MessageResolverPhase,
  MessageResolverRegistryFn,
  ResolverExecutionContext,
  ResolverMiddleware,
  ResolverSpanRecord,
} from '../message-resolvers'
import type { MessageProcessSource } from '../types/account-settings'
import type { SyncOptions } from '../types/events'

import { withSpan } from '@tg-search/observability'

import {
  composeResolverMiddlewares,
  createDependencyGuardMiddleware,
  createMatchFilterMiddleware,
  createObservabilityMiddleware,
  createOnlyResolversMiddleware,
  createPaidApiConcurrencyMiddleware,
  createPolicyFilterMiddleware,
  createSyncOptionsMiddleware,
} from '../message-resolvers'
import { chatMessageModels } from '../models/chat-message'
import { chatModels } from '../models/chats'
import { CoreEventType } from '../types/events'
import { convertToCoreMessage } from '../utils/message'

export type MessageResolverService = ReturnType<typeof createMessageResolverService>

export interface ProcessMessagesOptions {
  takeout?: boolean
  syncOptions?: SyncOptions
  forceRefetch?: boolean
  batchId?: string
  source?: MessageProcessSource
  /**
   * Explicit subset of resolver names to run (e.g. from MessageReprocess).
   */
  resolvers?: string[]
}

export interface CreateMessageResolverServiceOptions {
  /**
   * Additional custom middlewares appended before the terminal resolver runner.
   */
  middlewares?: ResolverMiddleware[]
  /**
   * Max concurrent executions across `paid-api` resolvers (e.g. Firecrawl, Vision, Embedding).
   */
  paidApiConcurrency?: number
}

export function createMessageResolverService(
  ctx: CoreContext,
  logger: Logger,
  resolvers: MessageResolverRegistryFn,
  serviceOptions: CreateMessageResolverServiceOptions = {},
) {
  logger = logger.withContext('core:message-resolver:service')

  // Shared across batches so paid-api resolvers respect a global concurrency cap.
  const paidApiConcurrencyMiddleware = createPaidApiConcurrencyMiddleware(serviceOptions.paidApiConcurrency ?? 2)
  const customMiddlewares = serviceOptions.middlewares ?? []

  async function resolveChatMetadata(
    accountId: string | undefined,
    chatIds: string[],
  ): Promise<Map<string, ChatScopeMetadata>> {
    const map = new Map<string, ChatScopeMetadata>()
    for (const chatId of chatIds) {
      map.set(chatId, { chatId })
    }

    if (!accountId || chatIds.length === 0) {
      return map
    }

    try {
      const result = await chatModels.fetchChatScopesByAccountId(ctx.getDB(), accountId, chatIds)
      const scopes = result.orUndefined()
      if (scopes) {
        for (const scope of scopes) {
          map.set(scope.chatId, scope)
        }
      }
    }
    catch (error) {
      logger.withError(error).debug('Failed to fetch chat scopes for policy filtering; falling back to chatId-only metadata')
    }

    return map
  }

  // TODO: worker_threads?
  async function processMessages(
    messages: Api.Message[],
    options: ProcessMessagesOptions = {},
  ) {
    return withSpan('resolver:processMessages', () => processMessagesInner(messages, options), {
      messageCount: messages.length,
      ...(options.takeout != null ? { takeout: options.takeout } : {}),
      ...(options.batchId != null ? { batchId: options.batchId } : {}),
      ...(options.source != null ? { source: options.source } : {}),
    })
  }

  async function processMessagesInner(
    messages: Api.Message[],
    options: ProcessMessagesOptions = {},
  ) {
    const start = performance.now()
    const source: MessageProcessSource = options.source ?? (options.takeout ? 'takeout' : 'realtime')

    logger.withFields({
      count: messages.length,
      takeout: options.takeout,
      source,
      syncOptions: options.syncOptions,
      forceRefetch: options.forceRefetch,
      resolvers: options.resolvers,
    }).verbose('Process messages')

    // Sort by message ID in reverse order to process in reverse, keeping
    // converted CoreMessage[] and raw Api.Message[] index-aligned.
    const sortedRawMessages = [...messages].sort((a, b) => Number(b.id) - Number(a.id))
    const coreMessages: NonNullable<ReturnType<ReturnType<typeof convertToCoreMessage>['orUndefined']>>[] = []
    const alignedRawMessages: Api.Message[] = []

    for (const rawMessage of sortedRawMessages) {
      const converted = convertToCoreMessage(rawMessage).orUndefined()
      if (converted != null) {
        coreMessages.push(converted)
        alignedRawMessages.push(rawMessage)
      }
    }

    logger.withFields({ count: coreMessages.length }).debug('Converted messages')

    const accountSettings = await ctx.getAccountSettings()
    const capabilities = accountSettings.messageProcessing?.capabilities
    const accountId = ctx.getCurrentAccountId()
    const uniqueChatIds = Array.from(new Set(coreMessages.map(m => m.chatId).filter(Boolean)))
    const chatMetaByChatId = await resolveChatMetadata(accountId, uniqueChatIds)

    const baseResolverOpts = {
      messages: coreMessages,
      rawMessages: alignedRawMessages,
      syncOptions: options.syncOptions,
      forceRefetch: options.forceRefetch,
      source,
    }

    const resolverSpans: ResolverSpanRecord[] = []
    const completedByMessageUuid = new Map<string, Set<string>>()

    const markMessagesCompleted = (resolverName: string, processedMessages: typeof coreMessages) => {
      for (const message of processedMessages) {
        if (!message.uuid) {
          continue
        }
        let completed = completedByMessageUuid.get(message.uuid)
        if (!completed) {
          completed = new Set<string>()
          completedByMessageUuid.set(message.uuid, completed)
        }
        completed.add(resolverName)
      }
    }

    const terminalRunner = async (execCtx: ResolverExecutionContext) => {
      const { name, resolver, opts } = execCtx
      logger.withFields({ name, count: opts.messages.length }).verbose('Process messages with resolver')

      if (resolver.run) {
        const result = (await resolver.run(opts)).unwrap()
        execCtx.processedCount = opts.messages.length
        markMessagesCompleted(name, opts.messages)

        if (result.length > 0) {
          ctx.emitter.emit(CoreEventType.StorageRecordMessages, { messages: result })
        }
      }
      else if (resolver.stream) {
        let streamedCount = 0
        for await (const message of resolver.stream(opts)) {
          streamedCount += 1
          if (!options.takeout) {
            ctx.emitter.emit(CoreEventType.MessageData, { messages: [message] })
          }

          ctx.emitter.emit(CoreEventType.StorageRecordMessages, { messages: [message] })
        }
        execCtx.processedCount = streamedCount
        markMessagesCompleted(name, opts.messages)
      }
    }

    const executeWithMiddleware = composeResolverMiddlewares([
      createObservabilityMiddleware(ctx, logger, span => resolverSpans.push(span)),
      createOnlyResolversMiddleware(),
      createSyncOptionsMiddleware(),
      createPolicyFilterMiddleware(),
      createDependencyGuardMiddleware(),
      createMatchFilterMiddleware(),
      paidApiConcurrencyMiddleware,
      ...customMiddlewares,
    ], terminalRunner)

    const runPhase = async (phase: MessageResolverPhase) => {
      const entries = Array.from(resolvers.registry.entries())
        .filter(([, resolver]) => (resolver.phase ?? 'index') === phase)

      if (entries.length === 0) {
        return
      }

      await Promise.allSettled(
        entries.map(([name, resolver]) => executeWithMiddleware({
          name,
          resolver,
          opts: baseResolverOpts,
          source,
          onlyResolvers: options.resolvers,
          capabilities,
          chatMetaByChatId,
          completedByMessageUuid,
        })),
      )
    }

    // Phase 1: pre-persist (e.g. user resolver hydrates sender names before first client push).
    await runPhase('pre-persist')

    // Persist messages and hydrate DB-assigned UUIDs & timestamps before enrich/index phases.
    // During targeted reprocessing (options.resolvers), preserve existing media/links belonging
    // to resolvers that are intentionally skipped so we never overwrite resolved metadata with
    // fresh Telegram placeholders.
    const isTargetedReprocess = Boolean(options.resolvers && options.resolvers.length > 0)
    const preserveMedia = isTargetedReprocess && !options.resolvers!.includes('media')
    const preserveLinks = isTargetedReprocess && !options.resolvers!.includes('link')
    const recordedMessages = await chatMessageModels.recordMessages(
      ctx.getDB(),
      accountId,
      coreMessages,
      preserveMedia || preserveLinks ? { preserveMedia, preserveLinks } : undefined,
    )

    const messageRecordMap = new Map<string, typeof recordedMessages[number]>()
    for (const msg of recordedMessages) {
      messageRecordMap.set(`${msg.in_chat_id}:${msg.platform_message_id}`, msg)
    }

    for (const msg of coreMessages) {
      const record = messageRecordMap.get(`${msg.chatId}:${msg.platformMessageId}`)
      if (record) {
        msg.uuid = record.id!
        msg.createdAt = record.created_at ?? msg.createdAt
        msg.updatedAt = record.updated_at ?? msg.updatedAt
        msg.deletedAt = record.deleted_at ?? msg.deletedAt
        if (preserveMedia && Array.isArray(record.media) && record.media.length > 0) {
          msg.media = record.media
        }
        if (preserveLinks && Array.isArray(record.links) && record.links.length > 0) {
          msg.links = record.links
        }
      }
    }

    if (!options.takeout) {
      ctx.emitter.emit(CoreEventType.MessageData, { messages: coreMessages })
    }

    // Phase 2: enrich (e.g. media download, link/firecrawl scraping).
    await runPhase('enrich')

    // Phase 3: index (e.g. photo-embedding, embedding, jieba, avatar).
    await runPhase('index')

    if (options.batchId) {
      ctx.emitter.emit(CoreEventType.MessageProcessed, {
        batchId: options.batchId,
        count: coreMessages.length,
        resolverSpans,
      })
    }

    // Record batch duration if metrics sink is available (Node/server runtime only).
    const durationMs = performance.now() - start
    const metricSource = options.takeout ? 'takeout' : 'realtime'
    ctx.metrics?.messageBatchDuration.observe({ source: metricSource }, durationMs)
    ctx.metrics?.messagesProcessed.inc({ source: metricSource }, coreMessages.length)
  }

  return {
    processMessages,
  }
}
