import type { Logger } from '@guiiai/logg'
import type { Result } from '@unbird/result'
import type { EntityLike } from 'teleproto/define'

import type { CoreContext } from '../context'
import type { ChatMessageStatsModels, ChatModels } from '../models'
import type { SyncOptions, TakeoutOpts } from '../types/events'
import type { EntityService } from './entity'

import bigInt from 'big-integer'

import { usePagination } from '@tg-search/common'
import { withSpan } from '@tg-search/observability'
import { Err, Ok } from '@unbird/result'
import { Api } from 'teleproto'

import { MESSAGE_PROCESS_BATCH_SIZE, TELEGRAM_HISTORY_INTERVAL_MS } from '../constants'
import { CoreEventType } from '../types/events'
import { createMinIntervalWaiter } from '../utils/min-interval'
import { waitForEvent } from '../utils/promise'
import { createTask } from '../utils/task'

export type TakeoutService = ReturnType<typeof createTakeoutService>

// https://core.telegram.org/api/takeout
export function createTakeoutService(
  ctx: CoreContext,
  logger: Logger,
  chatModels: ChatModels,
  chatMessageStatsModels: ChatMessageStatsModels,
  entityService: Pick<EntityService, 'getInputPeer'>,
  options: { retryTelegramRead?: <T>(operation: () => Promise<T>) => Promise<T> } = {},
) {
  logger = logger.withContext('core:takeout:service')
  const retryTelegramRead = options.retryTelegramRead ?? (async <T>(operation: () => Promise<T>) => operation())

  // Store active tasks by taskId for abort handling
  const activeTasks = new Map<string, ReturnType<typeof createTask>>()
  const runAbortControllersByTaskId = new Map<string, AbortController>()

  // Abortable min-interval waiter shared within this service
  const waitHistoryInterval = createMinIntervalWaiter(TELEGRAM_HISTORY_INTERVAL_MS)

  /**
   * Normalize potentially stringly-typed IDs coming from DB drivers or external inputs.
   * GramJS expects JS numbers for offsetId/minId/maxId.
   */
  function normalizeId(value: unknown, fallback = 0): number {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value
    }
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) {
        return parsed
      }
    }
    return fallback
  }

  /**
   * Fetch split ranges from Telegram. Messages may be split across multiple
   * "message boxes" on the server (at 500K / 1M boundaries). Each range must
   * be iterated separately via InvokeWithMessagesRange to avoid missing messages.
   *
   * https://core.telegram.org/api/takeout
   * https://core.telegram.org/method/messages.getSplitRanges
   */
  async function getSplitRanges(takeout: Api.account.Takeout): Promise<Api.MessageRange[]> {
    return withSpan('takeout:getSplitRanges', async () => {
      const ranges = await retryTelegramRead(() => ctx.getClient().invoke(new Api.InvokeWithTakeout({
        takeoutId: takeout.id,
        query: new Api.messages.GetSplitRanges(),
      }))) as Api.MessageRange[]
      logger.withFields({ rangeCount: ranges.length }).log('Fetched split ranges')
      return ranges
    })
  }

  const TAKEOUT_INIT_TIMEOUT_MS = 30_000

  async function resolveTakeoutMessageFlags(chatId: string) {
    const peer = await entityService.getInputPeer(chatId)
    if (peer instanceof Api.InputPeerUser) {
      return { messageUsers: true }
    }
    if (peer instanceof Api.InputPeerChat) {
      // Telegram requires both flags for basic groups so migrated supergroup
      // history remains exportable.
      return { messageChats: true, messageMegagroups: true }
    }
    if (peer instanceof Api.InputPeerChannel) {
      const entity = await ctx.getClient().getEntity(peer)
      if (entity instanceof Api.Channel && entity.megagroup)
        return { messageMegagroups: true }
      return { messageChannels: true }
    }
    throw new Error(`Unsupported Telegram peer for takeout: ${peer.className}`)
  }

  async function initTakeout(chatId: string): Promise<Api.account.Takeout> {
    return withSpan('takeout:initSession', async () => {
      logger.log('Initializing takeout session...')
      const messageFlags = await resolveTakeoutMessageFlags(chatId)

      const invokePromise = ctx.getClient().invoke(new Api.account.InitTakeoutSession({
        contacts: false,
        ...messageFlags,
        files: false,
      }))

      let timeoutHandle: ReturnType<typeof setTimeout> | undefined
      let timedOut = false

      // Guard against indefinite hangs (e.g. connection overloaded by concurrent
      // downloads, or Telegram silently ignoring the request).
      try {
        const result = await Promise.race([
          invokePromise,
          new Promise<never>((_, reject) => {
            timeoutHandle = setTimeout(() => {
              timedOut = true
              reject(new Error('Takeout session init timed out after 30s'))
            }, TAKEOUT_INIT_TIMEOUT_MS)
          }),
        ])

        logger.withFields({ takeoutId: result.id.toString() }).log('Takeout session initialized')
        ctx.metrics?.takeoutSessionInitTotal.inc({ status: 'success' })
        return result
      }
      catch (error) {
        ctx.metrics?.takeoutSessionInitTotal.inc({ status: timedOut ? 'timeout' : 'error' })
        // Init timed out, but the underlying request may still resolve later.
        // Clean up that late session so we don't leak server-side takeout sessions.
        if (timedOut) {
          void invokePromise
            .then(async (lateTakeout) => {
              logger.withFields({ takeoutId: lateTakeout.id.toString() }).warn('Takeout session initialized after timeout, finishing late session')
              try {
                await finishTakeout(lateTakeout, false)
              }
              catch (finishError) {
                logger.withError(finishError).warn('Failed to finish late takeout session')
              }
            })
            .catch((lateError) => {
              logger.withError(lateError).debug('Late takeout init rejected after timeout')
            })
        }

        throw error
      }
      finally {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle)
        }
      }
    })
  }

  async function finishTakeout(takeout: Api.account.Takeout, success: boolean) {
    return withSpan('takeout:finishSession', () => {
      return ctx.getClient().invoke(new Api.InvokeWithTakeout({
        takeoutId: takeout.id,
        query: new Api.account.FinishTakeoutSession({
          success,
        }),
      }))
    }, { success })
  }

  async function getHistoryWithMessagesCount(chatId: EntityLike): Promise<Result<Api.messages.TypeMessages & { count: number }>> {
    try {
      // Resolve peer via entityService to get the correct InputPeer type and accessHash
      // from the DB, avoiding misidentification (e.g. channel treated as PeerUser).
      const peer = await entityService.getInputPeer(chatId as string | number)
      const history = await retryTelegramRead(() => ctx.getClient()
        .invoke(new Api.messages.GetHistory({
          peer,
          limit: 1,
          offsetId: 0,
          offsetDate: 0,
          addOffset: 0,
          maxId: 0,
          minId: 0,
          hash: bigInt(0),
        }))) as Api.messages.TypeMessages & { count: number }

      return Ok(history)
    }
    catch (error) {
      return Err(ctx.withError(error, 'Failed to get history'))
    }
  }

  async function getTotalMessageCount(chatId: string): Promise<number> {
    try {
      logger.withFields({ chatId }).log('Fetching total message count')
      const history = (await getHistoryWithMessagesCount(chatId)).expect('Failed to get history')
      const count = history.count ?? 0
      logger.withFields({ chatId, count }).log('Total message count fetched')
      return count
    }
    catch (error) {
      logger.withError(error).error('Failed to get total message count')
      return 0
    }
  }

  /**
   * Build the final invoke query, wrapping every history request in the
   * explicitly authorized takeout session.
   *
   * https://core.telegram.org/api/takeout
   */
  function buildInvokeQuery(
    historyQuery: Api.messages.GetHistory,
    takeoutSession: Api.account.Takeout,
    range: Api.MessageRange | undefined,
  ): Api.AnyRequest {
    // Innermost: the raw GetHistory query
    let query: Api.AnyRequest = historyQuery

    // Wrap with message range if provided (required for split-range iteration)
    if (range) {
      query = new Api.InvokeWithMessagesRange({ range, query })
    }

    return new Api.InvokeWithTakeout({ takeoutId: takeoutSession.id, query })
  }

  /**
   * Paginate through messages for a single split range (or no range).
   * Yields Api.Message objects one at a time.
   */
  async function* paginateRange(
    chatId: string,
    options: Omit<TakeoutOpts, 'chatId'>,
    takeoutSession: Api.account.Takeout,
    range: Api.MessageRange | undefined,
    count: number,
    processedCount: { value: number },
  ): AsyncGenerator<Api.Message> {
    const { task } = options
    const limit = options.pagination.limit
    const minId = normalizeId(options.minId, 0)
    const maxId = normalizeId(options.maxId, 0)

    // Reset pagination for each split range
    let offsetId = range ? 0 : normalizeId(options.pagination.offset, 0)
    let hasMore = true

    while (hasMore && !task.state.abortController.signal.aborted) {
      if (options.maxMessages !== undefined && processedCount.value >= options.maxMessages) {
        break
      }
      // Resolve peer via entityService to get the correct InputPeer type and accessHash
      // from the DB, avoiding misidentification (e.g. channel treated as PeerUser).
      const peer = await entityService.getInputPeer(chatId)
      const historyQuery = new Api.messages.GetHistory({
        peer,
        offsetId,
        addOffset: 0,
        offsetDate: 0,
        limit,
        maxId,
        minId,
        // Takeout exports must force a complete response. A result hash is only
        // valid when calculated from a previously fetched result set.
        hash: bigInt.zero,
      })

      logger.withFields(historyQuery).verbose('Historical messages query')

      // Pace requests before invoking Telegram API; allow abort while waiting
      try {
        await waitHistoryInterval(task.state.abortController.signal)
      }
      catch {
        logger.verbose('Aborted during rate-limit wait')
        break
      }

      const query = buildInvokeQuery(historyQuery, takeoutSession, range)
      const fetchStart = performance.now()
      const result = await withSpan('takeout:fetchPage', () => {
        return retryTelegramRead(() => ctx.getClient().invoke(query) as unknown as Promise<Api.messages.MessagesSlice>)
      }, {
        chatId,
        offsetId,
        ...(range ? { rangeMinId: range.minId, rangeMaxId: range.maxId } : {}),
      })

      ctx.metrics?.takeoutPageFetchTotal.inc()
      ctx.metrics?.takeoutPageFetchDurationMs.observe({}, performance.now() - fetchStart)

      // Type safe check
      if (!('messages' in result)) {
        task.updateError(new Error('Invalid response format from Telegram API'))
        break
      }

      const messages = result.messages

      ctx.metrics?.takeoutPageMessages.observe({}, messages.length)

      // If no messages returned, we've exhausted this range
      if (messages.length === 0) {
        logger.verbose('No more messages to fetch, reached boundary')
        break
      }

      // If we got fewer messages than requested, there are no more
      hasMore = messages.length === limit

      logger.withFields({ count: messages.length }).debug('Got messages batch')

      for (const message of messages) {
        if (task.state.abortController.signal.aborted) {
          break
        }

        // Service and empty messages do not contain user-authored text and do
        // not satisfy the CoreMessage persistence contract.
        if (message instanceof Api.MessageEmpty || message instanceof Api.MessageService) {
          continue
        }

        // Time range filtering
        if (options.endTime && message.date > options.endTime / 1000) {
          continue
        }
        if (options.startTime && message.date < options.startTime / 1000) {
          hasMore = false
          break
        }
        if (options.maxMessages !== undefined && processedCount.value >= options.maxMessages) {
          hasMore = false
          break
        }

        processedCount.value++
        yield message
      }

      offsetId = normalizeId(messages[messages.length - 1]?.id, offsetId)

      // Only emit progress if auto-progress is enabled
      if (!options.disableAutoProgress) {
        task.updateProgress(
          Number(((processedCount.value / count) * 100).toFixed(2)),
          `Processed ${processedCount.value}/${count} messages`,
        )
      }

      logger.withFields({ processedCount: processedCount.value, count }).verbose('Processed messages')
    }
  }

  async function* takeoutMessages(
    chatId: string,
    options: Omit<TakeoutOpts, 'chatId'>,
  ): AsyncGenerator<Api.Message> {
    const { task } = options

    task.updateProgress(0, 'Init takeout session')

    const processedCount = { value: 0 }

    if (!options.takeoutConsent) {
      task.updateError(new Error('Explicit Telegram Takeout consent is required'))
      return
    }

    let takeoutSession: Api.account.Takeout
    try {
      takeoutSession = await initTakeout(chatId)
    }
    catch (error) {
      task.updateError(error)
      return
    }

    let sessionFinished = false
    try {
      // Only emit initial progress if auto-progress is enabled
      if (!options.disableAutoProgress) {
        task.updateProgress(0, 'Get messages')
      }

      // Use provided expected count, or fetch from Telegram
      const count = options.expectedCount ?? (await getHistoryWithMessagesCount(chatId)).expect('Failed to get history').count

      logger.withFields({ expectedCount: count, providedCount: options.expectedCount, takeout: true }).log('Starting message fetch')

      // Fetch split ranges so we iterate every message box on the server.
      // Without this, messages beyond the 500K/1M boundaries may be missed.
      // https://core.telegram.org/api/takeout
      const splitRanges = await getSplitRanges(takeoutSession)
      logger.withFields({ splitRangeCount: splitRanges.length }).log('Using split ranges for message fetch')

      if (splitRanges.length > 0) {
        // Iterate each split range separately, resetting pagination per range
        for (const range of splitRanges) {
          if (task.state.abortController.signal.aborted) {
            break
          }

          logger.withFields({ rangeMinId: range.minId, rangeMaxId: range.maxId }).log('Fetching messages for split range')

          yield* paginateRange(chatId, options, takeoutSession, range, count, processedCount)
          if (options.maxMessages !== undefined && processedCount.value >= options.maxMessages)
            break
        }
      }
      else {
        // No split ranges returned (single message box) – paginate without range wrapping
        yield* paginateRange(chatId, options, takeoutSession, undefined, count, processedCount)
      }

      const completed = !task.state.abortController.signal.aborted && !task.state.lastError
      await finishTakeout(takeoutSession, completed)
      sessionFinished = true

      if (task.state.abortController.signal.aborted) {
        // Task was aborted, handler layer already updated task status
        logger.withFields({ taskId: task.state.taskId }).verbose('Takeout messages aborted')
        return
      }
      if (task.state.lastError)
        return

      // Only emit final progress if auto-progress is enabled
      if (!options.disableAutoProgress) {
        task.updateProgress(100)
      }
      logger.withFields({ taskId: task.state.taskId }).log('Takeout messages finished')
    }
    catch (error) {
      logger.withError(error).error('Takeout messages failed')

      // Preserve the original error for better error reporting
      const errorToEmit = error instanceof Error ? error : new Error('Takeout messages failed')

      task.updateError(errorToEmit)
    }
    finally {
      if (!sessionFinished) {
        try {
          await finishTakeout(takeoutSession, false)
        }
        catch (finishError) {
          logger.withError(finishError).warn('Failed to finish unsuccessful takeout session')
        }
      }
    }
  }

  async function processMessageBatch(
    task: ReturnType<typeof createTask>,
    generator: AsyncGenerator<Api.Message>,
    syncOptions?: SyncOptions,
    onProcessed?: (count: number) => void,
    skipId?: number,
  ) {
    return withSpan('takeout:processMessageBatch', () => processMessageBatchInner(task, generator, syncOptions, onProcessed, skipId))
  }

  async function processMessageBatchInner(
    task: ReturnType<typeof createTask>,
    generator: AsyncGenerator<Api.Message>,
    syncOptions?: SyncOptions,
    onProcessed?: (count: number) => void,
    skipId?: number,
  ) {
    let messages: Api.Message[] = []
    let downloadCount = 0
    let processedCount = 0
    let batchSeq = 0

    const startTime = performance.now()
    const pendingBatches = new Set<string>()

    // Metrics tracking
    const totalResolverSpans: Array<{ name: string, duration: number, count: number }> = []

    const onMessageProcessed = (data: { batchId: string, count: number, resolverSpans: Array<{ name: string, duration: number, count: number }> }) => {
      if (pendingBatches.has(data.batchId)) {
        pendingBatches.delete(data.batchId)
        processedCount += data.count

        // Aggregate resolver spans
        data.resolverSpans.forEach((span) => {
          const existing = totalResolverSpans.find(s => s.name === span.name)
          if (existing) {
            existing.duration += span.duration
            existing.count += span.count
          }
          else {
            totalResolverSpans.push({ ...span })
          }
        })

        const now = performance.now()
        const elapsedSec = (now - startTime) / 1000
        const downloadSpeed = elapsedSec > 0 ? downloadCount / elapsedSec : 0
        const processSpeed = elapsedSec > 0 ? processedCount / elapsedSec : 0

        ctx.emitter.emit(CoreEventType.TakeoutMetrics, {
          taskId: task.state.taskId,
          downloadSpeed,
          processSpeed,
          processedCount,
          totalCount: task.state.metadata?.totalMessages ?? 0,
          resolverSpans: totalResolverSpans.map(s => ({ ...s, duration: s.duration })),
        })

        onProcessed?.(processedCount)
      }
    }

    ctx.emitter.on(CoreEventType.MessageProcessed, onMessageProcessed)

    try {
      for await (const message of generator) {
        if (task.state.abortController.signal.aborted)
          break
        if (skipId && message.id === skipId)
          continue

        messages.push(message)
        downloadCount++

        ctx.metrics?.takeoutDownloadTotal.inc()

        if (messages.length >= MESSAGE_PROCESS_BATCH_SIZE) {
          if (task.state.abortController.signal.aborted)
            break

          const batchId = `${task.state.taskId}-${batchSeq++}`
          pendingBatches.add(batchId)

          ctx.emitter.emit(CoreEventType.MessageProcess, { messages, isTakeout: true, source: 'takeout', syncOptions, batchId })
          messages = []

          // Update metrics (even if not processed yet, for download speed visibility)
          const now = performance.now()
          const elapsedSec = (now - startTime) / 1000
          const downloadSpeed = elapsedSec > 0 ? downloadCount / elapsedSec : 0
          const processSpeed = elapsedSec > 0 ? processedCount / elapsedSec : 0

          ctx.emitter.emit(CoreEventType.TakeoutMetrics, {
            taskId: task.state.taskId,
            downloadSpeed,
            processSpeed,
            processedCount,
            totalCount: task.state.metadata?.totalMessages ?? 0,
            resolverSpans: totalResolverSpans,
          })
        }
      }

      if (messages.length > 0 && !task.state.abortController.signal.aborted) {
        const batchId = `${task.state.taskId}-${batchSeq++}`
        pendingBatches.add(batchId)
        ctx.emitter.emit(CoreEventType.MessageProcess, { messages, isTakeout: true, source: 'takeout', syncOptions, batchId })
      }

      // Wait for all pending batches to complete
      while (pendingBatches.size > 0 && !task.state.abortController.signal.aborted) {
        await new Promise(resolve => setTimeout(resolve, 100))
      }
    }
    finally {
      ctx.emitter.off(CoreEventType.MessageProcessed, onMessageProcessed)
    }

    return !task.state.abortController.signal.aborted
  }

  async function runTakeout(params: {
    chatIds: string[]
    increase?: boolean
    syncOptions?: SyncOptions
  }) {
    return withSpan('takeout:run', () => runTakeoutInner(params), { chatCount: params.chatIds.length })
  }

  async function runTakeoutInner(params: {
    chatIds: string[]
    increase?: boolean
    syncOptions?: SyncOptions
  }) {
    let { chatIds } = params
    const { increase, syncOptions } = params
    const pagination = usePagination()

    // Ask the user once per sync run for explicit takeout authorization.
    // Declining stops the run; bulk sync never falls back to GetHistory.
    ctx.emitter.emit(CoreEventType.TakeoutConfirmNeeded)
    const { authorized } = await waitForEvent(ctx.emitter, CoreEventType.TakeoutConfirmResponse)
    if (!authorized) {
      logger.warn('Takeout sync declined by user')
      return
    }

    if (chatIds.length === 0) {
      const accountId = ctx.getCurrentAccountId()
      const chats = (await chatModels.fetchChatsByAccountId(ctx.getDB(), accountId)).expect('Failed to fetch chats')
      chatIds = chats.map(c => c.chat_id)
    }

    ctx.metrics?.takeoutRunTotal.inc()
    const runAbortController = new AbortController()

    for (const chatId of chatIds) {
      if (runAbortController.signal.aborted) {
        break
      }

      await withSpan('takeout:chat', async () => {
        const chatStart = performance.now()
        const stats = (await chatMessageStatsModels.getChatMessageStatsByChatId(ctx.getDB(), ctx.getCurrentAccountId(), chatId))?.unwrap()
        const totalCount = (await getTotalMessageCount(chatId)) ?? 0

        logger.withFields({ chatId, totalCount, hasStats: !!stats }).log('Starting takeout for chat')

        const task = createTask('takeout', {
          chatIds: [chatId],
          totalMessages: totalCount,
          initialSyncedMessages: stats?.message_count ?? 0,
        }, ctx.emitter, logger)
        activeTasks.set(task.state.taskId, task)
        runAbortControllersByTaskId.set(task.state.taskId, runAbortController)

        try {
          const updateProgress = (count: number, expected: number) => {
            const progress = expected > 0 ? Number(((count / expected) * 100).toFixed(2)) : 0
            task.updateProgress(progress, `Processed ${count}/${expected} messages`)
          }

          if (!increase || !stats || (stats.first_message_id === 0 && stats.latest_message_id === 0)) {
            const opts = {
              pagination: { ...pagination, offset: 0 },
              minId: normalizeId(syncOptions?.minMessageId, 0),
              maxId: normalizeId(syncOptions?.maxMessageId, 0),
              startTime: syncOptions?.startTime,
              endTime: syncOptions?.endTime,
              skipMedia: !syncOptions?.syncMedia,
              expectedCount: totalCount,
              disableAutoProgress: true,
              takeoutConsent: true,
              task,
              syncOptions,
            }
            await processMessageBatch(task, takeoutMessages(chatId, opts), syncOptions, (c) => {
              updateProgress(c, totalCount)
            })

            if (!task.state.abortController.signal.aborted && !task.state.lastError) {
              task.updateProgress(100, 'Full sync completed')
            }
          }
          else {
            const needToSyncCount = Math.max(0, totalCount - stats.message_count)
            task.updateProgress(0, 'Starting incremental sync')

            const latestMessageId = normalizeId(stats.latest_message_id, 0)
            let backwardProcessed = 0
            // Phase 1: Backward
            const backwardOpts = {
              pagination: { ...pagination, offset: 0 },
              minId: normalizeId(syncOptions?.minMessageId ?? latestMessageId, 0),
              maxId: normalizeId(syncOptions?.maxMessageId, 0),
              startTime: syncOptions?.startTime,
              endTime: syncOptions?.endTime,
              skipMedia: !syncOptions?.syncMedia,
              expectedCount: needToSyncCount,
              disableAutoProgress: true,
              takeoutConsent: true,
              task,
              syncOptions,
            }
            const ok = await processMessageBatch(task, takeoutMessages(chatId, backwardOpts), syncOptions, (c) => {
              backwardProcessed = c
              updateProgress(backwardProcessed, needToSyncCount)
            }, latestMessageId > 0 ? latestMessageId : undefined)

            if (!ok)
              return

            // Phase 2: Forward
            const forwardOpts = {
              pagination: { ...pagination, offset: normalizeId(stats.first_message_id, 0) },
              minId: normalizeId(syncOptions?.minMessageId, 0),
              maxId: normalizeId(syncOptions?.maxMessageId, 0),
              startTime: syncOptions?.startTime,
              endTime: syncOptions?.endTime,
              skipMedia: !syncOptions?.syncMedia,
              expectedCount: needToSyncCount,
              disableAutoProgress: true,
              takeoutConsent: true,
              task,
              syncOptions,
            }
            await processMessageBatch(task, takeoutMessages(chatId, forwardOpts), syncOptions, (c) => {
              updateProgress(backwardProcessed + c, needToSyncCount)
            })

            if (!task.state.abortController.signal.aborted && !task.state.lastError) {
              task.updateProgress(100, 'Incremental sync completed')
            }
          }
        }
        catch (error) {
          logger.withError(error).withFields({ chatId }).error('Takeout failed for chat')
          task.updateError(error)
        }
        finally {
          if (!task.state.abortController.signal.aborted && !task.state.lastError) {
            // Read persisted state after processing, rather than returning the
            // stale pre-download snapshot captured before the Telegram request.
            await fetchChatSyncStats(chatId)
          }
          activeTasks.delete(task.state.taskId)
          runAbortControllersByTaskId.delete(task.state.taskId)
          ctx.metrics?.takeoutChatDurationMs.observe({ chatId }, performance.now() - chatStart)
        }
      }, { chatId })

      if (runAbortController.signal.aborted) {
        break
      }
    }
  }

  function abortTask(taskId: string) {
    logger.withFields({ taskId }).verbose('Aborting takeout task')
    runAbortControllersByTaskId.get(taskId)?.abort()
    const task = activeTasks.get(taskId)
    if (task) {
      task.abort()
      activeTasks.delete(taskId)
    }
    else {
      logger.withFields({ taskId }).warn('Task not found for abort')
    }
  }

  async function fetchChatSyncStats(chatId: string) {
    logger.withFields({ chatId }).verbose('Fetching chat sync stats')

    try {
      // Get total message count from Telegram
      const totalMessageCount = (await getTotalMessageCount(chatId)) ?? 0

      // Read local state after the remote request. A slow Telegram count must
      // not overwrite newer persisted-message statistics with an old snapshot.
      const stats = (await chatMessageStatsModels.getChatMessageStatsByChatId(ctx.getDB(), ctx.getCurrentAccountId(), chatId))?.unwrap()

      const syncedMessages = stats?.message_count ?? 0
      const firstMessageId = stats?.first_message_id ?? 0
      const latestMessageId = stats?.latest_message_id ?? 0

      // Calculate synced ranges
      const syncedRanges: Array<{ start: number, end: number }> = []
      if (firstMessageId > 0 && latestMessageId > 0) {
        // For now, we assume a continuous range from first to latest
        // In the future, we could query the DB for gaps
        syncedRanges.push({ start: firstMessageId, end: latestMessageId })
      }

      const chatSyncStats = {
        chatId,
        totalMessages: totalMessageCount,
        syncedMessages,
        firstMessageId,
        latestMessageId,
        oldestMessageDate: stats?.first_message_at ? new Date(stats.first_message_at * 1000) : undefined,
        newestMessageDate: stats?.latest_message_at ? new Date(stats.latest_message_at * 1000) : undefined,
        syncedRanges,
      }

      ctx.emitter.emit(CoreEventType.TakeoutStatsData, chatSyncStats)
    }
    catch (error) {
      logger.withError(error).error('Failed to fetch chat sync stats')
      ctx.withError(error, 'Failed to fetch chat sync stats')
    }
  }

  return {
    takeoutMessages,
    getTotalMessageCount,
    runTakeout,
    abortTask,
    fetchChatSyncStats,
  }
}
