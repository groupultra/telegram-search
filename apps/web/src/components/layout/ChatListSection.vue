<script setup lang="ts">
import type { ChatGroup } from '@tg-search/client'
import type { CoreDialog } from '@tg-search/core/types'

import { useLogger } from '@guiiai/logg'
import { prefillChatAvatarIntoStore, useChatStore, useSettingsStore } from '@tg-search/client'
import { useMediaQuery } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { VList } from 'virtua/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import EntityAvatar from '../avatar/EntityAvatar.vue'

import { useChatListSelection } from '../../composables/use-chat-list-selection'
import { filterChatsByQuery, formatChatTimestamp, getChatPreview, matchesFolder, sortChatsForFolder } from '../../utils/chat-list'
import { ActionIcon } from '../ui/ActionIcon'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '../ui/ContextMenu'
import { Empty } from '../ui/Empty'
import { Input } from '../ui/Input'

const props = withDefaults(defineProps<{
  searchQuery: string
  showHeader?: boolean
}>(), {
  showHeader: false,
})

const emit = defineEmits<{
  'update:searchQuery': [value: string]
  'collapse': []
}>()

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const chatStore = useChatStore()
const settingsStore = useSettingsStore()
const { selectedGroup, selectedFolderId } = storeToRefs(settingsStore)
const isCoarsePointer = useMediaQuery('(pointer: coarse)')

const chats = computed(() => chatStore.chats)
const folders = computed(() => chatStore.folders)
const normalizedSelectedFolderId = computed(() => {
  if (selectedFolderId.value == null) {
    return undefined
  }

  const folderId = Number(selectedFolderId.value)
  return Number.isFinite(folderId) ? folderId : undefined
})

const searchValue = computed({
  get: () => props.searchQuery,
  set: value => emit('update:searchQuery', value),
})

const {
  aiContextCount,
  cancelLongPress,
  clearAIContextChats,
  consumeLongPressTrigger,
  handleDesktopAddToAI,
  isChatInAIContext,
  isSelectionMode,
  openAIChatWithSelectedChats,
  startLongPress,
  toggleAIContextChat,
} = useChatListSelection((key, params) => params ? t(key, params) : t(key))

const chatsFiltered = computed(() => {
  return filterChatsByQuery(chats.value || [], props.searchQuery)
})

const activeChatGroup = computed(() => {
  if (route.params.id && selectedGroup.value === undefined) {
    return undefined
  }
  return selectedGroup.value
})

const activeFolder = computed(() => {
  if (activeChatGroup.value !== 'folder' || normalizedSelectedFolderId.value === undefined) {
    return undefined
  }

  return folders.value.find(folder => Number(folder.id) === normalizedSelectedFolderId.value)
})

const activeGroupChats = computed(() => {
  const filtered = chatsFiltered.value || []

  if (activeFolder.value) {
    const folder = activeFolder.value
    const folderChats = filtered.filter(chat => matchesFolder(chat, folder))
    return sortChatsForFolder(folderChats, folder)
  }

  return filtered
})

const chatPreviews = computed(() => {
  return new Map(activeGroupChats.value.map(chat => [chat.id, getChatPreview(chat)]))
})

function isChatPinned(chat: CoreDialog) {
  if (activeFolder.value) {
    return activeFolder.value.pinnedChatIds?.some(id => Number(id) === Number(chat.id)) ?? false
  }

  return !!chat.pinned
}

function toggleActiveChatGroup(group: ChatGroup) {
  selectedGroup.value = group
  if (group !== 'folder') {
    selectedFolderId.value = undefined
  }
}

function selectFolder(folderId: number) {
  selectedGroup.value = 'folder'
  selectedFolderId.value = folderId
}

function toggleManualSelectionMode() {
  if (isSelectionMode.value) {
    clearAIContextChats()
  }
  else {
    isSelectionMode.value = true
  }
}

function handleChatClick(chatId: number) {
  if (consumeLongPressTrigger(chatId)) {
    return
  }

  if (isSelectionMode.value) {
    toggleAIContextChat(chatId)
    return
  }

  void router.push(`/chat/${chatId}`)
}

