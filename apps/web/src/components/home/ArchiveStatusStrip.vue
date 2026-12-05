<script setup lang="ts">
import { useChatStore, useSyncTaskStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import { useArchiveStatusStore } from '@/stores/archive-status'

import EntityAvatar from '../avatar/EntityAvatar.vue'

import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Progress } from '../ui/Progress'
import { Separator } from '../ui/Separator'

const { t } = useI18n()
const router = useRouter()
const chatStore = useChatStore()
const syncTaskStore = useSyncTaskStore()
const archiveStatus = useArchiveStatusStore()

const { chats } = storeToRefs(chatStore)
const { currentTask, currentTaskProgress } = storeToRefs(syncTaskStore)
const {
  effectiveTotalMessages,
  indexedChatCount,
  indexedCountByChatId,
  heatmapWeeks,
  yearlyActivityTotal,
  activeDaysCount,
  overallCoveragePercent,
  archiveSpanLabel,
  uptimeLabel,
  serverOnline,
} = storeToRefs(archiveStatus)

const isTaskInProgress = computed(() =>
  !!currentTask.value && currentTaskProgress.value >= 0 && currentTaskProgress.value < 100,
)

const indexedDisplayChats = computed(() => {
  if (indexedChatCount.value > 0)
    return `${indexedChatCount.value} / ${chats.value.length}`
  return String(chats.value.length)
})

const hasHeatmapData = computed(() => yearlyActivityTotal.value > 0)

const heatmapLegendLevels = [0, 1, 2, 3, 4] as const
const weekdayRows = [0, 1, 2, 3, 4, 5, 6] as const

function heatmapCellColor(level: 0 | 1 | 2 | 3 | 4): string {
  return `var(--heatmap-${level})`
}

// Prioritize incomplete chats first (so user can sync gaps in 1 click), then largest indexed chats
const coverageItems = computed(() => {
  const rows = chats.value
    .map((chat) => {
      const total = chat.messageCount ?? 0
      const synced = indexedCountByChatId.value[String(chat.id)] ?? 0
      const percent = total > 0 ? Math.max(0, Math.min(100, Math.round((Math.min(total, synced) / total) * 100))) : null
      return {
        id: chat.id,
        name: chat.name,
        avatarFileId: chat.avatarFileId,
        total,
        synced,
        percent,
      }
    })
    .filter(item => item.total > 0 || item.synced > 0)

  rows.sort((a, b) => {
    const aIncomplete = a.percent !== null && a.percent < 100 ? 0 : 1
    const bIncomplete = b.percent !== null && b.percent < 100 ? 0 : 1
    if (aIncomplete !== bIncomplete)
      return aIncomplete - bIncomplete
    return b.total - a.total
  })

  return rows.slice(0, 4)
})

// Real unread attention items (falls back to top active chats when inbox is clear)
const attentionChats = computed(() => {
  const unread = [...chats.value]
    .filter(chat => (chat.unreadCount ?? 0) > 0)
    .sort((a, b) => (b.unreadCount ?? 0) - (a.unreadCount ?? 0))

  if (unread.length > 0)
    return unread.slice(0, 3)

  return [...chats.value]
    .sort((a, b) => {
      const ta = a.lastMessageDate ? new Date(a.lastMessageDate).getTime() : 0
      const tb = b.lastMessageDate ? new Date(b.lastMessageDate).getTime() : 0
      return tb - ta
    })
    .slice(0, 3)
})

function openCoverageItem(item: { id: number, percent: number | null }) {
  if (item.percent !== null && item.percent < 100) {
    void router.push({ path: '/sync', query: { chatId: String(item.id) } })
    return
  }
  void router.push(`/chat/${item.id}`)
}

function openChat(chatId: number) {
  void router.push(`/chat/${chatId}`)
}
</script>

