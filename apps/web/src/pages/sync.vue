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

import EntityAvatar from '../components/avatar/EntityAvatar.vue'
import LeftNavLine from '../components/layout/LeftNavLine.vue'

import { Button } from '../components/ui/Button'
import { Checkbox } from '../components/ui/Checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/Dialog'
import { Input } from '../components/ui/Input'
import { Progress } from '../components/ui/Progress'
import { Separator } from '../components/ui/Separator'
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
  overallCoveragePercent,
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
const incompleteChatIds = computed(() =>
  filteredChats.value
    .filter((chat) => {
      const pct = getRowPercent(chat.id, chat.messageCount)
      return pct === null || pct < 100
    })
    .map(chat => chat.id),
)

function selectIncompleteChats() {
  if (incompleteChatIds.value.length === 0)
    return
  selectedChats.value = [...incompleteChatIds.value]
}

const syncScopeChatIds = computed(() =>
  isTaskInProgress.value && runChatIds.value.length > 0
    ? runChatIds.value
    : selectedChats.value,
)

const selectedChatItems = computed(() => {
  const chatMap = new Map(chats.value.map(c => [c.id, c]))
  return selectedChats.value
    .map(id => chatMap.get(id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
})

const activeQueueItems = computed(() => {
  const chatMap = new Map(chats.value.map(c => [c.id, c]))
  const currentId = Number(currentTask.value?.metadata?.chatIds?.[0])
  const currentIdx = syncScopeChatIds.value.indexOf(currentId)
  return syncScopeChatIds.value.map((id, idx) => {
    const chat = chatMap.get(id)
    const status: 'done' | 'active' | 'queued' = currentIdx >= 0
      ? (idx < currentIdx ? 'done' : idx === currentIdx ? 'active' : 'queued')
      : (idx === 0 ? 'active' : 'queued')
    return {
      id,
      name: chat?.name || `Chat ${id}`,
      avatarFileId: chat?.avatarFileId,
      status,
    }
  })
})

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
    <!-- LEFT FOLIO: Archive Ledger (720px, crisp white + subtle sky glow, single 1px right seam) -->
    <div
      class="min-h-0 flex flex-col overflow-hidden bg-[var(--surface-panel)] md:border-r md:border-[var(--border-subtle)]"
      style="background-image: var(--ambient-glow)"
    >
      <div class="ml-auto h-full max-w-[720px] min-h-0 w-full flex flex-col overflow-hidden">
        <LeftNavLine />

        <!-- Filter shadcn Input + Folder buttons + Select all -->
        <div class="shrink-0 px-5 pt-4 md:pl-[96px] md:pr-[64px]">
          <div class="relative flex items-center">
            <span class="i-lucide-search pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--fg-tertiary)]" />
            <Input
              v-model="searchQuery"
              type="text"
              size="sm"
              variant="filled"
              :placeholder="t('chatSelector.searchPlaceholder')"
              class="pl-8.5 pr-8"
            />
            <Button
              v-if="searchQuery"
              type="button"
              variant="ghost"
              size="icon"
              icon="i-lucide-x"
              class="absolute right-0.5 h-7 w-7 text-[var(--fg-tertiary)]"
              @click="searchQuery = ''"
            />
          </div>

          <div class="flex items-center justify-between gap-3 pb-3 pt-2.5">
            <div class="no-scrollbar flex items-center gap-1 overflow-x-auto">
              <Button
                v-for="option in filterOptions"
                :key="option.value"
                type="button"
                :variant="selectedFolder === option.value ? 'secondary' : 'ghost'"
                size="sm"
                class="h-7 shrink-0 px-2.5 text-[12px]"
                @click="selectedFolder = option.value"
              >
                {{ option.label }}
              </Button>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              :disabled="isTaskInProgress || visibleChatIds.length === 0"
              class="h-7 shrink-0 text-[12px]"
              @click="handleSelectAll"
            >
              {{ isAllSelected ? t('sync.deselectAll') : t('sync.selectAll') }}
            </Button>
          </div>
        </div>

        <!-- 48px Archive Ledger rows: shadcn Checkbox + Name + shadcn Progress (when incomplete) + % -->
        <div class="min-h-0 flex-1 overflow-hidden border-t border-[var(--border-subtle)]">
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
                <div class="min-w-0 w-full flex items-center gap-3.5 px-5 md:pl-[60px] md:pr-[64px]">
                  <Checkbox
                    :model-value="selectedSet.has(chat.id)"
                    class="pointer-events-none shrink-0"
                  />

                  <EntityAvatar
                    :id="chat.id"
                    entity="other"
                    entity-type="chat"
                    :file-id="chat.avatarFileId"
                    :name="chat.name"
                    size="xs"
                    :ensure-on-mount="false"
                    class="shrink-0"
                  />

                  <span
                    class="min-w-0 flex-1 truncate text-[14.5px]"
                    :class="selectedSet.has(chat.id) ? 'text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-primary)]'"
                  >
                    {{ chat.name }}
                  </span>

                  <!-- shadcn Progress bar ONLY for incomplete chats -->
                  <div class="w-[180px] shrink-0 items-center hidden sm:flex">
                    <Progress
                      v-if="getRowPercent(chat.id, chat.messageCount) !== null && getRowPercent(chat.id, chat.messageCount)! < 100"
                      :model-value="getRowPercent(chat.id, chat.messageCount) ?? 0"
                      size="xs"
                    />
                  </div>

                  <!-- Percentage / complete / never synced -->
                  <span
                    class="w-11 shrink-0 text-right text-[13px] tabular-nums"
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

    <!-- RIGHT FOLIO: Sky-mist Run Column (y=0 full height, text from x=760, 640px measure) -->
    <div class="min-h-0 flex flex-col overflow-y-auto border-t border-[var(--border-subtle)] bg-[var(--surface-canvas)] md:border-t-0">
      <div class="mr-auto max-w-[720px] w-full px-5 py-8 md:px-[56px] md:pt-[72px]">
        <!-- STATE A: Active Sync Running -->
        <div v-if="isTaskInProgress" class="space-y-8">
          <div>
            <p class="text-[52px] text-[var(--fg-primary)] font-medium leading-none tracking-[-0.03em] tabular-nums">
              {{ activeProgressPercent }}%
            </p>
            <Progress
              :model-value="activeProgressPercent"
              size="sm"
              class="mt-5"
            />
            <p class="mt-4 text-[15px] text-[var(--fg-primary)] font-medium">
              {{ currentSyncingChatName || t('sync.syncing') }}
            </p>
            <p class="mt-1 text-[13px] text-[var(--fg-tertiary)] tabular-nums">
              {{ liveProcessedMessages.toLocaleString() }} / {{ selectedTotalMessages.toLocaleString() }}
            </p>
            <p class="mt-3 max-w-md text-[13px] text-[var(--fg-tertiary)]">
              {{ t('sync.cancelPreservesProgress') }}
            </p>
            <p class="mt-1 max-w-md text-[13px] text-[var(--fg-tertiary)]">
              {{ t('sync.backgroundContinues') }}
            </p>
          </div>

          <Button
            type="button"
            variant="danger"
            size="sm"
            icon="i-lucide-square"
            @click="handleAbort"
          >
            {{ t('sync.cancel') }}
          </Button>

          <!-- Batch Sync Queue -->
          <div v-if="activeQueueItems.length > 0" class="border-t border-[var(--border-subtle)] pt-6 space-y-2.5">
            <p class="text-[12px] text-[var(--fg-tertiary)] font-medium">
              {{ t('sync.syncQueue') }} · {{ activeQueueItems.length }}
            </p>
            <div class="divide-y divide-[var(--border-subtle)]">
              <div
                v-for="item in activeQueueItems.slice(0, 6)"
                :key="item.id"
                class="h-11 flex items-center gap-3"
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
                <span
                  class="min-w-0 flex-1 truncate text-[13.5px]"
                  :class="item.status === 'active' ? 'text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-secondary)]'"
                >
                  {{ item.name }}
                </span>
                <span
                  v-if="item.status === 'done'"
                  class="i-lucide-check h-3.5 w-3.5 shrink-0 text-[var(--status-success)]"
                />
                <span
                  v-else-if="item.status === 'active'"
                  class="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[var(--accent-solid)]"
                />
                <span
                  v-else
                  class="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--border-strong)]"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- STATE B / C: Idle (0 selected) or Selected (N selected) -->
        <div v-else class="space-y-7">
          <!-- Headline Summary -->
          <div>
            <template v-if="selectedChats.length > 0">
              <div class="flex items-center justify-between gap-4">
                <p class="text-[22px] text-[var(--fg-primary)] font-medium tracking-[-0.02em] tabular-nums">
                  {{ t('sync.selectedChats', { count: selectedChats.length }) }}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  @click="selectedChats = []"
                >
                  {{ t('home.clearSelection') }}
                </Button>
              </div>
              <p class="mt-1.5 text-[13px] text-[var(--fg-tertiary)] tabular-nums">
                {{ selectedRemainingMessages.toLocaleString() }} {{ t('sync.remainingRatio').toLowerCase() }}
                · {{ selectedSyncedMessages.toLocaleString() }} / {{ selectedTotalMessages.toLocaleString() }}
              </p>

              <!-- Selected chat preview pills -->
              <div class="mt-4 flex flex-wrap gap-1.5">
                <button
                  v-for="chat in selectedChatItems.slice(0, 6)"
                  :key="chat.id"
                  type="button"
                  class="h-7 max-w-[200px] inline-flex cursor-pointer items-center gap-1.5 border border-[var(--border-default)] rounded-[7px] bg-[var(--surface-elevated)] pl-1.5 pr-2 text-[12px] text-[var(--fg-primary)] shadow-[var(--shadow-xs)] transition-colors hover:border-[var(--border-strong)]"
                  @click="toggleChatSelection(chat.id)"
                >
                  <EntityAvatar
                    :id="chat.id"
                    entity="other"
                    entity-type="chat"
                    :file-id="chat.avatarFileId"
                    :name="chat.name"
                    size="xs"
                    :ensure-on-mount="false"
                    class="h-4.5 w-4.5 shrink-0 text-[9.5px]"
                  />
                  <span class="truncate">{{ chat.name }}</span>
                  <span class="i-lucide-x h-3 w-3 shrink-0 text-[var(--fg-tertiary)]" />
                </button>
                <span
                  v-if="selectedChatItems.length > 6"
                  class="h-7 inline-flex items-center px-2 text-[12px] text-[var(--fg-tertiary)] tabular-nums"
                >
                  +{{ selectedChatItems.length - 6 }}
                </span>
              </div>
            </template>

            <template v-else>
              <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
                <div>
                  <p class="text-[28px] text-[var(--fg-primary)] font-medium leading-none tracking-[-0.03em] tabular-nums">
                    {{ effectiveTotalMessages.toLocaleString() }}
                  </p>
                  <p class="mt-2 text-[12px] text-[var(--fg-tertiary)]">
                    {{ t('home.indexedMessages') }}
                  </p>
                </div>

                <div>
                  <p class="text-[28px] text-[var(--fg-primary)] font-medium leading-none tracking-[-0.03em] tabular-nums">
                    {{ indexedChatCount > 0 ? `${indexedChatCount} / ${chats.length}` : chats.length }}
                  </p>
                  <p class="mt-2 text-[12px] text-[var(--fg-tertiary)]">
                    {{ t('home.indexedChats') }}
                  </p>
                </div>

                <div v-if="overallCoveragePercent !== null">
                  <p class="text-[28px] text-[var(--fg-primary)] font-medium leading-none tracking-[-0.03em] tabular-nums">
                    {{ overallCoveragePercent }}%
                  </p>
                  <p class="mt-2 text-[12px] text-[var(--fg-tertiary)]">
                    {{ t('home.archiveCoverage') }}
                  </p>
                </div>
              </div>

              <Progress
                v-if="overallCoveragePercent !== null"
                :model-value="overallCoveragePercent"
                size="xs"
                class="mt-5"
              />

              <p class="mt-3 text-[12.5px] text-[var(--fg-tertiary)]">
                {{ t('sync.selectToStartHint') }}
              </p>
            </template>
          </div>

          <!-- 3 Direct Inline shadcn Options -->
          <div class="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            <div class="h-16 flex items-center justify-between gap-4">
              <span class="text-[14.5px] text-[var(--fg-primary)]">
                {{ t('sync.syncMedia') }}
              </span>
              <Switch
                :checked="syncMedia"
                @update:checked="(v: boolean) => syncMedia = v"
              />
            </div>

            <div class="h-16 flex items-center justify-between gap-4">
              <span class="text-[14.5px] text-[var(--fg-primary)]">
                {{ t('sync.maxMediaSize') }}
              </span>
              <div class="flex items-center gap-2">
                <Input
                  v-model.number="maxMediaSize"
                  type="number"
                  size="sm"
                  min="0"
                  class="w-24 text-right tabular-nums"
                />
                <span class="text-[13px] text-[var(--fg-tertiary)]">MB</span>
              </div>
            </div>

            <div class="h-16 flex items-center justify-between gap-4">
              <span class="text-[14.5px] text-[var(--fg-primary)]">
                {{ t('sync.timeRange') }}
              </span>

              <DateRangePickerRoot v-model="timeRange">
                <DateRangePickerTrigger as-child>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    icon="i-lucide-calendar"
                  >
                    {{ timeRange?.start ? formattedRangeLabel : t('sync.selectDateRange') }}
                  </Button>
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

          <!-- Standard shadcn Primary + Outline Actions -->
          <div class="flex flex-wrap items-center gap-3">
            <Button
              v-if="selectedChats.length === 0 && incompleteChatIds.length > 0"
              type="button"
              variant="primary"
              size="lg"
              icon="i-lucide-check-square"
              @click="selectIncompleteChats"
            >
              {{ t('sync.selectIncomplete', { count: incompleteChatIds.length }) }}
            </Button>

            <Button
              v-else
              type="button"
              variant="primary"
              size="lg"
              icon="i-lucide-refresh-cw"
              :disabled="selectedChats.length === 0"
              @click="handleSync"
            >
              {{ selectedChats.length > 0
                ? `${t('sync.incrementalSync')} (${selectedChats.length})`
                : t('sync.incrementalSync') }}
            </Button>

            <Button
              v-if="selectedChats.length > 0"
              type="button"
              variant="outline"
              size="lg"
              @click="handleResync"
            >
              {{ t('sync.resync') }}
            </Button>
          </div>

          <!-- Contextual Takeout Authorization / Error Notice -->
          <div
            v-if="takeoutConfirmNeeded || hasTaskError"
            class="space-y-3"
          >
            <Separator />
            <p class="pt-2 text-[13px] text-[var(--fg-secondary)] leading-[20px]">
              {{ takeoutConfirmNeeded ? t('sync.takeoutConfirmDescription') : (currentTask?.lastError || t('sync.startSyncPrompt')) }}
            </p>
            <div v-if="takeoutConfirmNeeded" class="flex items-center gap-2.5">
              <Button
                type="button"
                variant="primary"
                size="sm"
                @click="handleTakeoutConfirm(true)"
              >
                {{ t('sync.takeoutConfirmAuthorize') }}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                @click="handleTakeoutConfirm(false)"
              >
                {{ t('common.cancel') }}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Select All Warning Dialog -->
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
          <Button
            type="button"
            variant="primary"
            size="sm"
            @click="isSelectAllDialogOpen = false"
          >
            {{ t('sync.dismiss') }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
