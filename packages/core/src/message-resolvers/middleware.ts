import type { Logger } from '@guiiai/logg'

import type { CoreContext } from '../context'
import type { CapabilitiesConfig, MessageProcessSource } from '../types/account-settings'
import type { MessageResolver, MessageResolverOpts } from './index'
import type { ChatScopeMetadata } from './policy'

import { newQueue } from '@henrygd/queue'
import { withSpan } from '@tg-search/observability'

import { filterPairedMessages, resolveCapabilityPolicy, shouldRunForMessage } from './policy'

export type ResolverSkipReason
  = | 'only_filter'
    | 'sync_option'
    | 'policy'
    | 'dependency'
    | 'no_match'

export interface ResolverSpanRecord {
  name: string
  duration: number
  count: number
}

export interface ResolverExecutionContext {
  name: string
  resolver: MessageResolver
  opts: MessageResolverOpts
  source: MessageProcessSource
  /**
   * When provided (e.g. via MessageReprocess), only these resolvers execute
   * and they bypass account-level capability policies.
   */
  onlyResolvers?: string[]
  capabilities?: CapabilitiesConfig
  chatMetaByChatId: Map<string, ChatScopeMetadata>
  /**
   * Maps message UUID -> set of upstream resolver names that processed it.
   */
  completedByMessageUuid: Map<string, Set<string>>
  skipped?: boolean
  skipReason?: ResolverSkipReason
  processedCount?: number
  durationMs?: number
}

export type ResolverMiddleware = (
  execCtx: ResolverExecutionContext,
  next: () => Promise<void>,
) => Promise<void>

/**
 * Compose an ordered list of resolver middlewares around a terminal runner.
 */
export function composeResolverMiddlewares(
  middlewares: ResolverMiddleware[],
  terminal: (execCtx: ResolverExecutionContext) => Promise<void>,
): (execCtx: ResolverExecutionContext) => Promise<void> {
  return async (execCtx) => {
    let index = -1

    const dispatch = async (i: number): Promise<void> => {
      if (i <= index) {
        throw new Error('Resolver middleware called next() multiple times')
      }
      index = i

      const fn = middlewares[i]
      if (!fn) {
        await terminal(execCtx)
        return
      }

      await fn(execCtx, () => dispatch(i + 1))
    }

    await dispatch(0)
  }
}

function markSkipped(execCtx: ResolverExecutionContext, reason: ResolverSkipReason) {
  execCtx.skipped = true
  execCtx.skipReason = reason
  execCtx.processedCount = 0
}

/**
 * Restricts execution when `onlyResolvers` is explicitly requested (e.g. MessageReprocess).
 */
export function createOnlyResolversMiddleware(): ResolverMiddleware {
  return async (execCtx, next) => {
    if (execCtx.onlyResolvers && execCtx.onlyResolvers.length > 0 && !execCtx.onlyResolvers.includes(execCtx.name)) {
      markSkipped(execCtx, 'only_filter')
      return
    }

    await next()
  }
}

/**
 * Applies per-invocation SyncOptions overrides (e.g. takeout/catchup skip flags).
 */
export function createSyncOptionsMiddleware(): ResolverMiddleware {
  return async (execCtx, next) => {
    const { name, opts, onlyResolvers } = execCtx
    // Explicit reprocess target overrides syncOptions flags.
    if (onlyResolvers?.includes(name)) {
      await next()
      return
    }

    const syncOptions = opts.syncOptions
    const skippedBySyncOption
      = (name === 'media' && (syncOptions?.skipMedia || syncOptions?.syncMedia === false))
        || (name === 'embedding' && Boolean(syncOptions?.skipEmbedding))
        || (name === 'jieba' && Boolean(syncOptions?.skipJieba))

    if (skippedBySyncOption) {
      markSkipped(execCtx, 'sync_option')
      return
    }

    await next()
  }
}

/**
 * Filters messages in lockstep against the capability's policy (mode, chatIds, folderIds, chatTypes, sources).
 */
export function createPolicyFilterMiddleware(): ResolverMiddleware {
  return async (execCtx, next) => {
    const policy = resolveCapabilityPolicy(execCtx.name, execCtx.capabilities)
    const bypassPolicy = Boolean(execCtx.onlyResolvers?.includes(execCtx.name))

    const filtered = filterPairedMessages(
      execCtx.opts.messages,
      execCtx.opts.rawMessages,
      (message) => {
        const chatMeta = execCtx.chatMetaByChatId.get(message.chatId) ?? { chatId: message.chatId }
        return shouldRunForMessage(policy, chatMeta, execCtx.source, { bypassPolicy })
      },
    )

    if (filtered.messages.length === 0) {
      markSkipped(execCtx, 'policy')
      return
    }

    execCtx.opts = {
      ...execCtx.opts,
      messages: filtered.messages,
      rawMessages: filtered.rawMessages,
    }

    await next()
  }
}