<template>
  <!-- Card-free shadcn Archive Dashboard: 4 real-data bands separated only by 1px hairlines -->
  <div class="space-y-6">
    <!-- Band 1: 4-Metric KPI Strip (natural intrinsic widths prevent Span/Uptime collisions) -->
    <div class="grid grid-cols-2 gap-x-6 gap-y-5 sm:flex sm:flex-wrap sm:items-end sm:justify-between">
      <div class="min-w-0 shrink-0">
        <p class="text-[24px] text-[var(--fg-primary)] font-medium leading-[28px] tracking-[-0.03em] tabular-nums md:text-[26px]">
          {{ effectiveTotalMessages.toLocaleString() }}
        </p>
        <p class="mt-1.5 text-[12px] text-[var(--fg-tertiary)]">
          {{ t('home.indexedMessages') }}
        </p>
      </div>

      <button
        type="button"
        class="min-w-0 shrink-0 cursor-pointer text-left transition-opacity hover:opacity-75"
        @click="router.push('/sync')"
      >
        <p class="text-[24px] text-[var(--fg-primary)] font-medium leading-[28px] tracking-[-0.03em] tabular-nums md:text-[26px]">
          {{ indexedDisplayChats }}
        </p>
        <p class="mt-1.5 text-[12px] text-[var(--fg-tertiary)]">
          {{ t('home.indexedChats') }}
        </p>
      </button>

      <div class="min-w-0 shrink-0">
        <p class="whitespace-nowrap text-[17px] text-[var(--fg-primary)] font-medium leading-[28px] tracking-[-0.02em] tabular-nums md:text-[18px]">
          {{ archiveSpanLabel }}
        </p>
        <p class="mt-1.5 text-[12px] text-[var(--fg-tertiary)]">
          {{ t('home.archiveSpan') }}
        </p>
      </div>

      <div class="min-w-0 shrink-0">
        <button
          v-if="isTaskInProgress"
          type="button"
          class="inline-flex cursor-pointer items-center gap-2 text-[24px] text-[var(--accent-soft-fg)] font-medium leading-[28px] tracking-[-0.03em] tabular-nums md:text-[26px] hover:opacity-80"
          @click="router.push('/sync')"
        >
          <span>{{ Math.round(currentTaskProgress) }}%</span>
        </button>
        <div
          v-else
          class="flex items-center gap-2 whitespace-nowrap text-[24px] text-[var(--fg-primary)] font-medium leading-[28px] tracking-[-0.03em] tabular-nums md:text-[26px]"
        >
          <span
            class="h-2 w-2 shrink-0 rounded-full"
            :class="serverOnline === false ? 'bg-[var(--fg-quaternary)]' : 'bg-[var(--status-success)]'"
          />
          <span>{{ uptimeLabel || t('home.online') }}</span>
        </div>
        <p class="mt-1.5 text-[12px] text-[var(--fg-tertiary)]">
          {{ isTaskInProgress ? t('sync.syncing') : t('home.uptime') }}
        </p>
      </div>
    </div>

    <!-- Band 2: GitHub-style 52-Week Contribution Heatmap -->
    <template v-if="hasHeatmapData">
      <Separator />

      <div class="space-y-2.5">
        <div class="flex items-baseline justify-between gap-4">
          <p class="text-[13px] text-[var(--fg-primary)] font-medium">
            {{ t('home.dashboardActivity') }}
          </p>
          <p class="text-[12px] text-[var(--fg-tertiary)] tabular-nums">
            {{ t('home.last12Months') }} · {{ yearlyActivityTotal.toLocaleString() }}
          </p>
        </div>

        <div class="no-scrollbar overflow-x-auto pb-0.5">
          <div class="min-w-[520px]">
            <!-- Month labels row aligned to 52 week columns -->
            <div class="mb-1.5 flex items-center gap-2">
              <div class="w-6 shrink-0" />
              <div class="grid flex-1 gap-[2.5px]" :style="{ gridTemplateColumns: `repeat(${heatmapWeeks.length}, minmax(0, 1fr))` }">
                <span
                  v-for="week in heatmapWeeks"
                  :key="`m-${week.index}`"
                  class="overflow-visible whitespace-nowrap text-[10px] text-[var(--fg-quaternary)] leading-3"
                >
                  {{ week.monthLabel }}
                </span>
              </div>
            </div>

            <!-- 7 weekday rows × 52 week columns (strict 1:1 square cells; weekday labels use h-0 flex-1 so they never stretch grid height) -->
            <div class="flex items-start gap-2">
              <!-- Weekday axis (Mon / Wed / Fri) -->
              <div class="w-6 flex shrink-0 flex-col self-stretch gap-[2.5px] text-[9.5px] text-[var(--fg-quaternary)] leading-none">
                <span
                  v-for="row in weekdayRows"
                  :key="`wd-${row}`"
                  class="h-0 flex flex-1 items-center overflow-visible"
                >
                  {{ row === 1 ? 'Mon' : row === 3 ? 'Wed' : row === 5 ? 'Fri' : '' }}
                </span>
              </div>

              <!-- 52-week contribution cells (flex-col ensures strict 1:1 aspect-square cells) -->
              <div
                class="grid flex-1 gap-[2.5px]"
                :style="{ gridTemplateColumns: `repeat(${heatmapWeeks.length}, minmax(0, 1fr))` }"
              >
                <div
                  v-for="week in heatmapWeeks"
                  :key="`w-${week.index}`"
                  class="flex flex-col gap-[2.5px]"
                >
                  <div
                    v-for="cell in week.days"
                    :key="cell.key"
                    class="aspect-square w-full rounded-[2px] transition-transform duration-100 hover:scale-125"
                    :class="cell.isFuture ? 'opacity-0 pointer-events-none' : ''"
                    :style="cell.isFuture ? undefined : {
                      backgroundColor: heatmapCellColor(cell.level),
                      boxShadow: 'inset 0 0 0 1px var(--heatmap-border)',
                    }"
                    :title="cell.isFuture ? undefined : `${cell.key} · ${cell.count.toLocaleString()}`"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Bottom metadata: active days count + Less / More legend -->
        <div class="flex items-center justify-between gap-4 pt-0.5 text-[11px] text-[var(--fg-tertiary)] tabular-nums">
          <span>{{ t('home.activeDays', { count: activeDaysCount }) }}</span>
          <div class="flex items-center gap-1.5">
            <span>{{ t('home.heatmapLess') }}</span>
            <div class="flex items-center gap-[3px]">
              <span
                v-for="lvl in heatmapLegendLevels"
                :key="lvl"
                class="inline-block h-2.5 w-2.5 rounded-[2px]"
                :style="{
                  backgroundColor: heatmapCellColor(lvl),
                  boxShadow: 'inset 0 0 0 1px var(--heatmap-border)',
                }"
              />
            </div>
            <span>{{ t('home.heatmapMore') }}</span>
          </div>
        </div>
      </div>
    </template>

    <!-- Band 3: Archive Coverage & Sync Priority -->
    <template v-if="coverageItems.length > 0">
      <Separator />

      <div class="space-y-3">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-baseline gap-2.5">
            <p class="text-[13px] text-[var(--fg-primary)] font-medium">
              {{ t('home.archiveCoverage') }}
            </p>
            <span
              v-if="overallCoveragePercent !== null"
              class="text-[12px] text-[var(--fg-tertiary)] tabular-nums"
            >
              {{ overallCoveragePercent }}%
            </span>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            class="h-7 px-2 text-[12px] text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]"
            @click="router.push('/sync')"
          >
            <span>{{ t('home.manageSync') }}</span>
            <span class="i-lucide-arrow-right h-3.5 w-3.5" />
          </Button>
        </div>

        <Progress
          v-if="overallCoveragePercent !== null"
          :model-value="overallCoveragePercent"
          size="xs"
        />

        <div class="divide-y divide-[var(--border-subtle)]">
          <button
            v-for="item in coverageItems"
            :key="item.id"
            type="button"
            class="h-10.5 w-full flex cursor-pointer items-center gap-3 rounded-[8px] px-2 text-left transition-colors -mx-2 hover:bg-[var(--surface-subtle)]"
            @click="openCoverageItem(item)"
          >
            <EntityAvatar
              :id="item.id"
              entity="other"
              entity-type="chat"
              :file-id="item.avatarFileId"
              :name="item.name"
              size="xs"
              :ensure-on-mount="false"
              class="shrink-0"
            />

            <span class="min-w-0 flex-1 truncate text-[13.5px] text-[var(--fg-primary)]">
              {{ item.name }}
            </span>

            <div class="w-28 shrink-0 hidden sm:block">
              <Progress
                :model-value="item.percent ?? 0"
                size="xs"
              />
            </div>

            <span
              class="w-10 shrink-0 text-right text-[12px] tabular-nums"
              :class="item.percent !== null && item.percent < 100
                ? 'text-[var(--fg-primary)] font-medium'
                : 'text-[var(--fg-tertiary)]'"
            >
              {{ item.percent !== null ? `${item.percent}%` : '—' }}
            </span>
          </button>
        </div>
      </div>
    </template>

    <!-- Band 4: Unread & Active Attention -->
    <template v-if="attentionChats.length > 0">
      <Separator />

      <div class="space-y-3">
        <div class="flex items-center justify-between gap-3">
          <p class="text-[13px] text-[var(--fg-primary)] font-medium">
            {{ t('home.needsAttention') }}
          </p>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            class="h-7 px-2 text-[12px] text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]"
            @click="router.push('/chats')"
          >
            <span>{{ t('home.viewAllChats') }}</span>
            <span class="i-lucide-arrow-right h-3.5 w-3.5" />
          </Button>
        </div>

        <div class="divide-y divide-[var(--border-subtle)]">
          <button
            v-for="chat in attentionChats"
            :key="chat.id"
            type="button"
            class="w-full flex cursor-pointer items-center justify-between gap-3.5 rounded-[8px] px-2 py-2.5 text-left transition-colors -mx-2 hover:bg-[var(--surface-subtle)]"
            @click="openChat(chat.id)"
          >
            <div class="min-w-0 flex flex-1 items-center gap-3">
              <EntityAvatar
                :id="chat.id"
                entity="other"
                entity-type="chat"
                :file-id="chat.avatarFileId"
                :name="chat.name"
                size="sm"
                :ensure-on-mount="false"
                class="shrink-0"
              />
              <div class="min-w-0 flex-1">
                <p class="truncate text-[13.5px] text-[var(--fg-primary)] font-medium">
                  {{ chat.name }}
                </p>
                <p v-if="chat.lastMessage" class="mt-0.5 truncate text-[12px] text-[var(--fg-tertiary)]">
                  {{ chat.lastMessage }}
                </p>
              </div>
            </div>

            <Badge
              v-if="chat.unreadCount && chat.unreadCount > 0"
              variant="default"
            >
              {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
            </Badge>
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
