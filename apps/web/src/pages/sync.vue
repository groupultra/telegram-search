<script setup lang="ts">
import type { SyncOptions } from '@tg-search/core'
import type { DateRange, DateValue } from 'reka-ui'

import NProgress from 'nprogress'

import { useAccountStore, useBridge, useChatStore, useSyncTaskStore } from '@tg-search/client'
import { CoreEventType } from '@tg-search/core'
import { storeToRefs } from 'pinia'
import {
  DateRangePickerCalendar,
  DateRangePickerCell,
  DateRangePickerCellTrigger,
  DateRangePickerContent,
  DateRangePickerGrid,
  DateRangePickerGridBody,
  DateRangePickerGridHead,
  DateRangePickerGridRow,
  DateRangePickerHeadCell,
  DateRangePickerHeader,
  DateRangePickerHeading,
  DateRangePickerNext,
  DateRangePickerPrev,
  DateRangePickerRoot,
  DateRangePickerTrigger,
} from 'reka-ui'
import { VList } from 'virtua/vue'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { toast } from 'vue-sonner'

import LeftNavLine from '../components/layout/LeftNavLine.vue'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/Dialog'
import { Switch } from '../components/ui/Switch'
import { useArchiveStatusStore } from '../stores/archive-status'
import {
  areAllVisibleChatsSelected,
  toggleVisibleChatSelection,
} from '../utils/chat-selection-scope'
import {
  formatRangeLabel,
  sameRange,
  toDateRange,
  toTimestampMs,
} from '../utils/date-range'

const { t } = useI18n()
const route = useRoute()

const bridge = useBridge()
const accountStore = useAccountStore()
const chatsStore = useChatStore()
const syncTaskStore = useSyncTaskStore()
const archiveStatus = useArchiveStatusStore()

const { accountSettings } = storeToRefs(accountStore)
const { chats, folders } = storeToRefs(chatsStore)
const {
  currentTask,
  currentTaskProgress,
  increase,
  chatStatsByChatId,
  takeoutConfirmNeeded,
} = storeToRefs(syncTaskStore)
const {
  effectiveTotalMessages,
  indexedChatCount,
  indexedCountByChatId,
} = storeToRefs(archiveStatus)

const selectedChats = ref<number[]>([])
const searchQuery = ref('')
const selectedFolder = ref<string>('all')

function buildDefaultSyncOptions(): SyncOptions {
  const defaults = accountSettings.value.messageProcessing?.defaults
  return {
    syncMedia: defaults?.syncMedia ?? true,
    maxMediaSize: defaults?.maxMediaSize ?? 0,
    skipEmbedding: defaults?.skipEmbedding,
    skipJieba: defaults?.skipJieba,
  }
}

const syncOptions = ref<SyncOptions>(buildDefaultSyncOptions())
const syncMedia = ref(syncOptions.value.syncMedia ?? true)
const maxMediaSize = ref(syncOptions.value.maxMediaSize ?? 0)
const timeRange = shallowRef<DateRange>(toDateRange(syncOptions.value.startTime, syncOptions.value.endTime))

const formattedRangeLabel = computed(() => formatRangeLabel(timeRange.value))

watch(
  () => [syncOptions.value.startTime, syncOptions.value.endTime] as const,
  ([start, end]) => {
    const nextRange = toDateRange(start, end)
    if (!sameRange(nextRange, timeRange.value))
      timeRange.value = nextRange
  },
)

watch([syncMedia, maxMediaSize, timeRange], () => {
  syncOptions.value = {
    ...syncOptions.value,
    syncMedia: syncMedia.value,
    maxMediaSize: maxMediaSize.value,
    startTime: toTimestampMs(timeRange.value.start),
    endTime: toTimestampMs(timeRange.value.end),
  }
})

watch(
  () => accountSettings.value.messageProcessing?.defaults,
  (nextOptions) => {
    syncMedia.value = nextOptions?.syncMedia ?? true
    maxMediaSize.value = nextOptions?.maxMediaSize ?? 0
  },
)

