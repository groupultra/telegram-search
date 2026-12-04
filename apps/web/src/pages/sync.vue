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
import { toast } from 'vue-sonner'

import EntityAvatar from '../components/avatar/EntityAvatar.vue'
import MinimalNav from '../components/layout/MinimalNav.vue'

import { Button } from '../components/ui/Button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/Dialog'
import { Empty } from '../components/ui/Empty'
import { FormField } from '../components/ui/FormField'
import { Input } from '../components/ui/Input'
import { Progress } from '../components/ui/Progress'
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
const minMessageId = ref(syncOptions.value.minMessageId ?? undefined)
const maxMessageId = ref(syncOptions.value.maxMessageId ?? undefined)
const timeRange = shallowRef<DateRange>(toDateRange(syncOptions.value.startTime, syncOptions.value.endTime))

const formattedRangeLabel = computed(() => formatRangeLabel(timeRange.value))

function applySyncOptionsToLocalState(options: SyncOptions) {
  syncMedia.value = options.syncMedia ?? true
  maxMediaSize.value = options.maxMediaSize ?? 0
  minMessageId.value = options.minMessageId ?? undefined
  maxMessageId.value = options.maxMessageId ?? undefined
  timeRange.value = toDateRange(options.startTime, options.endTime)
}

const runChatIds = ref<number[]>([])
const runCompletedMessages = ref(0)
const runIsIncremental = ref(true)
const isSyncOptionsDialogOpen = ref(false)

watch(
  () => [syncOptions.value.startTime, syncOptions.value.endTime] as const,
  ([start, end]) => {
    const nextRange = toDateRange(start, end)
    if (!sameRange(nextRange, timeRange.value)) {
      timeRange.value = nextRange
    }
  },
)

watch([syncMedia, maxMediaSize, timeRange, minMessageId, maxMessageId], () => {
  syncOptions.value = {
    ...syncOptions.value,
    syncMedia: syncMedia.value,
    maxMediaSize: maxMediaSize.value,
    startTime: toTimestampMs(timeRange.value.start),
    endTime: toTimestampMs(timeRange.value.end),
    minMessageId: minMessageId.value,
    maxMessageId: maxMessageId.value,
  }
})

watch(isSyncOptionsDialogOpen, (open) => {
  if (open) {
    applySyncOptionsToLocalState(syncOptions.value)
  }
})

watch(
  () => accountSettings.value.messageProcessing?.defaults,
  (nextOptions) => {
    if (isSyncOptionsDialogOpen.value)
      return
    syncOptions.value = {
      ...syncOptions.value,
      syncMedia: nextOptions?.syncMedia ?? true,
      maxMediaSize: nextOptions?.maxMediaSize ?? 0,
      skipEmbedding: nextOptions?.skipEmbedding,
      skipJieba: nextOptions?.skipJieba,
    }
    applySyncOptionsToLocalState(syncOptions.value)
  },
)

if (increase.value === undefined || increase.value === null) {
  increase.value = true
}

const isTaskInProgress = computed(() =>
  !!currentTask.value && currentTaskProgress.value >= 0 && currentTaskProgress.value < 100,
)

const isTaskCancelled = computed(() =>
  currentTask.value?.lastError === 'Task aborted',
)

const shouldShowTaskStatus = computed(() =>
  !!currentTask.value && (isTaskInProgress.value || (!!currentTask.value.lastError && !isTaskCancelled.value)),
)

watch(currentTask, (task, previousTask) => {
  if (previousTask && task && previousTask.taskId !== task.taskId && !previousTask.lastError) {
    const completedChatId = Number(previousTask.metadata.chatIds[0])
    const fallbackTotal = chats.value.find(chat => chat.id === completedChatId)?.messageCount ?? 0
    runCompletedMessages.value += previousTask.metadata.totalMessages ?? fallbackTotal
  }
})

// Folder tabs & filtered chats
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
    if (activeFolderId != null && !chat.folderIds?.includes(activeFolderId)) {
      return false
    }

    if (!q)
      return true
    return chat.name.toLowerCase().includes(q) || String(chat.id).includes(q)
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
const isSelectAllWarning = ref(false)

