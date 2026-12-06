import { describe, expect, it, vi } from 'vitest'

import { bindReadOperations } from './read-runtime'

function fakeRuntime() {
  return {
    invokes: {
      messages: { list: vi.fn(async (_input: object) => ({ ok: true, data: { items: [] } })) },
      database: { rebuildIndexes: vi.fn(async (_input: object) => ({ ok: true, data: {} })) },
    },
    streams: { sync: vi.fn() },
  }
}

describe('bindReadOperations', () => {
  it('arms the watchdog with the shared deadline when a read starts', async () => {
    // Issue #719: a read that starves the event loop must still end the process.
    const watchdog = { arm: vi.fn(), disarm: vi.fn() }
    const deadlineAt = Date.now() + 60_000
    const runtime = bindReadOperations(fakeRuntime(), { signal: new AbortController().signal, deadlineAt }, watchdog)
    await runtime.invokes.messages.list({})
    expect(watchdog.arm).toHaveBeenCalledWith(deadlineAt)
  })

  it('does not hard-stop database maintenance, whose deadline is checked between statements', async () => {
    const watchdog = { arm: vi.fn(), disarm: vi.fn() }
    const runtime = bindReadOperations(fakeRuntime(), { signal: new AbortController().signal, deadlineAt: Date.now() + 60_000 }, watchdog)
    await runtime.invokes.database.rebuildIndexes({})
    expect(watchdog.arm).not.toHaveBeenCalled()
  })

  it('leaves streams such as sync and export unbounded', () => {
    const watchdog = { arm: vi.fn(), disarm: vi.fn() }
    const runtime = bindReadOperations(fakeRuntime(), { signal: new AbortController().signal, deadlineAt: Date.now() + 60_000 }, watchdog)
    runtime.streams.sync()
    expect(watchdog.arm).not.toHaveBeenCalled()
  })
})