if (increase.value === undefined || increase.value === null) {
  increase.value = true
}

const runChatIds = ref<number[]>([])
const runCompletedMessages = ref(0)
const runIsIncremental = ref(true)

const isTaskInProgress = computed(() =>
  !!currentTask.value && currentTaskProgress.value >= 0 && currentTaskProgress.value < 100,
)

const isTaskCancelled = computed(() =>
  currentTask.value?.lastError === 'Task aborted',
)

const hasTaskError = computed(() =>
  !!currentTask.value?.lastError && !isTaskCancelled.value,
)

watch(currentTask, (task, previousTask) => {
  if (previousTask && task && previousTask.taskId !== task.taskId && !previousTask.lastError) {
    const completedChatId = Number(previousTask.metadata.chatIds[0])
    const fallbackTotal = chats.value.find(chat => chat.id === completedChatId)?.messageCount ?? 0
    runCompletedMessages.value += previousTask.metadata.totalMessages ?? fallbackTotal
  }
})

const currentSyncingChatName = computed(() => {
  const rawId = currentTask.value?.metadata?.chatIds?.[0]
  if (!rawId)
    return ''
  return chats.value.find(c => String(c.id) === String(rawId))?.name || `Chat ${rawId}`
})

// Left Folio filter & ledger
const filterOptions = computed(() => {
  const options = [{ value: 'all', label: t('home.modeAll') }]
  for (const folder of folders.value) {
    options.push({
      value: `folder:${folder.id}`,
      label: folder.emoticon ? `${folder.emoticon} ${folder.title}` : folder.title,
    })
  }
  return options
})

const filteredChats = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const activeFolderId = selectedFolder.value.startsWith('folder:')
    ? Number(selectedFolder.value.slice('folder:'.length))
    : null

  return chats.value.filter((chat) => {
    if (activeFolderId != null && !chat.folderIds?.includes(activeFolderId))
      return false
    if (!q)
      return true
    return chat.name.toLowerCase().includes(q)
  })
})

const visibleChatIds = computed(() => filteredChats.value.map(c => c.id))
const selectedSet = computed(() => new Set(selectedChats.value))

const isAllSelected = computed(() =>
  areAllVisibleChatsSelected(selectedChats.value, visibleChatIds.value),
)

const SELECT_ALL_WARNING_THRESHOLD = 50
const isSelectAllDialogOpen = ref(false)
const selectAllCount = ref(0)

function handleSelectAll() {
  const allSelected = isAllSelected.value
  const next = toggleVisibleChatSelection(selectedChats.value, visibleChatIds.value)
  selectedChats.value = next

  if (!allSelected && next.length >= SELECT_ALL_WARNING_THRESHOLD) {
    selectAllCount.value = next.length
    isSelectAllDialogOpen.value = true
  }
}

function toggleChatSelection(chatId: number) {
  if (selectedSet.value.has(chatId)) {
    selectedChats.value = selectedChats.value.filter(id => id !== chatId)
  }
  else {
    selectedChats.value = [...selectedChats.value, chatId]
  }
}

function getRowPercent(chatId: number, fallbackTotal?: number): number | null {
  const key = String(chatId)
  const live = chatStatsByChatId.value[key]
  if (live && live.totalMessages > 0) {
    return Math.min(100, Math.round((live.syncedMessages / live.totalMessages) * 100))
  }

  const indexed = indexedCountByChatId.value[key] ?? 0
  const total = fallbackTotal ?? 0
  if (indexed > 0 && total > 0) {
    return Math.min(100, Math.round((indexed / total) * 100))
  }

  return null
}

// Right Folio run-column summary
const syncScopeChatIds = computed(() =>
  isTaskInProgress.value && runChatIds.value.length > 0
    ? runChatIds.value
    : selectedChats.value,
)

