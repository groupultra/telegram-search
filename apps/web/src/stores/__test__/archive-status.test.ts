import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import { buildLast12MonthsSeries, formatArchiveSpan, formatDurationCompact, useArchiveStatusStore } from '../archive-status'

const isReadyRef = ref(true)
const chatsRef = ref<Array<{ messageCount?: number }>>([])
const activeSessionIdRef = ref<string | null>('session-a')
const getLocalStatsMock = vi.fn()

vi.mock('@tg-search/client', () => ({
  useBridge: () => ({
    application: {
      getLocalStats: getLocalStatsMock,
    },
  }),
  useAccountStore: () => ({
    isReady: isReadyRef,
  }),
  useChatStore: () => ({
    chats: chatsRef,
  }),
  useSessionStore: () => ({
    activeSessionId: activeSessionIdRef,
  }),
}))

describe('archive-status formatters', () => {
  it('formats server uptime compactly across seconds, minutes, hours, and days', () => {
    expect(formatDurationCompact(null)).toBe('')
    expect(formatDurationCompact(-5)).toBe('')
    expect(formatDurationCompact(42)).toBe('42s')
    expect(formatDurationCompact(60 * 14)).toBe('14m')
    expect(formatDurationCompact(60 * 60 * 6 + 60 * 25)).toBe('6h 25m')
    expect(formatDurationCompact(60 * 60 * 24 * 4 + 60 * 60 * 12)).toBe('4d 12h')
  })

  it('formats archive span cleanly with Now for recent timestamps', () => {
    expect(formatArchiveSpan(null, null)).toBe('—')
    const nowSec = Math.floor(Date.now() / 1000)
    const oldSec = Math.floor(Date.UTC(2021, 2, 15) / 1000)
    expect(formatArchiveSpan(oldSec, nowSec - 3600)).toBe('2021.03 — Now')
    const olderEnd = Math.floor(Date.UTC(2023, 10, 1) / 1000)
    expect(formatArchiveSpan(oldSec, olderEnd)).toBe('2021.03 — 2023.11')
  })

  it('builds a complete chronological 12-month series filling missing months with zero', () => {
    const refDate = new Date(2026, 11, 5) // Dec 2026
    const series = buildLast12MonthsSeries({ '2026-01': 120, '2026-12': 450 }, refDate)
    expect(series).toHaveLength(12)
    expect(series[0]).toEqual({ key: '2026-01', label: 'Jan', count: 120 })
    expect(series[1]).toEqual({ key: '2026-02', label: 'Feb', count: 0 })
    expect(series[11]).toEqual({ key: '2026-12', label: 'Dec', count: 450 })
  })
})

describe('useArchiveStatusStore account-switch invalidation', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    isReadyRef.value = true
    chatsRef.value = []
    activeSessionIdRef.value = 'session-a'
    getLocalStatsMock.mockReset()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, uptimeSeconds: 120 }),
    }))
  })

  // Regression: switching from account A to account B previously kept hasLoadedStats=true
  // and allowed stale counts (or an in-flight response from A) to persist for B.
  it('resets cached stats on session switch and ignores stale responses from the prior account', async () => {
    let resolveSessionAChats!: (value: unknown) => void
    getLocalStatsMock
      .mockImplementation((input: { groupBy?: string }) => {
        if (activeSessionIdRef.value === 'session-a' && input.groupBy === 'chat') {
          return new Promise((resolve) => {
            resolveSessionAChats = resolve
          })
        }
        if (input.groupBy === 'month') {
          return Promise.resolve({
            ok: true,
            data: { total: 42, buckets: [{ key: '2026-12', count: 42, firstTimestamp: 1700000000, lastTimestamp: 1700000500 }] },
          })
        }
        return Promise.resolve({
          ok: true,
          data: {
            total: 42,
            buckets: [{ key: '2001', count: 42, firstTimestamp: 1700000000, lastTimestamp: 1700000500 }],
          },
        })
      })

    const store = useArchiveStatusStore()
    await nextTick()

    // Switch to session-b while session-a stats request is still in flight
    activeSessionIdRef.value = 'session-b'
    await nextTick()
    await Promise.resolve()
    await Promise.resolve()

    expect(store.totalIndexedMessages).toBe(42)
    expect(store.indexedCountByChatId['2001']).toBe(42)

    // Now resolve the stale session-a response; it must not overwrite session-b's counts
    resolveSessionAChats({
      ok: true,
      data: {
        total: 9999,
        buckets: [{ key: '1001', count: 9999, firstTimestamp: 1600000000, lastTimestamp: 1600000500 }],
      },
    })
    await Promise.resolve()
    await nextTick()

    expect(store.totalIndexedMessages).toBe(42)
    expect(store.indexedCountByChatId['1001']).toBeUndefined()
  })
})