function handleSelectAll() {
  const allSelected = isAllSelected.value
  const next = toggleVisibleChatSelection(selectedChats.value, visibleChatIds.value)
  selectedChats.value = next

  if (!allSelected && next.length >= SELECT_ALL_WARNING_THRESHOLD) {
    selectAllCount.value = next.length
    isSelectAllWarning.value = true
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

function chatTypeLabel(type?: string) {
  if (!type)
    return ''
  const map: Record<string, string> = {
    user: 'Private',
    group: 'Group',
    supergroup: 'Supergroup',
    channel: 'Channel',
    bot: 'Bot',
  }
  return map[type] ?? type
}

interface RowCoverage {
  synced: number
  total: number
  percent: number | null
}

function getRowCoverage(chatId: number, fallbackTotal?: number): RowCoverage {
  const key = String(chatId)
  const live = chatStatsByChatId.value[key]
  if (live && live.totalMessages > 0) {
    const synced = Math.min(live.syncedMessages, live.totalMessages)
    return {
      synced,
      total: live.totalMessages,
      percent: Math.round((synced / live.totalMessages) * 100),
    }
  }

  const indexed = indexedCountByChatId.value[key] ?? 0
  const total = fallbackTotal ?? 0
  if (indexed > 0 && total > 0) {
    const clamped = Math.min(indexed, total)
    return {
      synced: clamped,
      total,
      percent: Math.round((clamped / total) * 100),
    }
  }

  return {
    synced: indexed,
    total,
    percent: null,
  }
}

// Inline progress ledger calculations
const syncScopeChatIds = computed(() =>
  shouldShowTaskStatus.value && runChatIds.value.length > 0
    ? runChatIds.value
    : selectedChats.value,
)

const selectedTotalMessages = computed(() => {
  if (syncScopeChatIds.value.length === 0)
    return 0
  const chatMap = new Map(chats.value.map(c => [c.id, c]))
  return syncScopeChatIds.value.reduce((sum, chatId) => {
    const fromStats = chatStatsByChatId.value[String(chatId)]?.totalMessages ?? 0
    if (fromStats > 0)
      return sum + fromStats
    return sum + (chatMap.get(chatId)?.messageCount ?? 0)
  }, 0)
})

const selectedSyncedMessages = computed(() =>
  syncScopeChatIds.value.reduce((sum, chatId) => {
    const key = String(chatId)
    const live = chatStatsByChatId.value[key]?.syncedMessages
    if (live != null)
      return sum + live
    return sum + (indexedCountByChatId.value[key] ?? 0)
  }, 0),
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

const aggregateProcessedMessages = computed(() => {
  const total = selectedTotalMessages.value
  if (total <= 0)
    return 0
  const currentProcessed = Math.round((Math.max(0, Math.min(100, currentTaskProgress.value)) / 100) * currentTaskScopeTotalMessages.value)
  return Math.min(total, runCompletedMessages.value + currentProcessed)
})

const liveSyncedCount = computed(() => {
  if (!shouldShowTaskStatus.value)
    return selectedSyncedMessages.value
  if (!runIsIncremental.value)
    return aggregateProcessedMessages.value
  return Math.max(selectedSyncedMessages.value, aggregateProcessedMessages.value)
})

const summaryTotalCount = computed(() => Math.max(0, selectedTotalMessages.value))
const summarySyncedCount = computed(() => Math.max(0, Math.min(summaryTotalCount.value, liveSyncedCount.value)))
const summaryUnsyncedCount = computed(() => Math.max(0, summaryTotalCount.value - summarySyncedCount.value))

const summaryProgress = computed(() => {
  const total = summaryTotalCount.value
  if (total <= 0) {
    return shouldShowTaskStatus.value
      ? Math.max(0, Math.min(100, Math.round(currentTaskProgress.value || 0)))
      : 0
  }
  return Math.max(0, Math.min(100, Math.round((summarySyncedCount.value / total) * 100)))
})

const summaryHasError = computed(() =>
  shouldShowTaskStatus.value && !!currentTask.value?.lastError,
)

const showInlineLedger = computed(() =>
  shouldShowTaskStatus.value || selectedChats.value.length > 0,
)

const ledgerTone = computed<'accent' | 'success' | 'danger'>(() => {
  if (summaryHasError.value)
    return 'danger'
  if (summaryProgress.value >= 100 && summaryTotalCount.value > 0)
    return 'success'
  return 'accent'
})

// Actions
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

function handleQuickSyncRow(chatId: number) {
  selectedChats.value = [chatId]
  runTakeout([chatId], true)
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

function handleTakeoutDialogOpen(open: boolean) {
  if (!open && takeoutConfirmNeeded.value) {
    handleTakeoutConfirm(false)
    return
  }
  takeoutConfirmNeeded.value = open
}

function startSyncFromDialog() {
  isSyncOptionsDialogOpen.value = false
  handleSync()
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
    if (isTaskCancelled.value) {
      currentTask.value = undefined
    }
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
})
</script>

<template>
  <div class="h-full flex flex-col overflow-hidden bg-[var(--surface-panel)]">
    <!-- Whisper-quiet top navigation (zero header wall) -->
    <MinimalNav />

    <!-- Single-column Centered Editorial Archive Ledger -->
    <div class="min-h-0 flex flex-1 flex-col overflow-hidden">
      <div class="mx-auto max-w-4xl min-h-0 w-full flex flex-1 flex-col px-5 md:px-8">
        <!-- Editorial Masthead -->
        <div class="flex flex-wrap items-end justify-between gap-4 pb-5 pt-3">
          <div class="min-w-0">
            <h1 class="text-[26px] text-[var(--fg-primary)] font-medium leading-tight tracking-[-0.025em]">
              {{ t('sync.sync') }}
            </h1>
            <p class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[var(--fg-tertiary)] tabular-nums">
              <span>{{ effectiveTotalMessages.toLocaleString() }} {{ t('home.indexedMessages').toLowerCase() }}</span>
              <span class="text-[var(--fg-quaternary)]">·</span>
              <span>{{ indexedChatCount > 0 ? `${indexedChatCount} / ${chats.length}` : chats.length }} {{ t('home.indexedChats').toLowerCase() }}</span>
              <span class="text-[var(--fg-quaternary)]">·</span>
              <button
                type="button"
                class="cursor-pointer transition-colors hover:text-[var(--fg-primary)]"
                @click="isSyncOptionsDialogOpen = true"
              >
                {{ syncMedia ? `${t('nav.mediaSyncOn')}${maxMediaSize > 0 ? ` ≤ ${maxMediaSize} MB` : ''}` : t('nav.mediaSyncOff') }}
              </button>
            </p>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              icon="i-lucide-sliders-horizontal"
              @click="isSyncOptionsDialogOpen = true"
            >
              {{ t('sync.syncOptions') }}
            </Button>

            <Button
              v-if="selectedChats.length > 0 && !isTaskInProgress"
              variant="ghost"
              size="sm"
              icon="i-lucide-rotate-ccw"
              @click="handleResync"
            >
              {{ t('sync.resync') }}
            </Button>

            <Button
              v-if="isTaskInProgress"
              variant="danger"
              size="sm"
              icon="i-lucide-square"
              @click="handleAbort"
            >
              {{ t('sync.abort') }}
            </Button>

            <Button
              v-else
              variant="primary"
              size="sm"
              icon="i-lucide-refresh-cw"
              :disabled="selectedChats.length === 0"
              @click="handleSync"
            >
              {{ selectedChats.length > 0 ? `${t('sync.incrementalSync')} (${selectedChats.length})` : t('sync.incrementalSync') }}
            </Button>
          </div>
        </div>

        <!-- Contextual Inline Progress Ledger (only visible when syncing or chats selected) -->
        <div
          v-if="showInlineLedger"
          class="mb-4 shrink-0 border-y border-[var(--border-subtle)] py-3.5 space-y-2.5"
        >
          <div class="flex items-baseline justify-between gap-3">
            <div class="min-w-0 flex items-center gap-2 text-[13px]">
              <span
                v-if="isTaskInProgress"
                class="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--status-success)]"
              />
              <span class="truncate text-[var(--fg-primary)] font-medium">
                {{ t('sync.selectedChats', { count: syncScopeChatIds.length }) }}
              </span>
              <span class="text-xs text-[var(--fg-tertiary)] tabular-nums hidden sm:inline">
                {{ summarySyncedCount.toLocaleString() }} / {{ summaryTotalCount.toLocaleString() }}
                <template v-if="summaryUnsyncedCount > 0">
                  · {{ summaryUnsyncedCount.toLocaleString() }} {{ t('sync.remainingRatio').toLowerCase() }}
                </template>
              </span>
            </div>

            <div class="flex shrink-0 items-center gap-3">
              <span class="text-sm text-[var(--fg-primary)] font-medium tabular-nums">
                {{ summaryProgress }}%
              </span>
              <button
                v-if="!isTaskInProgress"
                type="button"
                class="cursor-pointer text-xs text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)]"
                @click="selectedChats = []"
              >
                {{ t('home.clearSelection') }}
              </button>
            </div>
          </div>

          <Progress :model-value="summaryProgress" :tone="ledgerTone" size="sm" />
        </div>

        <!-- Minimal Filter + Folder Bar -->
        <div class="shrink-0 border-b border-[var(--border-subtle)] pb-3 space-y-2.5">
          <div class="flex items-center gap-3">
            <div class="relative min-w-0 flex-1">
              <span class="i-lucide-search pointer-events-none absolute left-0 top-1/2 h-3.5 w-3.5 text-[var(--fg-tertiary)] -translate-y-1/2" />
              <input
                v-model="searchQuery"
                type="text"
                :placeholder="t('chatSelector.searchPlaceholder')"
                class="h-8 w-full bg-transparent pl-6 pr-6 text-[13.5px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)]"
              >
              <button
                v-if="searchQuery"
                type="button"
                class="absolute right-0 top-1/2 h-5 w-5 inline-flex cursor-pointer items-center justify-center rounded-full text-[var(--fg-tertiary)] -translate-y-1/2 hover:text-[var(--fg-primary)]"
                @click="searchQuery = ''"
              >
                <span class="i-lucide-x h-3 w-3" />
              </button>
            </div>

            <button
              type="button"
              :disabled="isTaskInProgress || visibleChatIds.length === 0"
              class="shrink-0 cursor-pointer text-xs text-[var(--fg-tertiary)] transition-colors disabled:cursor-not-allowed hover:text-[var(--fg-primary)] disabled:opacity-40"
              @click="handleSelectAll"
            >
              {{ isAllSelected ? t('sync.deselectAll') : t('sync.selectAll') }}
            </button>
          </div>

          <div v-if="filterOptions.length > 1" class="no-scrollbar flex items-center gap-4 overflow-x-auto">
            <button
              v-for="option in filterOptions"
              :key="option.value"
              type="button"
              class="shrink-0 cursor-pointer text-xs transition-colors"
              :class="selectedFolder === option.value
                ? 'text-[var(--fg-primary)] font-medium'
                : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
              @click="selectedFolder = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <!-- Virtualized Archive Ledger Rows -->
        <div class="min-h-0 flex-1 overflow-hidden">
          <Empty
            v-if="filteredChats.length === 0"
            icon="i-lucide-search-x"
            :title="t('chatSelector.noChatsFound')"
            compact
            class="h-full"
          />

          <VList
            v-else
            :data="filteredChats"
            class="no-scrollbar h-full py-1"
          >
            <template #default="{ item: chat }">
              <div
                :key="`${chat.id}-${selectedSet.has(chat.id) ? '1' : '0'}`"
                class="group flex cursor-pointer select-none items-center gap-3.5 border-b border-[var(--border-subtle)]/60 py-3 transition-colors"
                :class="selectedSet.has(chat.id) ? 'bg-[var(--surface-subtle)]/65 -mx-3 px-3 rounded-[8px]' : 'hover:bg-[var(--surface-hover)]/60 -mx-3 px-3 rounded-[8px]'"
                role="button"
                tabindex="0"
                @click="toggleChatSelection(chat.id)"
                @keydown.enter.prevent="toggleChatSelection(chat.id)"
                @keydown.space.prevent="toggleChatSelection(chat.id)"
              >
                <!-- Minimal Checkbox -->
                <span
                  class="h-4 w-4 inline-flex shrink-0 items-center justify-center border rounded-[4px] transition-colors"
                  :class="selectedSet.has(chat.id)
                    ? 'border-[var(--accent-solid)] bg-[var(--accent-solid)] text-[var(--accent-fg)]'
                    : 'border-[var(--border-strong)] bg-transparent text-transparent group-hover:border-[var(--fg-tertiary)]'"
                >
                  <span class="i-lucide-check h-2.5 w-2.5 stroke-[2.5]" />
                </span>

                <EntityAvatar
                  :id="chat.id"
                  entity="other"
                  entity-type="chat"
                  :file-id="chat.avatarFileId"
                  :name="chat.name"
                  size="sm"
                  class="shrink-0"
                />

                <!-- Chat Name & Type -->
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[13.5px] text-[var(--fg-primary)] font-medium leading-tight">
                    {{ chat.name }}
                  </p>
                  <p class="mt-0.5 truncate text-[11.5px] text-[var(--fg-tertiary)] leading-none">
                    <span>{{ chatTypeLabel(chat.type) }}</span>
                    <span class="mx-1 text-[var(--fg-quaternary)]">·</span>
                    <span class="font-mono">{{ chat.id }}</span>
                  </p>
                </div>

                <!-- Inline Per-Chat Sync Coverage (right on the row!) -->
                <div class="flex shrink-0 items-center gap-3">
                  <template v-if="getRowCoverage(chat.id, chat.messageCount).percent !== null">
                    <div class="items-center gap-2 hidden sm:flex">
                      <div class="h-1 w-14 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                        <div
                          class="h-full rounded-full transition-all"
                          :class="getRowCoverage(chat.id, chat.messageCount).percent === 100 ? 'bg-[var(--status-success)]' : 'bg-[var(--accent-solid)]'"
                          :style="{ width: `${getRowCoverage(chat.id, chat.messageCount).percent}%` }"
                        />
                      </div>
                      <span class="text-xs text-[var(--fg-tertiary)] tabular-nums">
                        {{ getRowCoverage(chat.id, chat.messageCount).synced.toLocaleString() }} / {{ getRowCoverage(chat.id, chat.messageCount).total.toLocaleString() }}
                      </span>
                    </div>
                    <span
                      class="w-9 text-right text-xs font-medium tabular-nums"
                      :class="getRowCoverage(chat.id, chat.messageCount).percent === 100 ? 'text-[var(--status-success-fg)]' : 'text-[var(--fg-primary)]'"
                    >
                      {{ getRowCoverage(chat.id, chat.messageCount).percent }}%
                    </span>
                  </template>

                  <span
                    v-else-if="getRowCoverage(chat.id, chat.messageCount).synced > 0"
                    class="text-xs text-[var(--fg-secondary)] tabular-nums"
                  >
                    {{ t('home.indexedCount', { count: getRowCoverage(chat.id, chat.messageCount).synced.toLocaleString() }) }}
                  </span>

                  <span
                    v-else-if="chat.messageCount && chat.messageCount > 0"
                    class="text-xs text-[var(--fg-quaternary)] tabular-nums"
                  >
                    {{ chat.messageCount.toLocaleString() }}
                  </span>

                  <span v-else class="text-xs text-[var(--fg-quaternary)]">
                    {{ t('home.notIndexed') }}
                  </span>

                  <!-- Quiet hover single-row Sync action -->
                  <button
                    v-if="!isTaskInProgress"
                    type="button"
                    class="cursor-pointer rounded-[6px] px-2 py-1 text-xs text-[var(--fg-tertiary)] opacity-0 transition-all hover:bg-[var(--surface-muted)] hover:text-[var(--fg-primary)] group-hover:opacity-100"
                    @click.stop="handleQuickSyncRow(chat.id)"
                  >
                    {{ t('home.syncSingle') }}
                  </button>
                </div>
              </div>
            </template>
          </VList>
        </div>

        <!-- Quiet single-line footer note -->
        <p class="shrink-0 py-3 text-[11.5px] text-[var(--fg-quaternary)]">
          {{ t('sync.startSyncPrompt') }}
        </p>
      </div>
    </div>

    <!-- Sync Options Dialog -->
    <Dialog v-model:open="isSyncOptionsDialogOpen">
      <DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle class="text-[15px] font-semibold">
            {{ t('sync.syncOptions') }}
          </DialogTitle>
          <DialogDescription class="text-xs text-[var(--fg-tertiary)]">
            {{ t('sync.syncOptionsDescription') }}
          </DialogDescription>
        </DialogHeader>

        <div class="py-2 space-y-4">
          <div class="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
            <div class="space-y-0.5">
              <label for="sync-media" class="text-[13px] text-[var(--fg-primary)] font-medium">
                {{ t('sync.syncMedia') }}
              </label>
              <p class="text-xs text-[var(--fg-tertiary)]">
                {{ t('sync.syncMediaDescription') }}
              </p>
            </div>
            <Switch
              id="sync-media"
              :checked="syncMedia"
              @update:checked="(v: boolean) => syncMedia = v"
            />
          </div>

          <FormField
            :label="`${t('sync.maxMediaSize')} (MB)`"
            :description="t('sync.maxMediaSizeDescription')"
            html-for="max-media-size"
          >
            <Input
              id="max-media-size"
              v-model.number="maxMediaSize"
              type="number"
              min="0"
            />
          </FormField>

          <FormField :label="t('sync.timeRange')">
            <DateRangePickerRoot
              id="date-range"
              v-model="timeRange"
              class="w-full"
            >
              <DateRangePickerTrigger class="w-full">
                <Button
                  variant="outline"
                  icon="i-lucide-calendar"
                  block
                  class="justify-start font-normal"
                  :class="!timeRange?.start ? 'text-[var(--fg-tertiary)]' : ''"
                >
                  {{ timeRange?.start ? formattedRangeLabel : t('sync.selectDateRange') }}
                </Button>
              </DateRangePickerTrigger>
              <DateRangePickerContent class="z-50 w-auto border border-[var(--border-default)] rounded-[12px] bg-[var(--surface-elevated)] p-0 shadow-[var(--shadow-overlay)]" align="start">
                <DateRangePickerCalendar v-slot="{ weekDays, grid }" class="p-3">
                  <DateRangePickerHeader class="flex items-center justify-between">
                    <DateRangePickerPrev>
                      <div class="h-7 w-7 flex cursor-pointer items-center justify-center rounded-[7px] hover:bg-[var(--surface-hover)]">
                        <span class="i-lucide-chevron-left h-4 w-4" />
                      </div>
                    </DateRangePickerPrev>
                    <DateRangePickerHeading class="text-xs font-semibold" />
                    <DateRangePickerNext>
                      <div class="h-7 w-7 flex cursor-pointer items-center justify-center rounded-[7px] hover:bg-[var(--surface-hover)]">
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
                          class="w-8 text-[11px] text-[var(--fg-tertiary)] font-medium"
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
                            class="relative h-8 w-8 flex cursor-pointer items-center justify-center rounded-[7px] text-xs transition-colors data-[selected]:bg-[var(--accent-solid)] data-[today]:bg-[var(--surface-muted)] hover:bg-[var(--surface-hover)] data-[selected]:text-[var(--accent-fg)]"
                          />
                        </DateRangePickerCell>
                      </DateRangePickerGridRow>
                    </DateRangePickerGridBody>
                  </DateRangePickerGrid>
                </DateRangePickerCalendar>
              </DateRangePickerContent>
            </DateRangePickerRoot>
          </FormField>
        </div>

        <DialogFooter>
          <Button variant="ghost" @click="isSyncOptionsDialogOpen = false">
            {{ t('common.cancel') }}
          </Button>
          <Button variant="primary" :disabled="selectedChats.length === 0" @click="startSyncFromDialog">
            {{ t('sync.startSync') }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Takeout Authorization Dialog -->
    <Dialog :open="takeoutConfirmNeeded" @update:open="handleTakeoutDialogOpen">
      <DialogContent class="sm:max-w-[460px]" :show-close-button="false">
        <DialogHeader>
          <DialogTitle class="text-[15px] font-semibold">
            {{ t('sync.takeoutConfirmTitle') }}
          </DialogTitle>
          <DialogDescription class="mt-1.5 text-xs text-[var(--fg-secondary)] leading-relaxed">
            {{ t('sync.takeoutConfirmDescription') }}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter class="pt-2">
          <Button variant="ghost" @click="handleTakeoutConfirm(false)">
            {{ t('common.cancel') }}
          </Button>
          <Button variant="primary" @click="handleTakeoutConfirm(true)">
            {{ t('sync.takeoutConfirmAuthorize') }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Select All Warning Dialog -->
    <Dialog v-model:open="isSelectAllDialogOpen">
      <DialogContent class="sm:max-w-[420px]" :show-close-button="false">
        <DialogHeader>
          <DialogTitle class="text-[15px] font-semibold">
            {{ t('sync.selectAll') }}
          </DialogTitle>
          <DialogDescription class="mt-1 text-xs text-[var(--fg-secondary)] leading-relaxed">
            {{ isSelectAllWarning
              ? t('sync.selectAllWarning', { count: selectAllCount })
              : t('sync.selectAllInfo', { count: selectAllCount })
            }}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="primary" @click="isSelectAllDialogOpen = false">
            {{ t('sync.dismiss') }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