async function prefillChatAvatarsParallel(list: CoreDialog[]) {
  const tasks = list
    .filter(chat => chat?.id != null)
    .map(chat => prefillChatAvatarIntoStore(chat.id))
  try {
    await Promise.all(tasks)
  }
  catch (error) {
    useLogger('avatars').withError(error).warn('Failed to prefill chat avatars')
  }
}

watch(activeGroupChats, (list) => {
  if (!list?.length)
    return
  void prefillChatAvatarsParallel(list.slice(0, 50))
}, { immediate: true })

// Smooth wheel + drag horizontal scroll for folder tabs
const containerRef = ref<HTMLElement | null>(null)
const canDragTabs = ref(false)
const isDraggingTabs = ref(false)
let dragPointerId: number | undefined
let dragStartX = 0
let dragStartScrollLeft = 0
let suppressNextTabClick = false
let resizeObserver: ResizeObserver | undefined

function updateTabScrollability() {
  const container = containerRef.value
  canDragTabs.value = container !== null && container.scrollWidth > container.clientWidth
}

watch(containerRef, (el) => {
  resizeObserver?.disconnect()
  if (el) {
    updateTabScrollability()
    resizeObserver = new ResizeObserver(() => updateTabScrollability())
    resizeObserver.observe(el)
  }
})

watch(folders, () => updateTabScrollability())

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})

function getNormalizedWheelDelta(event: WheelEvent, container: HTMLElement) {
  const dominantDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
  if (dominantDelta === 0) {
    return 0
  }

  switch (event.deltaMode) {
    case WheelEvent.DOM_DELTA_LINE:
      return dominantDelta * 16
    case WheelEvent.DOM_DELTA_PAGE:
      return dominantDelta * container.clientWidth
    default:
      return dominantDelta
  }
}

function handleTabWheel(event: WheelEvent) {
  const container = containerRef.value
  if (!container || container.scrollWidth <= container.clientWidth) {
    return
  }

  const delta = getNormalizedWheelDelta(event, container)
  if (delta === 0) {
    return
  }

  const maxScrollLeft = container.scrollWidth - container.clientWidth
  const nextScrollLeft = Math.max(0, Math.min(maxScrollLeft, container.scrollLeft + delta))
  if (nextScrollLeft === container.scrollLeft) {
    return
  }

  event.preventDefault()
  container.scrollLeft = nextScrollLeft
}

function handleTabPointerDown(event: PointerEvent) {
  if (isCoarsePointer.value || event.pointerType === 'touch' || event.button !== 0 || !containerRef.value || !canDragTabs.value) {
    return
  }

  dragPointerId = event.pointerId
  dragStartX = event.clientX
  dragStartScrollLeft = containerRef.value.scrollLeft
  isDraggingTabs.value = false
}

function handleTabPointerMove(event: PointerEvent) {
  const container = containerRef.value
  if (!container || dragPointerId !== event.pointerId) {
    return
  }

  const deltaX = event.clientX - dragStartX
  if (!isDraggingTabs.value && Math.abs(deltaX) > 4) {
    isDraggingTabs.value = true
    suppressNextTabClick = true
    container.setPointerCapture(event.pointerId)
  }

  if (!isDraggingTabs.value) {
    return
  }

  event.preventDefault()
  container.scrollLeft = dragStartScrollLeft - deltaX
}

function endTabDrag(event?: PointerEvent) {
  const container = containerRef.value
  if (container && dragPointerId !== undefined && event?.pointerId === dragPointerId && container.hasPointerCapture(dragPointerId)) {
    container.releasePointerCapture(dragPointerId)
  }

  if (event?.type === 'pointercancel') {
    suppressNextTabClick = false
  }

  dragPointerId = undefined
  isDraggingTabs.value = false
}

function handleTabClickCapture(event: MouseEvent) {
  if (!suppressNextTabClick) {
    return
  }

  event.preventDefault()
  event.stopPropagation()
  suppressNextTabClick = false
}

