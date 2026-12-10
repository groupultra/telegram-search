import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import { buildActivityHeatmapWeeks, formatArchiveSpan, formatDurationCompact, useArchiveStatusStore } from '../archive-status'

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

  it('builds a 52-week GitHub-style daily heatmap grid with 0..4 intensity levels', () => {
    const refDate = new Date(2026, 11, 5) // Sat Dec 5, 2026
    const weeks = buildActivityHeatmapWeeks({
      '2026-12-01': 10,
      '2026-12-02': 40,
      '2026-12-03': 70,
      '2026-12-05': 100,
    }, 52, refDate)

    expect(weeks).toHaveLength(52)
    expect(weeks[0].days).toHaveLength(7)
    const lastWeek = weeks[51]
    const dec5 = lastWeek.days.find(d => d.key === '2026-12-05')
    const dec4 = lastWeek.days.find(d => d.key === '2026-12-04')
    expect(dec5).toEqual({ key: '2026-12-05', count: 100, level: 4, isFuture: false })
    expect(dec4).toEqual({ key: '2026-12-04', count: 0, level: 0, isFuture: false })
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
        if (input.groupBy === 'day') {
          return Promise.resolve({
            ok: true,
            data: { total: 42, buckets: [{ key: '2026-12-05', count: 42, firstTimestamp: 1700000000, lastTimestamp: 1700000500 }] },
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
