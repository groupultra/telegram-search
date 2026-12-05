<script setup lang="ts">
import { useChatStore, useSyncTaskStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import { useArchiveStatusStore } from '@/stores/archive-status'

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
  monthlyActivity,
  monthlyTotal,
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

const monthlyPeak = computed(() =>
  Math.max(1, ...monthlyActivity.value.map(item => item.count)),
)

const hasActivityData = computed(() =>
  monthlyActivity.value.some(item => item.count > 0),
)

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
    <!-- Band 1: 4-Metric KPI Strip -->
    <div class="grid grid-cols-2 gap-x-8 gap-y-6 sm:grid-cols-4">
      <div class="min-w-0">
        <p class="text-[26px] text-[var(--fg-primary)] font-medium leading-none tracking-[-0.03em] tabular-nums md:text-[28px]">
          {{ effectiveTotalMessages.toLocaleString() }}
        </p>
        <p class="mt-2 text-[12px] text-[var(--fg-tertiary)]">
          {{ t('home.indexedMessages') }}
        </p>
      </div>

      <button
        type="button"
        class="min-w-0 cursor-pointer text-left transition-opacity hover:opacity-75"
        @click="router.push('/sync')"
      >
        <p class="text-[26px] text-[var(--fg-primary)] font-medium leading-none tracking-[-0.03em] tabular-nums md:text-[28px]">
          {{ indexedDisplayChats }}
        </p>
        <p class="mt-2 text-[12px] text-[var(--fg-tertiary)]">
          {{ t('home.indexedChats') }}
        </p>
      </button>

      <div class="min-w-0">
        <p class="whitespace-nowrap text-[18px] text-[var(--fg-primary)] font-medium leading-[28px] tracking-[-0.02em] tabular-nums md:text-[20px]">
          {{ archiveSpanLabel }}
        </p>
        <p class="mt-2 text-[12px] text-[var(--fg-tertiary)]">
          {{ t('home.archiveSpan') }}
        </p>
      </div>

      <div class="min-w-0">
        <button
          v-if="isTaskInProgress"
          type="button"
          class="inline-flex cursor-pointer items-center gap-2 text-[26px] text-[var(--accent-soft-fg)] font-medium leading-none tracking-[-0.03em] tabular-nums md:text-[28px] hover:opacity-80"
          @click="router.push('/sync')"
        >
          <span>{{ Math.round(currentTaskProgress) }}%</span>
        </button>
        <div
          v-else
          class="flex items-center gap-2 text-[26px] text-[var(--fg-primary)] font-medium leading-none tracking-[-0.03em] tabular-nums md:text-[28px]"
        >
          <span
            class="h-2 w-2 shrink-0 rounded-full"
            :class="serverOnline === false ? 'bg-[var(--fg-quaternary)]' : 'bg-[var(--status-success)]'"
          />
          <span>{{ uptimeLabel || t('home.online') }}</span>
        </div>
        <p class="mt-2 text-[12px] text-[var(--fg-tertiary)]">
          {{ isTaskInProgress ? t('sync.syncing') : t('home.uptime') }}
        </p>
      </div>
    </div>

    <!-- Band 2: 12-Month Archive Activity Chart (monochrome shadcn bars) -->
    <template v-if="hasActivityData">
      <Separator />

      <div class="space-y-3">
        <div class="flex items-baseline justify-between gap-4">
          <p class="text-[13px] text-[var(--fg-primary)] font-medium">
            {{ t('home.dashboardActivity') }}
          </p>
          <p class="text-[12px] text-[var(--fg-tertiary)] tabular-nums">
            {{ t('home.last12Months') }} · {{ monthlyTotal.toLocaleString() }}
          </p>
        </div>

        <div class="h-24 flex items-end gap-2 pt-1">
          <div
            v-for="(point, idx) in monthlyActivity"
            :key="point.key"
            class="group h-full min-w-0 flex flex-1 flex-col items-center justify-end gap-1.5"
            :title="`${point.key}: ${point.count.toLocaleString()}`"
          >
            <div class="min-h-0 w-full flex flex-1 items-end">
              <div
                class="w-full rounded-t-[4px] transition-all duration-200"
                :class="idx === monthlyActivity.length - 1
                  ? 'bg-[var(--accent-solid)]'
                  : 'bg-[var(--border-default)] group-hover:bg-[var(--fg-tertiary)]'"
                :style="{ height: `${Math.max(6, Math.round((point.count / monthlyPeak) * 100))}%` }"
              />
            </div>
            <span
              class="h-4 text-[10.5px] text-[var(--fg-quaternary)] leading-4 tabular-nums"
              :class="idx % 2 === 0 || idx === monthlyActivity.length - 1 ? '' : 'opacity-0'"
            >
              {{ point.label }}
            </span>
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
            class="h-10 w-full flex cursor-pointer items-center gap-4 rounded-[6px] px-2 text-left transition-colors -mx-2 hover:bg-[var(--surface-subtle)]/60"
            @click="openCoverageItem(item)"
          >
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
            class="w-full flex cursor-pointer items-center justify-between gap-4 rounded-[6px] px-2 py-2 text-left transition-colors -mx-2 hover:bg-[var(--surface-subtle)]/60"
            @click="openChat(chat.id)"
          >
            <div class="min-w-0 flex-1">
              <p class="truncate text-[13.5px] text-[var(--fg-primary)] font-medium">
                {{ chat.name }}
              </p>
              <p v-if="chat.lastMessage" class="mt-0.5 truncate text-[12px] text-[var(--fg-tertiary)]">
                {{ chat.lastMessage }}
              </p>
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
