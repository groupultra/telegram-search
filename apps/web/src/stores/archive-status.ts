import { useAccountStore, useBridge, useChatStore, useSessionStore } from '@tg-search/client'
import { defineStore, storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'

export interface HealthSnapshot {
  success?: boolean
  startedAt?: string
  uptimeSeconds?: number
}

export interface MonthlyActivityPoint {
  key: string
  label: string
  count: number
}

export function formatDurationCompact(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0)
    return ''

  const totalMinutes = Math.floor(seconds / 60)
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60

  if (days > 0)
    return `${days}d ${hours}h`
  if (hours > 0)
    return `${hours}h ${minutes}m`
  if (minutes > 0)
    return `${minutes}m`
  return `${Math.max(1, Math.floor(seconds))}s`
}

export function formatArchiveSpan(firstTs: number | null, lastTs: number | null): string {
  if (!firstTs || !lastTs)
    return '—'

  const fmt = (ts: number) => {
    const d = new Date(ts * 1000)
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}`
  }

  const start = fmt(firstTs)
  const now = new Date()
  const lastDate = new Date(lastTs * 1000)
  const isRecent = (now.getTime() - lastDate.getTime()) < 30 * 24 * 60 * 60 * 1000
  const end = isRecent ? 'Now' : fmt(lastTs)

  return start === end ? start : `${start} — ${end}`
}

const SHORT_MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function buildLast12MonthsSeries(
  countsByMonth: Record<string, number>,
  referenceDate: Date = new Date(),
): MonthlyActivityPoint[] {
  const result: MonthlyActivityPoint[] = []
  const year = referenceDate.getFullYear()
  const month = referenceDate.getMonth()

  for (let offset = 11; offset >= 0; offset -= 1) {
    const d = new Date(year, month - offset, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    result.push({
      key,
      label: SHORT_MONTH_LABELS[d.getMonth()],
      count: countsByMonth[key] ?? 0,
    })
  }
  return result
}

export const useArchiveStatusStore = defineStore('archive-status', () => {
  const bridge = useBridge()
  const accountStore = useAccountStore()
  const chatStore = useChatStore()
  const sessionStore = useSessionStore()
  const { isReady } = storeToRefs(accountStore)
  const { chats } = storeToRefs(chatStore)
  const { activeSessionId } = storeToRefs(sessionStore)

  const totalIndexedMessages = ref<number | null>(null)
  const indexedCountByChatId = ref<Record<string, number>>({})
  const monthlyCountByKey = ref<Record<string, number>>({})
  const firstMessageTimestamp = ref<number | null>(null)
  const lastMessageTimestamp = ref<number | null>(null)
  const isLoadingStats = ref(false)
  const hasLoadedStats = ref(false)
  let statsRequestSeq = 0
  let loadedForSessionId: string | null = null

  function resetStats() {
    statsRequestSeq += 1
    totalIndexedMessages.value = null
    indexedCountByChatId.value = {}
    monthlyCountByKey.value = {}
    firstMessageTimestamp.value = null
    lastMessageTimestamp.value = null
    hasLoadedStats.value = false
    isLoadingStats.value = false
    loadedForSessionId = null
  }

  const serverOnline = ref<boolean | null>(null)
  const serverStartedAtMs = ref<number | null>(null)
  const baseUptimeSeconds = ref<number | null>(null)
  const fetchedAtMs = ref<number>(Date.now())
  const nowMs = ref<number>(Date.now())

  let tickTimer: number | undefined

  function ensureTicker() {
    if (tickTimer != null || typeof window === 'undefined')
      return
    tickTimer = window.setInterval(() => {
      nowMs.value = Date.now()
    }, 30_000)
  }

  const uptimeSeconds = computed<number | null>(() => {
    if (serverStartedAtMs.value != null) {
      return Math.max(0, Math.floor((nowMs.value - serverStartedAtMs.value) / 1000))
    }
    if (baseUptimeSeconds.value != null) {
      const elapsed = Math.max(0, Math.floor((nowMs.value - fetchedAtMs.value) / 1000))
      return baseUptimeSeconds.value + elapsed
    }
    return null
  })

  const uptimeLabel = computed(() => formatDurationCompact(uptimeSeconds.value))

  const indexedChatCount = computed(() => {
    return Object.values(indexedCountByChatId.value).filter(count => count > 0).length
  })

  const archiveSpanLabel = computed(() => formatArchiveSpan(firstMessageTimestamp.value, lastMessageTimestamp.value))

  const effectiveTotalMessages = computed<number>(() => {
    if (totalIndexedMessages.value != null)
      return totalIndexedMessages.value
    return chats.value.reduce((sum, chat) => sum + (chat.messageCount ?? 0), 0)
  })

  const monthlyActivity = computed<MonthlyActivityPoint[]>(() =>
    buildLast12MonthsSeries(monthlyCountByKey.value),
  )

  const monthlyTotal = computed(() =>
    monthlyActivity.value.reduce((sum, item) => sum + item.count, 0),
  )

  const overallCoveragePercent = computed<number | null>(() => {
    let totalRemote = 0
    let totalSynced = 0
    for (const chat of chats.value) {
      const remote = chat.messageCount ?? 0
      if (remote <= 0)
        continue
      const synced = indexedCountByChatId.value[String(chat.id)] ?? 0
      totalRemote += remote
      totalSynced += Math.min(remote, synced)
    }
    if (totalRemote <= 0)
      return null
    return Math.max(0, Math.min(100, Math.round((totalSynced / totalRemote) * 100)))
  })

  async function fetchHealth() {
    ensureTicker()
    try {
      const res = await fetch('/api/health', { cache: 'no-store' })
      if (!res.ok) {
        serverOnline.value = false
        return
      }
      const data = await res.json() as HealthSnapshot
      serverOnline.value = Boolean(data?.success ?? true)
      fetchedAtMs.value = Date.now()
      nowMs.value = fetchedAtMs.value
      if (data.startedAt) {
        const parsed = Date.parse(data.startedAt)
        if (Number.isFinite(parsed)) {
          serverStartedAtMs.value = parsed
        }
      }
      if (typeof data.uptimeSeconds === 'number' && Number.isFinite(data.uptimeSeconds)) {
        baseUptimeSeconds.value = data.uptimeSeconds
      }
    }
    catch {
      serverOnline.value = false
    }
  }

  async function fetchStats(force = false) {
    const currentSessionId = activeSessionId.value ?? null
    if (!isReady.value)
      return
    if (loadedForSessionId !== null && loadedForSessionId !== currentSessionId)
      resetStats()
    if (isLoadingStats.value && !force)
      return
    if (hasLoadedStats.value && !force && loadedForSessionId === currentSessionId)
      return

    const requestSeq = ++statsRequestSeq
    isLoadingStats.value = true
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
      const now = new Date()
      const twelveMonthsAgoSec = Math.floor(new Date(now.getFullYear(), now.getMonth() - 11, 1).getTime() / 1000)

      const [chatResult, monthResult] = await Promise.all([
        bridge.application.getLocalStats({ groupBy: 'chat', timeZone }),
        bridge.application.getLocalStats({ groupBy: 'month', timeZone, from: twelveMonthsAgoSec }).catch(() => null),
      ])

      if (requestSeq !== statsRequestSeq || (activeSessionId.value ?? null) !== currentSessionId)
        return

      if (chatResult.ok) {
        totalIndexedMessages.value = chatResult.data.total
        const map: Record<string, number> = {}
        let minTs: number | null = null
        let maxTs: number | null = null
        for (const bucket of chatResult.data.buckets) {
          map[bucket.key] = bucket.count
          if (bucket.firstTimestamp > 0) {
            minTs = minTs == null ? bucket.firstTimestamp : Math.min(minTs, bucket.firstTimestamp)
          }
          if (bucket.lastTimestamp > 0) {
            maxTs = maxTs == null ? bucket.lastTimestamp : Math.max(maxTs, bucket.lastTimestamp)
          }
        }
        indexedCountByChatId.value = map
        firstMessageTimestamp.value = minTs
        lastMessageTimestamp.value = maxTs
        loadedForSessionId = currentSessionId
        hasLoadedStats.value = true
      }

      if (monthResult && monthResult.ok) {
        const monthMap: Record<string, number> = {}
        for (const bucket of monthResult.data.buckets) {
          monthMap[bucket.key] = bucket.count
        }
        monthlyCountByKey.value = monthMap
      }
    }
    catch {
      // Gracefully keep cached or fallback counts if stats RPC is unavailable
    }
    finally {
      if (requestSeq === statsRequestSeq)
        isLoadingStats.value = false
    }
  }

  async function refresh() {
    await Promise.all([
      fetchHealth(),
      fetchStats(true),
    ])
  }

  watch(activeSessionId, (next, prev) => {
    if (next !== prev) {
      resetStats()
      if (isReady.value)
        void fetchStats(true)
    }
  })

  watch(isReady, (ready) => {
    if (ready) {
      void fetchHealth()
      void fetchStats(false)
    }
  }, { immediate: true })

  return {
    totalIndexedMessages,
    indexedCountByChatId,
    monthlyCountByKey,
    monthlyActivity,
    monthlyTotal,
    overallCoveragePercent,
    firstMessageTimestamp,
    lastMessageTimestamp,
    isLoadingStats,
    hasLoadedStats,
    serverOnline,
    serverStartedAtMs,
    baseUptimeSeconds,
    uptimeSeconds,
    uptimeLabel,
    indexedChatCount,
    archiveSpanLabel,
    effectiveTotalMessages,
    resetStats,
    fetchHealth,
    fetchStats,
    refresh,
  }
})
