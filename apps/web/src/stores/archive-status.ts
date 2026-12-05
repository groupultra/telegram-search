import { useAccountStore, useBridge, useChatStore, useSessionStore } from '@tg-search/client'
import { defineStore, storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'

export interface HealthSnapshot {
  success?: boolean
  startedAt?: string
  uptimeSeconds?: number
}

export interface ActivityHeatmapCell {
  key: string
  count: number
  level: 0 | 1 | 2 | 3 | 4
  isFuture: boolean
}

export interface ActivityHeatmapWeek {
  index: number
  monthLabel: string
  days: ActivityHeatmapCell[]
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

function toLocalDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function buildActivityHeatmapWeeks(
  countsByDay: Record<string, number>,
  totalWeeks = 52,
  referenceDate: Date = new Date(),
): ActivityHeatmapWeek[] {
  const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate())
  // End of the last column is Saturday of today's week (GitHub Sunday-to-Saturday columns)
  const endSaturday = new Date(today)
  endSaturday.setDate(today.getDate() + (6 - today.getDay()))

  const startSunday = new Date(endSaturday)
  startSunday.setDate(endSaturday.getDate() - (totalWeeks * 7 - 1))

  // Compute robust upper scale (p92 of non-zero days) so outlier days don't flatten the ramp
  const nonZeroCounts: number[] = []
  const cursor = new Date(startSunday)
  for (let i = 0; i < totalWeeks * 7; i += 1) {
    if (cursor <= today) {
      const c = countsByDay[toLocalDayKey(cursor)] ?? 0
      if (c > 0)
        nonZeroCounts.push(c)
    }
    cursor.setDate(cursor.getDate() + 1)
  }
  nonZeroCounts.sort((a, b) => a - b)
  const scaleCeiling = nonZeroCounts.length > 0
    ? Math.max(1, nonZeroCounts[Math.min(nonZeroCounts.length - 1, Math.floor(nonZeroCounts.length * 0.92))])
    : 1

  function toLevel(count: number): 0 | 1 | 2 | 3 | 4 {
    if (count <= 0)
      return 0
    const ratio = count / scaleCeiling
    if (ratio <= 0.25)
      return 1
    if (ratio <= 0.5)
      return 2
    if (ratio <= 0.78)
      return 3
    return 4
  }

  const weeks: ActivityHeatmapWeek[] = []
  const dayCursor = new Date(startSunday)
  let lastLabeledMonth = -1
  let lastLabelWeekIdx = -4

  for (let w = 0; w < totalWeeks; w += 1) {
    const days: ActivityHeatmapCell[] = []
    let monthLabel = ''

    for (let d = 0; d < 7; d += 1) {
      const isFuture = dayCursor > today
      const key = toLocalDayKey(dayCursor)
      const count = isFuture ? 0 : (countsByDay[key] ?? 0)

      if (!isFuture && d === 0) {
        const m = dayCursor.getMonth()
        if (m !== lastLabeledMonth && (w - lastLabelWeekIdx) >= 3) {
          monthLabel = SHORT_MONTH_LABELS[m]
          lastLabeledMonth = m
          lastLabelWeekIdx = w
        }
      }

      days.push({
        key,
        count,
        level: isFuture ? 0 : toLevel(count),
        isFuture,
      })

      dayCursor.setDate(dayCursor.getDate() + 1)
    }

    weeks.push({
      index: w,
      monthLabel,
      days,
    })
  }

  return weeks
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
  const dailyCountByKey = ref<Record<string, number>>({})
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
    dailyCountByKey.value = {}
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

  const heatmapWeeks = computed<ActivityHeatmapWeek[]>(() =>
    buildActivityHeatmapWeeks(dailyCountByKey.value, 52),
  )

  const yearlyActivityTotal = computed(() =>
    heatmapWeeks.value.reduce(
      (sum, week) => sum + week.days.reduce((wSum, day) => wSum + day.count, 0),
      0,
    ),
  )

  const activeDaysCount = computed(() =>
    heatmapWeeks.value.reduce(
      (sum, week) => sum + week.days.filter(day => !day.isFuture && day.count > 0).length,
      0,
    ),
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
      const start52WeeksSec = Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 371).getTime() / 1000)

      const [chatResult, dayResult] = await Promise.all([
        bridge.application.getLocalStats({ groupBy: 'chat', timeZone }),
        bridge.application.getLocalStats({ groupBy: 'day', timeZone, from: start52WeeksSec }).catch(() => null),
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

      if (dayResult && dayResult.ok) {
        const dayMap: Record<string, number> = {}
        for (const bucket of dayResult.data.buckets) {
          dayMap[bucket.key] = bucket.count
        }
        dailyCountByKey.value = dayMap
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
    dailyCountByKey,
    heatmapWeeks,
    yearlyActivityTotal,
    activeDaysCount,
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