const selectedTotalMessages = computed(() => {
  const chatMap = new Map(chats.value.map(c => [c.id, c]))
  return syncScopeChatIds.value.reduce((sum, chatId) => {
    const fromStats = chatStatsByChatId.value[String(chatId)]?.totalMessages ?? 0
    return sum + (fromStats > 0 ? fromStats : (chatMap.get(chatId)?.messageCount ?? 0))
  }, 0)
})

const selectedSyncedMessages = computed(() =>
  syncScopeChatIds.value.reduce((sum, chatId) => {
    const key = String(chatId)
    const live = chatStatsByChatId.value[key]?.syncedMessages
    return sum + (live != null ? live : (indexedCountByChatId.value[key] ?? 0))
  }, 0),
)

const selectedRemainingMessages = computed(() =>
  Math.max(0, selectedTotalMessages.value - selectedSyncedMessages.value),
)

const currentTaskScopeTotalMessages = computed(() => {
  const task = currentTask.value
  if (!task)
    return 0
  if (typeof task.metadata.totalMessages === 'number' && task.metadata.totalMessages > 0)
    return task.metadata.totalMessages
  const chatId = Number(task.metadata.chatIds[0])
  return chatStatsByChatId.value[String(chatId)]?.totalMessages
    ?? chats.value.find(c => c.id === chatId)?.messageCount
    ?? 0
})

const liveProcessedMessages = computed(() => {
  const total = selectedTotalMessages.value
  if (total <= 0)
    return 0
  const currentProcessed = Math.round((Math.max(0, Math.min(100, currentTaskProgress.value)) / 100) * currentTaskScopeTotalMessages.value)
  return Math.min(total, runCompletedMessages.value + currentProcessed)
})

const activeProgressPercent = computed(() => {
  const total = selectedTotalMessages.value
  if (total <= 0)
    return Math.max(0, Math.min(100, Math.round(currentTaskProgress.value || 0)))
  const synced = runIsIncremental.value
    ? Math.max(selectedSyncedMessages.value, liveProcessedMessages.value)
    : liveProcessedMessages.value
  return Math.max(0, Math.min(100, Math.round((Math.min(total, synced) / total) * 100)))
})

function runTakeout(chatIds: number[], incremental: boolean) {
  if (chatIds.length === 0 || isTaskInProgress.value)
    return
  increase.value = incremental
  runIsIncremental.value = incremental
  runChatIds.value = [...chatIds]
  runCompletedMessages.value = 0
  bridge.sendEvent(CoreEventType.TakeoutRun, {
    chatIds: chatIds.map(id => id.toString()),
    increase: incremental,
    syncOptions: syncOptions.value,
  })
  NProgress.start()
}

function handleSync() {
  runTakeout(selectedChats.value, true)
}

function handleResync() {
  runTakeout(selectedChats.value, false)
}

function handleAbort() {
  if (currentTask.value) {
    bridge.sendEvent(CoreEventType.TakeoutTaskAbort, {
      taskId: currentTask.value.taskId,
    })
    NProgress.done()
  }
  else {
    toast.error(t('sync.noInProgressTask'))
  }
}

function handleTakeoutConfirm(authorized: boolean) {
  takeoutConfirmNeeded.value = false
  bridge.sendEvent(CoreEventType.TakeoutConfirmResponse, { authorized })
}

watch(currentTaskProgress, (progress) => {
  if (progress === 100) {
    toast.success(t('sync.syncCompleted'))
    NProgress.done()
    increase.value = true
    void archiveStatus.fetchStats(true)
  }
  else if (progress < 0 && currentTask.value?.lastError) {
    NProgress.done()
    if (isTaskCancelled.value)
      currentTask.value = undefined
  }
  else if (progress >= 0 && progress < 100) {
    NProgress.set(progress / 100)
  }
})

watch(
  selectedChats,
  (chatIds) => {
    for (const chatId of chatIds) {
      const key = String(chatId)
      if (chatStatsByChatId.value[key]?.totalMessages != null)
        continue
      bridge.sendEvent(CoreEventType.TakeoutStatsFetch, { chatId: key })
    }
  },
  { immediate: true },
)