function isRowActive(chatId: number) {
  return route.params.id === chatId.toString()
}
</script>

<template>
  <div class="relative min-h-0 flex flex-1 flex-col bg-[var(--surface-panel)]">
    <!-- Optional Desktop Pane Header -->
    <div
      v-if="props.showHeader"
      class="h-13 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5"
    >
      <div class="min-w-0 flex items-center gap-2">
        <h2 class="text-[14.5px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
          {{ t('nav.chats') }}
        </h2>
        <span
          v-if="chats.length > 0"
          class="rounded-full bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--fg-tertiary)] font-medium tabular-nums"
        >
          {{ chats.length }}
        </span>
      </div>

      <div class="flex items-center gap-0.5">
        <ActionIcon
          icon="i-lucide-sparkles"
          size="sm"
          :active="isSelectionMode"
          :title="t('nav.selectChatsForAI')"
          @click="toggleManualSelectionMode"
        />
        <ActionIcon
          icon="i-lucide-panel-left-close"
          size="sm"
          :title="t('nav.collapseSidebar')"
          @click="emit('collapse')"
        />
      </div>
    </div>

    <!-- Search & Folder Tabs -->
    <div class="shrink-0 border-b border-[var(--border-subtle)] px-3 pb-2.5 pt-2.5 space-y-2">
      <div class="relative">
        <span class="i-lucide-search pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 text-[var(--fg-tertiary)] -translate-y-1/2" />
        <Input
          v-model="searchValue"
          type="text"
          size="sm"
          variant="filled"
          class="h-8 pl-8 pr-7 text-[13px]"
          :placeholder="t('search.search')"
        />
        <button
          v-if="searchValue"
          type="button"
          class="absolute right-2 top-1/2 h-4.5 w-4.5 inline-flex cursor-pointer items-center justify-center rounded-full text-[var(--fg-tertiary)] -translate-y-1/2 hover:bg-[var(--surface-muted)] hover:text-[var(--fg-primary)]"
          @click="searchValue = ''"
        >
          <span class="i-lucide-x h-3 w-3" />
        </button>
      </div>

      <div
        v-if="folders.length > 0"
        ref="containerRef"
        :class="isDraggingTabs ? 'cursor-grabbing select-none' : canDragTabs ? 'cursor-grab' : ''"
        class="no-scrollbar flex items-center gap-1 overflow-x-auto"
        @click.capture="handleTabClickCapture"
        @pointercancel="endTabDrag"
        @pointerdown="handleTabPointerDown"
        @pointermove="handleTabPointerMove"
        @pointerup="endTabDrag"
        @wheel="handleTabWheel"
      >
        <button
          type="button"
          class="h-6.5 inline-flex shrink-0 cursor-pointer items-center rounded-[7px] px-2.5 text-xs font-medium transition-colors duration-150"
          :class="activeChatGroup === undefined
            ? 'bg-[var(--surface-muted)] text-[var(--fg-primary)]'
            : 'text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'"
          @click="toggleActiveChatGroup(undefined)"
        >
          {{ t('chatGroups.all') }}
        </button>

        <button
          v-for="folder in folders"
          :key="folder.id"
          type="button"
          class="h-6.5 inline-flex shrink-0 cursor-pointer items-center rounded-[7px] px-2.5 text-xs font-medium transition-colors duration-150"
          :class="activeChatGroup === 'folder' && normalizedSelectedFolderId === folder.id
            ? 'bg-[var(--surface-muted)] text-[var(--fg-primary)]'
            : 'text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'"
          @click="selectFolder(folder.id)"
        >
          {{ folder.title }}
        </button>
      </div>
    </div>

    <!-- Virtualized Chat Rows -->
    <div class="min-h-0 flex-1 overflow-hidden">
      <VList
        v-if="activeGroupChats.length > 0"
        :data="activeGroupChats"
        class="chat-list h-full px-2 py-1.5"
      >
        <template #default="{ item: chat }">
          <ContextMenu v-if="chat && !isCoarsePointer">
            <ContextMenuTrigger as-child>
              <div
                :key="chat.id"
                class="group mb-0.5 flex cursor-pointer select-none items-center gap-2.5 rounded-[10px] px-2.5 py-2 transition-colors duration-150"
                :class="[
                  isRowActive(chat.id)
                    ? 'bg-[var(--surface-subtle)] ring-1 ring-[var(--border-subtle)]'
                    : isChatInAIContext(chat.id)
                      ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)]'
                      : 'hover:bg-[var(--surface-hover)]',
                ]"
                @pointerdown="startLongPress(chat.id)"
                @pointerup="cancelLongPress"
                @pointerleave="cancelLongPress"
                @pointercancel="cancelLongPress"
                @click="handleChatClick(chat.id)"
              >
                <EntityAvatar
                  :id="chat.id"
                  entity="other"
                  entity-type="chat"
                  :file-id="chat.avatarFileId"
                  :name="chat.name"
                  size="md"
                  class="shrink-0"
                />

                <div class="min-w-0 flex flex-1 flex-col gap-0.5">
                  <div class="flex items-center justify-between gap-2">
                    <span class="truncate text-[13.5px] text-[var(--fg-primary)] font-medium leading-tight">
                      {{ chat.name }}
                    </span>
                    <span
                      v-if="chat.lastMessageDate"
                      class="shrink-0 text-[11px] text-[var(--fg-quaternary)] leading-none tabular-nums"
                    >
                      {{ formatChatTimestamp(chat.lastMessageDate) }}
                    </span>
                  </div>

                  <div class="flex items-center justify-between gap-2">
                    <p
                      v-if="chatPreviews.get(chat.id)?.text"
                      class="min-w-0 flex-1 truncate text-[12.5px] text-[var(--fg-tertiary)] leading-snug"
                    >
                      <span
                        v-if="chatPreviews.get(chat.id)?.sender"
                        class="text-[var(--fg-secondary)] font-medium"
                      >
                        {{ chatPreviews.get(chat.id)?.sender }}:
                      </span>
                      <span>{{ chatPreviews.get(chat.id)?.text }}</span>
                    </p>
                    <span v-else class="flex-1" />

                    <div class="flex shrink-0 items-center gap-1">
                      <Badge v-if="!isSelectionMode && (chat.unreadCount ?? 0) > 0">
                        {{ chat.unreadCount! > 99 ? '99+' : chat.unreadCount }}
                      </Badge>
                      <span
                        v-else-if="isChatPinned(chat) && !isSelectionMode"
                        class="i-lucide-pin h-3 w-3 rotate-45 text-[var(--fg-quaternary)]"
                      />
                      <span
                        v-if="isSelectionMode"
                        class="h-4.5 w-4.5 inline-flex items-center justify-center border rounded-[5px] transition-colors"
                        :class="isChatInAIContext(chat.id)
                          ? 'border-[var(--accent-solid)] bg-[var(--accent-solid)] text-[var(--accent-fg)]'
                          : 'border-[var(--border-strong)] bg-[var(--surface-panel)] text-transparent'"
                      >
                        <span class="i-lucide-check h-3 w-3" />
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent class="min-w-[180px]">
              <ContextMenuItem @select="handleDesktopAddToAI(chat.id)">
                <span class="i-lucide-sparkles h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                <span>{{ t('chatList.addToAIContext') }}</span>
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>

          <!-- Touch / Mobile row -->
          <div
            v-else-if="chat"
            :key="chat.id"
            class="group mb-0.5 flex cursor-pointer select-none items-center gap-2.5 rounded-[10px] px-2.5 py-2.5 transition-colors duration-150"
            :class="[
              isRowActive(chat.id)
                ? 'bg-[var(--surface-subtle)] ring-1 ring-[var(--border-subtle)]'
                : isChatInAIContext(chat.id)
                  ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent-ring)]'
                  : 'active:bg-[var(--surface-hover)]',
            ]"
            @pointerdown="startLongPress(chat.id)"
            @pointerup="cancelLongPress"
            @pointerleave="cancelLongPress"
            @pointercancel="cancelLongPress"
            @contextmenu.prevent
            @click="handleChatClick(chat.id)"
          >
            <EntityAvatar
              :id="chat.id"
              entity="other"
              entity-type="chat"
              :file-id="chat.avatarFileId"
              :name="chat.name"
              size="md"
              class="shrink-0"
            />

            <div class="min-w-0 flex flex-1 flex-col gap-0.5">
              <div class="flex items-center justify-between gap-2">
                <span class="truncate text-[14px] text-[var(--fg-primary)] font-medium leading-tight">
                  {{ chat.name }}
                </span>
                <span
                  v-if="chat.lastMessageDate"
                  class="shrink-0 text-[11px] text-[var(--fg-quaternary)] leading-none tabular-nums"
                >
                  {{ formatChatTimestamp(chat.lastMessageDate) }}
                </span>
              </div>

              <div class="flex items-center justify-between gap-2">
                <p
                  v-if="chatPreviews.get(chat.id)?.text"
                  class="min-w-0 flex-1 truncate text-[12.5px] text-[var(--fg-tertiary)] leading-snug"
                >
                  <span
                    v-if="chatPreviews.get(chat.id)?.sender"
                    class="text-[var(--fg-secondary)] font-medium"
                  >
                    {{ chatPreviews.get(chat.id)?.sender }}:
                  </span>
                  <span>{{ chatPreviews.get(chat.id)?.text }}</span>
                </p>
                <span v-else class="flex-1" />

                <div class="flex shrink-0 items-center gap-1">
                  <Badge v-if="!isSelectionMode && (chat.unreadCount ?? 0) > 0">
                    {{ chat.unreadCount! > 99 ? '99+' : chat.unreadCount }}
                  </Badge>
                  <span
                    v-else-if="isChatPinned(chat) && !isSelectionMode"
                    class="i-lucide-pin h-3 w-3 rotate-45 text-[var(--fg-quaternary)]"
                  />
                  <span
                    v-if="isSelectionMode"
                    class="h-4.5 w-4.5 inline-flex items-center justify-center border rounded-[5px] transition-colors"
                    :class="isChatInAIContext(chat.id)
                      ? 'border-[var(--accent-solid)] bg-[var(--accent-solid)] text-[var(--accent-fg)]'
                      : 'border-[var(--border-strong)] bg-[var(--surface-panel)] text-transparent'"
                  >
                    <span class="i-lucide-check h-3 w-3" />
                  </span>
                </div>
              </div>
            </div>
          </div>
        </template>
      </VList>

      <Empty
        v-else
        icon="i-lucide-message-square-off"
        :title="t('chatList.noChatsFound')"
        compact
        class="h-full"
      />
    </div>

    <!-- Compact AI Context Action Bar (docked neatly inside chat pane when active) -->
    <div
      v-if="isSelectionMode || aiContextCount > 0"
      class="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-2.5"
    >
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0 flex items-center gap-2">
          <span class="h-6.5 w-6.5 inline-flex shrink-0 items-center justify-center rounded-[7px] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]">
            <span class="i-lucide-sparkles h-3.5 w-3.5" />
          </span>
          <span class="truncate text-xs text-[var(--fg-primary)] font-medium">
            {{ t('chatList.selectedChats', { count: aiContextCount }) }}
          </span>
        </div>

        <div class="flex shrink-0 items-center gap-1">
          <Button size="sm" variant="ghost" @click="clearAIContextChats">
            {{ t('common.cancel') }}
          </Button>
          <Button
            size="sm"
            variant="primary"
            icon="i-lucide-sparkles"
            :disabled="aiContextCount === 0"
            @click="openAIChatWithSelectedChats"
          >
            {{ t('aiChat.aiChat') }}
          </Button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.chat-list {
  -ms-overflow-style: none;
  scrollbar-width: none;
}

.chat-list::-webkit-scrollbar,
.chat-list :deep(div::-webkit-scrollbar) {
  display: none;
}
</style>
