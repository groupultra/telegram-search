<script setup lang="ts">
import type { SyncOptions } from '@tg-search/core'
import type { DateRange, DateValue } from 'reka-ui'

import NProgress from 'nprogress'

import { useAccountStore, useBridge, useChatStore, useSyncTaskStore } from '@tg-search/client'
import { CoreEventType } from '@tg-search/core'
import { useMediaQuery } from '@vueuse/core'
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
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'

import ChatSelector from '../components/ChatSelector.vue'
import MobileSyncStatsDrawer from '../components/MobileSyncStatsDrawer.vue'
import SyncStatsCard from '../components/SyncStatsCard.vue'

import { Button } from '../components/ui/Button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/Dialog'
import { FormField } from '../components/ui/FormField'
import { Input } from '../components/ui/Input'
import { Switch } from '../components/ui/Switch'
import { Tag } from '../components/ui/Tag'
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

const selectedChats = ref<number[]>([])
const visibleChatIds = ref<number[]>([])
const accountStore = useAccountStore()
const { accountSettings } = storeToRefs(accountStore)

function buildDefaultSyncOptions(): SyncOptions {
  const defaults = accountSettings.value.messageProcessing?.defaults
  const syncMedia = defaults?.syncMedia ?? true
  return {
    syncMedia,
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

const bridge = useBridge()

const chatsStore = useChatStore()
const { chats, folders } = storeToRefs(chatsStore)

const syncTaskStore = useSyncTaskStore()
const {
  currentTask,
  currentTaskProgress,
  increase,
  chatStats,
  chatStatsByChatId,
  chatStatsFocusedChatId,
  chatStatsLoading,
  takeoutConfirmNeeded,
} = storeToRefs(syncTaskStore)

const activeChatId = ref<number | null>(null)
const runChatIds = ref<number[]>([])
const runCompletedMessages = ref(0)
const runIsIncremental = ref(true)

const isSyncOptionsDialogOpen = ref(false)
const isDesktop = useMediaQuery('(min-width: 768px)')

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
    if (isSyncOptionsDialogOpen.value) {
      return
    }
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

const currentSyncingChatId = computed(() => {
  const rawChatId = currentTask.value?.metadata?.chatIds?.[0]
  const parsed = Number(rawChatId)
  return Number.isFinite(parsed) ? parsed : null
})

if (increase.value === undefined || increase.value === null) {
  increase.value = true
}

watch(currentTask, (task, previousTask) => {
  if (previousTask && task && previousTask.taskId !== task.taskId && !previousTask.lastError) {
    const completedChatId = Number(previousTask.metadata.chatIds[0])
    const fallbackTotal = chats.value.find(chat => chat.id === completedChatId)?.messageCount ?? 0
    runCompletedMessages.value += previousTask.metadata.totalMessages ?? fallbackTotal
  }

  if (task && task.metadata?.chatIds?.length === 1) {
    const syncingChatId = Number(task.metadata.chatIds[0])
    if (activeChatId.value !== syncingChatId) {
      activeChatId.value = syncingChatId
    }
  }
})

const isTaskInProgress = computed(() => {
  return !!currentTask.value && currentTaskProgress.value >= 0 && currentTaskProgress.value < 100
})

watch(
  selectedChats,
  (chatIds) => {
    if (isTaskInProgress.value) {
      return
    }

    if (chatIds.length === 0) {
      activeChatId.value = null
      return
    }

    if (activeChatId.value != null && chatIds.includes(activeChatId.value)) {
      return
    }

    activeChatId.value = chatIds[chatIds.length - 1] ?? null
  },
  { immediate: true },
)

const visualizationChatId = computed(() => {
  if (isTaskInProgress.value && currentSyncingChatId.value) {
    return currentSyncingChatId.value
  }
  return activeChatId.value
})

const visualizationChat = computed(() => {
  if (!visualizationChatId.value)
    return undefined
  return chats.value.find(chat => chat.id === visualizationChatId.value)
})

const focusedChatStats = computed(() => {
  const chatId = visualizationChatId.value
  return chatId ? chatStatsByChatId.value[String(chatId)] : undefined
})

const isTaskCancelled = computed(() => {
  return currentTask.value?.lastError === 'Task aborted'
})

const shouldShowTaskStatus = computed(() => {
  return !!currentTask.value && (isTaskInProgress.value || (!!currentTask.value.lastError && !isTaskCancelled.value))
})

const isButtonDisabled = computed(() => {
  return selectedChats.value.length === 0 || isTaskInProgress.value
})

const syncScopeChatIds = computed(() => {
  if (shouldShowTaskStatus.value && runChatIds.value.length > 0) {
    return runChatIds.value
  }
  return selectedChats.value
})

const selectedTotalMessages = computed(() => {
  if (syncScopeChatIds.value.length === 0) {
    return 0
  }

  const chatMap = new Map(chats.value.map(chat => [chat.id, chat]))
  return syncScopeChatIds.value.reduce((sum, chatId) => {
    const chat = chatMap.get(chatId)
    const fromStats = chatStatsByChatId.value[String(chatId)]?.totalMessages ?? 0
    if (fromStats > 0) {
      return sum + fromStats
    }
    return sum + (chat?.messageCount ?? 0)
  }, 0)
})

const currentTaskScopeTotalMessages = computed(() => {
  const task = currentTask.value
  if (!task) {
    return 0
  }

  if (typeof task.metadata.totalMessages === 'number' && task.metadata.totalMessages > 0) {
    return task.metadata.totalMessages
  }

  const chatId = Number(task.metadata.chatIds[0])
  const fromStats = chatStatsByChatId.value[String(chatId)]?.totalMessages ?? 0
  if (fromStats > 0) {
    return fromStats
  }

  const chat = chats.value.find(c => c.id === chatId)
  return chat?.messageCount ?? 0
})

const aggregateProcessedMessages = computed(() => {
  const total = selectedTotalMessages.value
  if (total <= 0) {
    return 0
  }

  const currentProcessed = Math.round((Math.max(0, Math.min(100, currentTaskProgress.value)) / 100) * currentTaskScopeTotalMessages.value)
  return Math.min(total, runCompletedMessages.value + currentProcessed)
})

const isSelectAllDisabled = computed(() => {
  return isTaskInProgress.value || visibleChatIds.value.length === 0
})

const isAllSelected = computed(() => {
  return areAllVisibleChatsSelected(selectedChats.value, visibleChatIds.value)
})

const SELECT_ALL_WARNING_THRESHOLD = 50
const isSelectAllDialogOpen = ref(false)
const selectAllCount = ref<number>(0)
const isSelectAllWarning = ref<boolean>(false)

function handleSelectAll() {
  const allSelected = isAllSelected.value
  const nextSelectedChats = toggleVisibleChatSelection(selectedChats.value, visibleChatIds.value)

  selectedChats.value = nextSelectedChats

  if (!allSelected) {
    const count = nextSelectedChats.length
    selectAllCount.value = count
    isSelectAllWarning.value = count >= SELECT_ALL_WARNING_THRESHOLD
    isSelectAllDialogOpen.value = true
  }
}

const selectedSyncedMessages = computed(() => {
  if (syncScopeChatIds.value.length === 0) {
    return 0
  }

  return syncScopeChatIds.value.reduce((sum, chatId) => {
    return sum + (chatStatsByChatId.value[String(chatId)]?.syncedMessages ?? 0)
  }, 0)
})

const shouldShowSelectionSummary = computed(() => {
  return !shouldShowTaskStatus.value && selectedChats.value.length > 1
})

const summarySelectedCount = computed(() => {
  if (shouldShowTaskStatus.value && runChatIds.value.length > 0) {
    return runChatIds.value.length
  }
  return selectedChats.value.length
})

const summarySelectionTitle = computed(() => {
  return t('sync.selectedChats', { count: summarySelectedCount.value })
})

const liveSyncedCount = computed(() => {
  if (!shouldShowTaskStatus.value) {
    return selectedSyncedMessages.value
  }
  if (!runIsIncremental.value) {
    return aggregateProcessedMessages.value
  }
  return Math.max(selectedSyncedMessages.value, aggregateProcessedMessages.value)
})

const summaryProgress = computed(() => {
  const total = selectedTotalMessages.value
  if (total <= 0) {
    return shouldShowTaskStatus.value
      ? Math.max(0, Math.min(100, Math.round(currentTaskProgress.value || 0)))
      : 0
  }
  return Math.max(0, Math.min(100, Math.round((Math.min(total, liveSyncedCount.value) / total) * 100)))
})

const summaryHasError = computed(() => {
  return shouldShowTaskStatus.value && !!currentTask.value?.lastError
})

const summaryTotalCount = computed(() => Math.max(0, selectedTotalMessages.value))
const summarySyncedCount = computed(() => Math.max(0, Math.min(summaryTotalCount.value, liveSyncedCount.value)))
const summaryUnsyncedCount = computed(() => Math.max(0, summaryTotalCount.value - summarySyncedCount.value))

const currentChatTotalCount = computed(() => Math.max(0, focusedChatStats.value?.totalMessages ?? 0))
const currentChatSyncedCount = computed(() => {
  if (!focusedChatStats.value) {
    return 0
  }
  return Math.max(0, Math.min(focusedChatStats.value.syncedMessages, focusedChatStats.value.totalMessages))
})
const currentChatUnsyncedCount = computed(() => Math.max(0, currentChatTotalCount.value - currentChatSyncedCount.value))
const currentChatProgress = computed(() => {
  if (currentChatTotalCount.value <= 0) {
    return 0
  }
  return Math.max(0, Math.min(100, Math.round((currentChatSyncedCount.value / currentChatTotalCount.value) * 100)))
})

const hasSelectedStatusPanel = computed(() => shouldShowTaskStatus.value || shouldShowSelectionSummary.value)
const hasCurrentStatusPanel = computed(() => !!visualizationChat.value)
const hasMobileStatusContent = computed(() => hasSelectedStatusPanel.value || hasCurrentStatusPanel.value)

const mobileStatusTab = ref<'selected' | 'current'>('selected')
const isMobileStatusOpen = ref(false)

watch([hasSelectedStatusPanel, hasCurrentStatusPanel, isTaskInProgress], ([hasSelected, hasCurrent, syncing]) => {
  if (syncing && hasCurrent) {
    mobileStatusTab.value = 'current'
    return
  }

  if (mobileStatusTab.value === 'selected' && !hasSelected && hasCurrent) {
    mobileStatusTab.value = 'current'
  }
  else if (mobileStatusTab.value === 'current' && !hasCurrent && hasSelected) {
    mobileStatusTab.value = 'selected'
  }
})

watch([isDesktop, hasMobileStatusContent, isTaskInProgress], ([desktop, hasContent, syncing]) => {
  if (desktop) {
    isMobileStatusOpen.value = false
    return
  }
  if (!hasContent) {
    isMobileStatusOpen.value = false
    return
  }
  if (syncing) {
    isMobileStatusOpen.value = true
  }
}, { immediate: true })

function handleSync() {
  increase.value = true
  runIsIncremental.value = true
  runChatIds.value = [...selectedChats.value]
  runCompletedMessages.value = 0
  bridge.sendEvent(CoreEventType.TakeoutRun, {
    chatIds: selectedChats.value.map(id => id.toString()),
    increase: true,
    syncOptions: syncOptions.value,
  })
  NProgress.start()
}

function handleResync() {
  increase.value = false
  runIsIncremental.value = false
  runChatIds.value = [...selectedChats.value]
  runCompletedMessages.value = 0
  bridge.sendEvent(CoreEventType.TakeoutRun, {
    chatIds: selectedChats.value.map(id => id.toString()),
    increase: false,
    syncOptions: syncOptions.value,
  })
  NProgress.start()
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

function handleCloseStatusPanel() {
  isMobileStatusOpen.value = false

  if (!isTaskInProgress.value && currentTask.value?.lastError) {
    currentTask.value = undefined
    runChatIds.value = []
    runCompletedMessages.value = 0
  }
}

watch(currentTaskProgress, (progress) => {
  if (progress === 100) {
    toast.success(t('sync.syncCompleted'))
    NProgress.done()
    increase.value = true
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

watch(visualizationChatId, (chatId) => {
  if (!chatId) {
    chatStatsFocusedChatId.value = null
    chatStats.value = undefined
    chatStatsLoading.value = false
    return
  }

  const focusedChatId = String(chatId)
  chatStatsFocusedChatId.value = focusedChatId
  chatStats.value = chatStatsByChatId.value[focusedChatId]
  chatStatsLoading.value = !chatStats.value
  bridge.sendEvent(CoreEventType.TakeoutStatsFetch, {
    chatId: focusedChatId,
  })
})

watch(
  selectedChats,
  (chatIds) => {
    for (const chatId of chatIds) {
      const key = String(chatId)
      if (chatStatsByChatId.value[key]?.totalMessages != null) {
        continue
      }
      bridge.sendEvent(CoreEventType.TakeoutStatsFetch, { chatId: key })
    }
  },
  { immediate: true },
)

function startSync() {
  isSyncOptionsDialogOpen.value = false
  handleSync()
}
</script>

<template>
  <div class="h-full flex flex-col overflow-hidden bg-[var(--surface-panel)]">
    <!-- Header -->
    <header class="h-13 flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 md:px-6">
      <div class="min-w-0 flex items-center gap-2.5">
        <h1 class="truncate text-[15px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
          {{ t('sync.sync') }}
        </h1>
        <Tag v-if="selectedChats.length > 0" tone="accent" size="sm" class="tabular-nums">
          {{ t('sync.selectedChats', { count: selectedChats.length }) }}
        </Tag>
      </div>

      <div class="flex shrink-0 items-center gap-1.5">
        <Button
          variant="outline"
          size="sm"
          icon="i-lucide-sliders-horizontal"
          @click="isSyncOptionsDialogOpen = true"
        >
          <span class="hidden sm:inline">{{ t('sync.syncOptions') }}</span>
        </Button>

        <Button
          variant="outline"
          size="sm"
          icon="i-lucide-rotate-ccw"
          :disabled="isButtonDisabled"
          @click="handleResync"
        >
          <span class="hidden sm:inline">{{ t('sync.resync') }}</span>
        </Button>

        <Button
          variant="primary"
          size="sm"
          icon="i-lucide-refresh-cw"
          :loading="isTaskInProgress"
          :disabled="isButtonDisabled"
          @click="handleSync"
        >
          <span>{{ t('sync.incrementalSync') }}</span>
        </Button>
      </div>
    </header>

    <!-- Master-Detail Workspace -->
    <div class="min-h-0 flex flex-1 overflow-hidden">
      <!-- Left: Chat Selector -->
      <div class="min-h-0 min-w-0 flex flex-1 flex-col p-4 md:p-5">
        <ChatSelector
          v-model:selected-chats="selectedChats"
          v-model:visible-chat-ids="visibleChatIds"
          v-model:active-chat-id="activeChatId"
          :chats="chats"
          :folders="folders"
          class="h-full"
        >
          <template #actions>
            <Button
              v-if="hasMobileStatusContent"
              variant="outline"
              size="sm"
              icon="i-lucide-bar-chart-2"
              class="md:hidden"
              @click="isMobileStatusOpen = true"
            >
              {{ t('sync.showStats') }}
            </Button>

            <Button
              variant="outline"
              size="sm"
              icon="i-lucide-check-square"
              :disabled="isSelectAllDisabled"
              @click="handleSelectAll"
            >
              {{ isAllSelected ? t('sync.deselectAll') : t('sync.selectAll') }}
            </Button>
          </template>
        </ChatSelector>
      </div>

      <!-- Right: Inspector & Sync Telemetry Panel (Desktop) -->
      <aside class="w-86 shrink-0 flex-col gap-4 overflow-y-auto border-l border-[var(--border-subtle)] bg-[var(--surface-subtle)]/35 p-5 hidden md:flex">
        <!-- Active Batch or Multi-Select Telemetry -->
        <SyncStatsCard
          v-if="hasSelectedStatusPanel"
          :label="t('sync.selectedChatsLabel')"
          :title="summarySelectionTitle"
          :progress="summaryProgress"
          :total-count="summaryTotalCount"
          :synced-count="summarySyncedCount"
          :unsynced-count="summaryUnsyncedCount"
          :has-error="summaryHasError"
          :show-abort="isTaskInProgress"
          @abort="handleAbort"
        />

        <!-- Focused Chat Telemetry -->
        <SyncStatsCard
          v-if="visualizationChat"
          :label="t('sync.currentChatLabel')"
          :title="visualizationChat.name || t('chatSelector.chat', { id: visualizationChat.id })"
          :subtitle="`ID ${visualizationChat.id}`"
          :progress="currentChatProgress"
          :total-count="currentChatTotalCount"
          :synced-count="currentChatSyncedCount"
          :unsynced-count="currentChatUnsyncedCount"
          :loading="chatStatsLoading && !focusedChatStats"
          :show-abort="isTaskInProgress && !hasSelectedStatusPanel"
          @abort="handleAbort"
        />

        <!-- Ready State Overview when nothing selected -->
        <div
          v-if="!hasSelectedStatusPanel && !visualizationChat"
          class="border border-[var(--border-subtle)] rounded-[12px] bg-[var(--surface-panel)] p-4 shadow-[var(--shadow-xs)] space-y-4"
        >
          <div class="flex items-start gap-3">
            <div class="h-9 w-9 flex shrink-0 items-center justify-center border border-[var(--border-subtle)] rounded-[10px] bg-[var(--surface-subtle)] text-[var(--fg-secondary)]">
              <span class="i-lucide-bar-chart-2 h-4.5 w-4.5" />
            </div>
            <div class="min-w-0">
              <h3 class="text-sm text-[var(--fg-primary)] font-semibold">
                {{ t('nav.syncOverviewTitle') }}
              </h3>
              <p class="mt-0.5 text-xs text-[var(--fg-tertiary)] leading-relaxed">
                {{ t('nav.syncOverviewDescription') }}
              </p>
            </div>
          </div>

          <div class="border-t border-[var(--border-subtle)] pt-3 text-xs space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-[var(--fg-tertiary)]">{{ t('nav.availableChats') }}</span>
              <span class="text-[var(--fg-primary)] font-semibold tabular-nums">{{ chats.length }}</span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-[var(--fg-tertiary)]">{{ t('sync.syncMedia') }}</span>
              <Tag :tone="syncMedia ? 'success' : 'neutral'" size="sm">
                {{ syncMedia ? t('nav.mediaSyncOn') : t('nav.mediaSyncOff') }}
              </Tag>
            </div>
            <div v-if="syncMedia" class="flex items-center justify-between">
              <span class="text-[var(--fg-tertiary)]">{{ t('sync.maxMediaSize') }}</span>
              <span class="text-[var(--fg-secondary)] font-medium tabular-nums">
                {{ maxMediaSize > 0 ? `${maxMediaSize} MB` : t('sync.noLimit') }}
              </span>
            </div>
            <div v-if="timeRange?.start" class="flex items-center justify-between">
              <span class="text-[var(--fg-tertiary)]">{{ t('sync.timeRange') }}</span>
              <span class="truncate text-[var(--fg-secondary)] font-medium">
                {{ formattedRangeLabel }}
              </span>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            icon="i-lucide-sliders-horizontal"
            block
            @click="isSyncOptionsDialogOpen = true"
          >
            {{ t('nav.configureOptions') }}
          </Button>
        </div>

        <!-- Subtle Tip Card -->
        <div class="border border-[var(--border-subtle)] rounded-[12px] bg-[var(--surface-panel)]/70 p-3.5 text-xs text-[var(--fg-tertiary)] leading-relaxed">
          <div class="mb-1 flex items-center gap-1.5 text-[var(--fg-secondary)] font-medium">
            <span class="i-lucide-info h-3.5 w-3.5" />
            <span>{{ t('sync.syncPrompt') }}</span>
          </div>
          <p>{{ t('sync.startSyncPrompt') }}</p>
        </div>
      </aside>

      <!-- Mobile Stats Drawer -->
      <MobileSyncStatsDrawer
        v-if="hasMobileStatusContent"
        v-model:open="isMobileStatusOpen"
        v-model:selected-tab="mobileStatusTab"
        :has-selected-status-panel="hasSelectedStatusPanel"
        :has-current-status-panel="hasCurrentStatusPanel"
        :selected-label="t('sync.selectedChatsLabel')"
        :current-label="t('sync.currentChatLabel')"
        :selected-title="summarySelectionTitle"
        :selected-progress="summaryProgress"
        :selected-total-count="summaryTotalCount"
        :selected-synced-count="summarySyncedCount"
        :selected-unsynced-count="summaryUnsyncedCount"
        :selected-has-error="summaryHasError"
        :current-title="t('sync.syncVisualization')"
        :current-subtitle="visualizationChat?.name || ''"
        :current-progress="currentChatProgress"
        :current-total-count="currentChatTotalCount"
        :current-synced-count="currentChatSyncedCount"
        :current-unsynced-count="currentChatUnsyncedCount"
        :current-loading="chatStatsLoading && !focusedChatStats"
        :show-abort="isTaskInProgress"
        class="md:hidden"
        @abort="handleAbort"
        @close="handleCloseStatusPanel"
      />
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
          <div class="flex items-center justify-between gap-4 border border-[var(--border-subtle)] rounded-[10px] bg-[var(--surface-subtle)]/50 px-3.5 py-3">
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
          <Button variant="outline" @click="isSyncOptionsDialogOpen = false">
            {{ t('common.cancel') }}
          </Button>
          <Button variant="primary" :disabled="selectedChats.length === 0" @click="startSync">
            {{ t('sync.startSync') }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Takeout Authorization Dialog -->
    <Dialog :open="takeoutConfirmNeeded" @update:open="handleTakeoutDialogOpen">
      <DialogContent class="sm:max-w-[480px]" :show-close-button="false">
        <DialogHeader>
          <div class="flex items-start gap-3.5 text-left">
            <div class="h-10 w-10 flex shrink-0 items-center justify-center border border-[var(--border-subtle)] rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]">
              <span class="i-lucide-shield-check h-5 w-5" />
            </div>
            <div class="min-w-0 flex-1">
              <DialogTitle class="text-[15px] font-semibold">
                {{ t('sync.takeoutConfirmTitle') }}
              </DialogTitle>
              <DialogDescription class="mt-1.5 text-xs text-[var(--fg-secondary)] leading-relaxed">
                {{ t('sync.takeoutConfirmDescription') }}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <DialogFooter class="pt-2">
          <Button variant="outline" @click="handleTakeoutConfirm(false)">
            {{ t('common.cancel') }}
          </Button>
          <Button variant="primary" icon="i-lucide-shield-check" @click="handleTakeoutConfirm(true)">
            {{ t('sync.takeoutConfirmAuthorize') }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Select All Reminder Dialog -->
    <Dialog v-model:open="isSelectAllDialogOpen">
      <DialogContent class="sm:max-w-[420px]" :show-close-button="false">
        <DialogHeader>
          <div class="flex items-start gap-3.5 text-left">
            <div
              class="h-9 w-9 flex shrink-0 items-center justify-center rounded-[10px]"
              :class="isSelectAllWarning
                ? 'bg-[var(--status-warning-soft)] text-[var(--status-warning-fg)]'
                : 'bg-[var(--status-info-soft)] text-[var(--status-info-fg)]'"
            >
              <span
                class="h-4.5 w-4.5"
                :class="isSelectAllWarning ? 'i-lucide-alert-triangle' : 'i-lucide-info'"
              />
            </div>
            <div class="min-w-0 flex-1">
              <DialogTitle class="text-[15px] font-semibold">
                {{ t('sync.selectAll') }}
              </DialogTitle>
              <DialogDescription class="mt-1 text-xs text-[var(--fg-secondary)] leading-relaxed">
                {{ isSelectAllWarning
                  ? t('sync.selectAllWarning', { count: selectAllCount })
                  : t('sync.selectAllInfo', { count: selectAllCount })
                }}
              </DialogDescription>
            </div>
          </div>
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