onMounted(() => {
  void archiveStatus.fetchStats(false)
  const preselected = Number(route.query.chatId)
  if (Number.isFinite(preselected) && preselected > 0) {
    selectedChats.value = [preselected]
  }
})
</script>

<template>
  <!-- FOLIO GEOMETRY (720 | 720): Left = 3-element Archive Ledger, Right = Direct Run Column -->
  <div class="grid grid-cols-1 h-full overflow-hidden bg-[var(--surface-panel)] md:grid-cols-2">
    <!-- LEFT FOLIO: Archive Ledger (720px, single 1px right seam) -->
    <div class="min-h-0 flex flex-col overflow-hidden md:border-r md:border-[var(--border-subtle)]">
      <div class="ml-auto h-full max-w-[720px] min-h-0 w-full flex flex-col overflow-hidden">
        <LeftNavLine />

        <!-- Filter input + Folder words + Select all -->
        <div class="relative shrink-0 px-5 pt-4 md:pl-[96px] md:pr-[64px]">
          <span class="i-lucide-search pointer-events-none absolute top-[23px] h-3.5 w-3.5 text-[var(--fg-tertiary)] hidden md:left-[60px] md:inline-block" />
          <div class="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-2 transition-colors focus-within:border-[var(--fg-primary)]">
            <input
              v-model="searchQuery"
              type="text"
              :placeholder="t('chatSelector.searchPlaceholder')"
              class="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)]"
            >
            <button
              v-if="searchQuery"
              type="button"
              class="cursor-pointer text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]"
              @click="searchQuery = ''"
            >
              <span class="i-lucide-x h-3.5 w-3.5" />
            </button>
          </div>

          <div class="flex items-center justify-between gap-4 pb-3 pt-3">
            <div class="no-scrollbar flex items-center gap-4 overflow-x-auto">
              <button
                v-for="option in filterOptions"
                :key="option.value"
                type="button"
                class="shrink-0 cursor-pointer text-[13px] transition-colors"
                :class="selectedFolder === option.value
                  ? 'text-[var(--fg-primary)] font-medium'
                  : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
                @click="selectedFolder = option.value"
              >
                {{ option.label }}
              </button>
            </div>

            <button
              type="button"
              :disabled="isTaskInProgress || visibleChatIds.length === 0"
              class="shrink-0 cursor-pointer text-[13px] text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)] disabled:opacity-40"
              @click="handleSelectAll"
            >
              {{ isAllSelected ? t('sync.deselectAll') : t('sync.selectAll') }}
            </button>
          </div>
        </div>

        <!-- 48px Archive Ledger rows: strictly 3 elements (Name | 200px 2px bar if incomplete | %) -->
        <div class="min-h-0 flex-1 overflow-hidden">
          <p
            v-if="filteredChats.length === 0"
            class="px-5 py-10 text-[13px] text-[var(--fg-tertiary)] md:pl-[96px]"
          >
            {{ t('chatSelector.noChatsFound') }}
          </p>

          <VList v-else :data="filteredChats" class="no-scrollbar h-full">
            <template #default="{ item: chat }">
              <div
                :key="`${chat.id}-${selectedSet.has(chat.id) ? '1' : '0'}`"
                class="relative h-12 flex cursor-pointer select-none items-center border-b border-[var(--border-subtle)] transition-colors"
                :class="selectedSet.has(chat.id)
                  ? 'bg-[var(--surface-subtle)]'
                  : 'hover:bg-[var(--surface-subtle)]/60'"
                role="button"
                tabindex="0"
                @click="toggleChatSelection(chat.id)"
                @keydown.enter.prevent="toggleChatSelection(chat.id)"
                @keydown.space.prevent="toggleChatSelection(chat.id)"
              >
                <!-- Hanging checkmark at x=60 when selected -->
                <span
                  v-if="selectedSet.has(chat.id)"
                  class="i-lucide-check pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 text-[var(--fg-primary)] md:left-[60px] -translate-y-1/2"
                />

                <!-- Row content: Name (x=96) | 200px bar (x=400..600) | % (right x=656) -->
                <div class="min-w-0 w-full flex items-center gap-6 px-5 md:pl-[96px] md:pr-[64px]">
                  <span
                    class="min-w-0 flex-1 truncate text-[15px]"
                    :class="selectedSet.has(chat.id) ? 'text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-primary)]'"
                  >
                    {{ chat.name }}
                  </span>

                  <!-- 200px × 2px bar ONLY for incomplete chats -->
                  <div class="w-[200px] shrink-0 items-center hidden sm:flex">
                    <div
                      v-if="getRowPercent(chat.id, chat.messageCount) !== null && getRowPercent(chat.id, chat.messageCount)! < 100"
                      class="h-[2px] w-full overflow-hidden bg-[var(--border-subtle)]"
                    >
                      <div
                        class="h-full bg-[var(--fg-primary)]"
                        :style="{ width: `${getRowPercent(chat.id, chat.messageCount)}%` }"
                      />
                    </div>
                  </div>

                  <!-- Percentage / complete / never synced -->
                  <span
                    class="w-12 shrink-0 text-right text-[13px] tabular-nums"
                    :class="getRowPercent(chat.id, chat.messageCount) === null
                      ? 'text-[var(--fg-quaternary)]'
                      : getRowPercent(chat.id, chat.messageCount) === 100
                        ? 'text-[var(--fg-tertiary)]'
                        : 'text-[var(--fg-primary)] font-medium'"
                  >
                    <template v-if="getRowPercent(chat.id, chat.messageCount) !== null">
                      {{ getRowPercent(chat.id, chat.messageCount) }}%
                    </template>
                    <template v-else>
                      —
                    </template>
                  </span>
                </div>
              </div>
            </template>
          </VList>
        </div>
      </div>
    </div>

    <!-- RIGHT FOLIO: Run Column (y=0 full height, text from x=760, 640px measure) -->
    <div class="min-h-0 flex flex-col overflow-y-auto border-t border-[var(--border-subtle)] md:border-t-0">
      <div class="mr-auto max-w-[720px] w-full px-5 py-8 md:px-[40px] md:pt-[88px]">
        <!-- STATE A: Active Sync Running -->
        <div v-if="isTaskInProgress" class="space-y-8">
          <div>
            <p class="text-[56px] text-[var(--fg-primary)] font-normal leading-none tracking-[-0.03em] tabular-nums">
              {{ activeProgressPercent }}%
            </p>
            <div class="mt-6 h-[2px] w-full overflow-hidden bg-[var(--border-subtle)]">
              <div
                class="h-full bg-[var(--accent-solid)] transition-[width] duration-200 ease-linear"
                :style="{ width: `${activeProgressPercent}%` }"
              />
            </div>
            <p class="mt-4 text-[15px] text-[var(--fg-primary)]">
              {{ currentSyncingChatName || t('sync.syncing') }}
            </p>
            <p class="mt-1 text-[13px] text-[var(--fg-tertiary)] tabular-nums">
              {{ liveProcessedMessages.toLocaleString() }} / {{ selectedTotalMessages.toLocaleString() }}
            </p>
          </div>

          <button
            type="button"
            class="cursor-pointer text-[13px] text-[var(--status-danger-fg)] transition-opacity hover:opacity-75"
            @click="handleAbort"
          >
            {{ t('sync.cancel') }}
          </button>
        </div>

        <!-- STATE B / C: Idle (0 selected) or Selected (N selected) -->
        <div v-else class="space-y-10">
          <!-- Headline Summary -->
          <div>
            <template v-if="selectedChats.length > 0">
              <div class="flex items-baseline justify-between gap-4">
                <p class="text-[22px] text-[var(--fg-primary)] font-normal tracking-[-0.015em] tabular-nums">
                  {{ t('sync.selectedChats', { count: selectedChats.length }) }}
                </p>
                <button
                  type="button"
                  class="cursor-pointer text-[13px] text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)]"
                  @click="selectedChats = []"
                >
                  {{ t('home.clearSelection') }}
                </button>
              </div>
              <p class="mt-1.5 text-[13px] text-[var(--fg-tertiary)] tabular-nums">
                {{ selectedRemainingMessages.toLocaleString() }} {{ t('sync.remainingRatio').toLowerCase() }}
                · {{ selectedSyncedMessages.toLocaleString() }} / {{ selectedTotalMessages.toLocaleString() }}
              </p>
            </template>

            <template v-else>
              <p class="text-[40px] text-[var(--fg-primary)] font-normal leading-none tracking-[-0.03em] tabular-nums">
                {{ effectiveTotalMessages.toLocaleString() }}
              </p>
              <p class="mt-2.5 text-[13px] text-[var(--fg-tertiary)] tabular-nums">
                {{ indexedChatCount > 0 ? `${indexedChatCount} / ${chats.length}` : chats.length }} {{ t('home.indexedChats').toLowerCase() }}
              </p>
            </template>
          </div>

          <!-- 3 Direct Inline Options (no hidden Sync Options modal) -->
          <div class="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            <div class="h-16 flex items-center justify-between gap-4">
              <span class="text-[15px] text-[var(--fg-primary)]">
                {{ t('sync.syncMedia') }}
              </span>
              <Switch
                :checked="syncMedia"
                @update:checked="(v: boolean) => syncMedia = v"
              />
            </div>

            <div class="h-16 flex items-center justify-between gap-4">
              <span class="text-[15px] text-[var(--fg-primary)]">
                {{ t('sync.maxMediaSize') }}
              </span>
              <div class="flex items-center gap-2">
                <input
                  v-model.number="maxMediaSize"
                  type="number"
                  min="0"
                  class="w-20 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[15px] text-[var(--fg-primary)] tabular-nums outline-none focus:border-[var(--fg-primary)]"
                >
                <span class="text-[13px] text-[var(--fg-tertiary)]">MB</span>
              </div>
            </div>

            <div class="h-16 flex items-center justify-between gap-4">
              <span class="text-[15px] text-[var(--fg-primary)]">
                {{ t('sync.timeRange') }}
              </span>

              <DateRangePickerRoot v-model="timeRange">
                <DateRangePickerTrigger as-child>
                  <button
                    type="button"
                    class="cursor-pointer text-[13px] transition-colors"
                    :class="timeRange?.start ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
                  >
                    {{ timeRange?.start ? formattedRangeLabel : t('sync.selectDateRange') }}
                  </button>
                </DateRangePickerTrigger>
                <DateRangePickerContent class="z-50 w-auto border border-[var(--border-default)] rounded-[8px] bg-[var(--surface-elevated)] p-0" align="end">
                  <DateRangePickerCalendar v-slot="{ weekDays, grid }" class="p-3">
                    <DateRangePickerHeader class="flex items-center justify-between">
                      <DateRangePickerPrev>
                        <div class="h-7 w-7 flex cursor-pointer items-center justify-center hover:bg-[var(--surface-subtle)]">
                          <span class="i-lucide-chevron-left h-4 w-4" />
                        </div>
                      </DateRangePickerPrev>
                      <DateRangePickerHeading class="text-[13px] font-medium" />
                      <DateRangePickerNext>
                        <div class="h-7 w-7 flex cursor-pointer items-center justify-center hover:bg-[var(--surface-subtle)]">
                          <span class="i-lucide-chevron-right h-4 w-4" />
                        </div>
                      </DateRangePickerNext>
                    </DateRangePickerHeader>
                    <DateRangePickerGrid class="mt-3 w-full border-collapse select-none space-y-1">
                      <DateRangePickerGridHead>
                        <DateRangePickerGridRow class="mb-1 w-full flex justify-between">
                          <DateRangePickerHeadCell
                            v-for="day in weekDays"
                            :key="day"
                            class="w-8 text-[12px] text-[var(--fg-tertiary)]"
                          >
                            {{ day }}
                          </DateRangePickerHeadCell>
                        </DateRangePickerGridRow>
                      </DateRangePickerGridHead>
                      <DateRangePickerGridBody>
                        <DateRangePickerGridRow
                          v-for="(weekDates, index) in (grid as unknown as DateValue[][])"
                          :key="index"
                          class="mt-1 w-full flex"
                        >
                          <DateRangePickerCell
                            v-for="weekDate in weekDates"
                            :key="weekDate.toString()"
                            :date="weekDate"
                          >
                            <DateRangePickerCellTrigger
                              :day="weekDate"
                              :month="weekDate"
                              class="relative h-8 w-8 flex cursor-pointer items-center justify-center text-[12px] transition-colors data-[selected]:bg-[var(--accent-solid)] data-[today]:bg-[var(--surface-subtle)] hover:bg-[var(--surface-subtle)] data-[selected]:text-[var(--accent-fg)]"
                            />
                          </DateRangePickerCell>
                        </DateRangePickerGridRow>
                      </DateRangePickerGridBody>
                    </DateRangePickerGrid>
                  </DateRangePickerCalendar>
                </DateRangePickerContent>
              </DateRangePickerRoot>
            </div>
          </div>

          <!-- Single Solid Primary Button + Quiet Text Re-sync Link -->
          <div class="flex flex-wrap items-center gap-6">
            <button
              type="button"
              :disabled="selectedChats.length === 0"
              class="h-10 cursor-pointer rounded-[8px] bg-[var(--accent-solid)] px-5 text-[14px] text-[var(--accent-fg)] font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-30 hover:opacity-90"
              @click="handleSync"
            >
              {{ selectedChats.length > 0
                ? `${t('sync.incrementalSync')} (${selectedChats.length})`
                : t('sync.incrementalSync') }}
            </button>

            <button
              type="button"
              :disabled="selectedChats.length === 0"
              class="cursor-pointer text-[13px] text-[var(--fg-tertiary)] transition-colors disabled:cursor-not-allowed hover:text-[var(--fg-primary)] disabled:opacity-35"
              @click="handleResync"
            >
              {{ t('sync.resync') }}
            </button>
          </div>

          <!-- Contextual Takeout Authorization / Error Notice (only rendered when actually needed!) -->
          <div
            v-if="takeoutConfirmNeeded || hasTaskError"
            class="border-t border-[var(--border-subtle)] pt-6 space-y-3"
          >
            <p class="text-[13px] text-[var(--fg-secondary)] leading-[20px]">
              {{ takeoutConfirmNeeded ? t('sync.takeoutConfirmDescription') : (currentTask?.lastError || t('sync.startSyncPrompt')) }}
            </p>
            <div v-if="takeoutConfirmNeeded" class="flex items-center gap-4">
              <button
                type="button"
                class="h-9 cursor-pointer rounded-[8px] bg-[var(--accent-solid)] px-4 text-[13px] text-[var(--accent-fg)] font-medium"
                @click="handleTakeoutConfirm(true)"
              >
                {{ t('sync.takeoutConfirmAuthorize') }}
              </button>
              <button
                type="button"
                class="cursor-pointer text-[13px] text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]"
                @click="handleTakeoutConfirm(false)"
              >
                {{ t('common.cancel') }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Select All Warning Dialog (only shown for large >=50 batches) -->
    <Dialog v-model:open="isSelectAllDialogOpen">
      <DialogContent class="sm:max-w-[400px]" :show-close-button="false">
        <DialogHeader>
          <DialogTitle class="text-[15px] font-medium">
            {{ t('sync.selectAll') }}
          </DialogTitle>
          <DialogDescription class="mt-1 text-[13px] text-[var(--fg-secondary)] leading-[20px]">
            {{ t('sync.selectAllWarning', { count: selectAllCount }) }}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <button
            type="button"
            class="h-9 cursor-pointer rounded-[8px] bg-[var(--accent-solid)] px-4 text-[13px] text-[var(--accent-fg)] font-medium"
            @click="isSelectAllDialogOpen = false"
          >
            {{ t('sync.dismiss') }}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