/**
 * Ensures each message has been processed by all declared upstream `dependsOn` resolvers.
 */
export function createDependencyGuardMiddleware(): ResolverMiddleware {
  return async (execCtx, next) => {
    const deps = execCtx.resolver.dependsOn
    if (!deps || deps.length === 0) {
      await next()
      return
    }

    // Explicit single-resolver reprocess (e.g. re-running photo-embedding on already downloaded photos)
    // should not be blocked by upstream phase execution in the current batch.
    if (execCtx.onlyResolvers?.includes(execCtx.name)) {
      await next()
      return
    }

    const filtered = filterPairedMessages(
      execCtx.opts.messages,
      execCtx.opts.rawMessages,
      (message) => {
        const completed = execCtx.completedByMessageUuid.get(message.uuid)
        if (!completed) {
          return false
        }
        return deps.every(dep => completed.has(dep))
      },
    )

    if (filtered.messages.length === 0) {
      markSkipped(execCtx, 'dependency')
      return
    }

    execCtx.opts = {
      ...execCtx.opts,
      messages: filtered.messages,
      rawMessages: filtered.rawMessages,
    }

    await next()
  }
}

/**
 * Runs the resolver's cheap per-message `match` predicate before invoking run/stream.
 */
export function createMatchFilterMiddleware(): ResolverMiddleware {
  return async (execCtx, next) => {
    const matchFn = execCtx.resolver.match
    if (!matchFn) {
      await next()
      return
    }

    const filtered = filterPairedMessages(
      execCtx.opts.messages,
      execCtx.opts.rawMessages,
      (message, rawMessage) => matchFn(message, rawMessage),
    )

    if (filtered.messages.length === 0) {
      markSkipped(execCtx, 'no_match')
      return
    }

    execCtx.opts = {
      ...execCtx.opts,
      messages: filtered.messages,
      rawMessages: filtered.rawMessages,
    }

    await next()
  }
}

/**
 * Caps concurrent executions for `paid-api` resolvers (e.g. Firecrawl, Vision LLM, Embedding)
 * so expensive external APIs do not stampede across concurrent batches.
 */
export function createPaidApiConcurrencyMiddleware(maxConcurrency = 2): ResolverMiddleware {
  const queue = newQueue(maxConcurrency)

  return async (execCtx, next) => {
    if (execCtx.resolver.cost !== 'paid-api') {
      await next()
      return
    }

    await queue.add(async () => {
      await next()
    })
  }
}

/**
 * Wraps resolver execution with tracing span, metrics, error isolation, and span recording.
 */
export function createObservabilityMiddleware(
  ctx: CoreContext,
  logger: Logger,
  onSpan?: (span: ResolverSpanRecord) => void,
): ResolverMiddleware {
  return async (execCtx, next) => {
    const resolverStart = performance.now()

    await withSpan(`resolver:${execCtx.name}`, async () => {
      try {
        await next()

        if (execCtx.skipped) {
          ctx.metrics?.resolverSkipped.inc({ resolver: execCtx.name })
          logger.withFields({
            name: execCtx.name,
            reason: execCtx.skipReason,
          }).debug('Skipped resolver')
        }
        else {
          ctx.metrics?.resolverOutcome.inc({ resolver: execCtx.name, outcome: 'success' })
        }
      }
      catch (error) {
        ctx.metrics?.resolverOutcome.inc({ resolver: execCtx.name, outcome: 'error' })
        logger.withFields({ name: execCtx.name }).withError(error).warn('Failed to process messages')
      }
      finally {
        const duration = performance.now() - resolverStart
        execCtx.durationMs = duration

        if (!execCtx.skipped) {
          const count = execCtx.processedCount ?? execCtx.opts.messages.length
          onSpan?.({
            name: execCtx.name,
            duration,
            count,
          })
          ctx.metrics?.resolverDuration.observe({ resolver: execCtx.name }, duration)
        }
      }
    }, { resolver: execCtx.name, messageCount: execCtx.opts.messages.length })
  }
}
