import type { ReadOperationOptions } from '@tg-search/core'

import type { ReadWatchdog } from './read-watchdog'

import { toAppError, withReadOperation } from '@tg-search/core'

/**
 * Preserve one absolute deadline across every transport hop. No transport retries.
 * Each read arms `watchdog`, the hard stop for reads that never yield back to the event loop.
 * Database maintenance is excluded: its deadline is only checked between DDL statements,
 * and killing a statement mid-write could damage the store. Streams (sync, export) stay unbounded.
 */
export function bindReadOperations<Runtime extends { invokes: object }>(runtime: Runtime, options: Required<Pick<ReadOperationOptions, 'signal' | 'deadlineAt'>>, watchdog?: Pick<ReadWatchdog, 'arm'>): Runtime {
  type Invoke = (input: Record<string, unknown>, options?: ReadOperationOptions) => Promise<unknown>
  const source = runtime.invokes as Record<string, Record<string, Invoke>>
  const invokes: Record<string, Record<string, Invoke>> = { ...source }
  for (const group of ['chats', 'messages', 'stats', 'media', 'database']) {
    invokes[group] = Object.fromEntries(Object.entries(source[group] ?? {}).map(([name, invoke]) => [name, async (input: Record<string, unknown>, requestOptions?: ReadOperationOptions) => {
      if (group !== 'database')
        watchdog?.arm(options.deadlineAt)
      try {
        return await withReadOperation({ ...options, signal: requestOptions?.signal ? AbortSignal.any([options.signal, requestOptions.signal]) : options.signal }, scope => scope.wait(invoke({ ...input, operation: { deadlineAt: options.deadlineAt } }, { signal: scope.signal })))
      }
      catch (error) {
        // Eventa rejects on transport cancellation; keep the CLI error envelope stable.
        if (options.signal.aborted)
          return { ok: false, error: { code: 'REQUEST_CANCELLED', message: 'Read cancelled', retryable: false } }
        return { ok: false, error: toAppError(error) }
      }
    }]))
  }
  return { ...runtime, invokes } as Runtime
}
