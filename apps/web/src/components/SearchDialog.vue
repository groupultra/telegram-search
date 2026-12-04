<script setup lang="ts">
import type { DialogType } from '@tg-search/core/types'

import { useChatStore } from '@tg-search/client'
import { onKeyStroke, useDebounce, useMediaQuery } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import MessageList from './messages/MessageList.vue'
import PhotoSearchResults from './PhotoSearchResults.vue'

import { useSearchDialogResults } from '../composables/use-search-dialog-results'
import { useSearchDialogState } from '../composables/use-search-dialog-state'
import {
  createSearchChatTypeFilters,
  createSearchDialogCommands,
  createSearchModes,
  filterSearchDialogCommands,
  matchesSearchChatTypeFilter,
} from '../utils/search-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/DropdownMenu'
import { Empty } from './ui/Empty'
import { Segmented } from './ui/Segmented'

const props = defineProps<{
  chatId?: string
}>()

const { t } = useI18n()
const router = useRouter()
const isMobile = useMediaQuery('(max-width: 767px)')
const chatStore = useChatStore()

const isOpen = defineModel<boolean>('open', { required: true })
const inputRef = ref<HTMLInputElement | null>(null)

const cacheKey = computed(() => props.chatId ? `chat:${props.chatId}` : 'global')
const hasCurrentChatScope = computed(() => !!props.chatId)

const {
  activeMode,
  chatTypeFilter,
  keyword,
  searchScope,
} = useSearchDialogState(cacheKey, hasCurrentChatScope)
const keywordDebounced = useDebounce(keyword, 1000)

const OPEN_AI_CHAT_EVENT = 'tg-search:open-ai-chat'

const activeModeMeta = computed(() => createSearchModes(t))
const chatTypeFilterMeta = computed(() => createSearchChatTypeFilters(t))
const activeChatTypeFilterMeta = computed(() => {
  return chatTypeFilterMeta.value.find(item => item.key === chatTypeFilter.value)
    ?? chatTypeFilterMeta.value[0]
})
const hasCustomChatTypeFilter = computed(() => chatTypeFilter.value !== 'all')

const scopeOptions = computed(() => [
  { value: 'current' as const, label: t('searchDialog.scopeCurrent'), icon: 'i-lucide-message-circle' },
  { value: 'all' as const, label: t('searchDialog.scopeAll'), icon: 'i-lucide-globe' },
])

const scopedCommandChatIds = computed(() => {
  return (searchScope.value === 'current' && props.chatId)
    ? [Number.parseInt(props.chatId, 10)]
    : []
})

const commandItems = computed(() => {
  return createSearchDialogCommands({
    t,
    scopedChatIds: scopedCommandChatIds.value,
    onClose: () => {
      isOpen.value = false
    },
    onOpenAIChat: (chatIds) => {
      window.dispatchEvent(new CustomEvent(OPEN_AI_CHAT_EVENT, {
        detail: { chatIds },
      }))
    },
    onOpenChats: () => {
      void router.push('/chats')
    },
    onOpenSettings: () => {
      void router.push('/settings')
    },
    onOpenSync: () => {
      void router.push('/sync')
    },
  })
})

const filteredCommandItems = computed(() => {
  return filterSearchDialogCommands(commandItems.value, keywordDebounced.value)
})

function resolveMessageDialogType(message: { inChatType?: DialogType, chatId: string }): DialogType | undefined {
  return message.inChatType ?? chatStore.getChat(message.chatId)?.type
}

function resolvePhotoDialogType(photo: { chatId?: string, chatType?: DialogType }): DialogType | undefined {
  if (photo.chatType) {
    return photo.chatType
  }
  if (!photo.chatId) {
    return undefined
  }
  return chatStore.getChat(photo.chatId)?.type
}

function selectChatTypeFilter(nextFilter: typeof chatTypeFilter.value) {
  chatTypeFilter.value = nextFilter
}

const scopedChatId = computed(() => {
  if (searchScope.value !== 'current') {
    return undefined
  }
  return props.chatId
})

const {
  hasResults,
  isLoading,
  isLoadingMoreMessages,
  isLoadingMorePhotos,
  loadMoreMessages,
  loadMorePhotos,
  messagesHasMore,
  photoResult,
  photosHasMore,
  searchResult,
  shouldRunSearch,
  showMessagesPanel,
  showPhotosPanel,
} = useSearchDialogResults({
  activeMode,
  keyword,
  keywordDebounced,
  scopedChatId,
})

const filteredMessages = computed(() => {
  return searchResult.value.filter(message =>
    matchesSearchChatTypeFilter(chatTypeFilter.value, resolveMessageDialogType(message)),
  )
})

const filteredPhotos = computed(() => {
  return photoResult.value.filter(photo =>
    matchesSearchChatTypeFilter(chatTypeFilter.value, resolvePhotoDialogType(photo)),
  )
})

const hasFilteredResults = computed(() => {
  return filteredMessages.value.length > 0 || filteredPhotos.value.length > 0
})

const isAutoLoadingForFilter = computed(() => {
  if (!hasCustomChatTypeFilter.value || hasFilteredResults.value) {
    return false
  }
  return isLoadingMoreMessages.value && messagesHasMore.value
})

watch([filteredMessages, messagesHasMore, isLoadingMoreMessages], () => {
  if (isLoading.value || !hasCustomChatTypeFilter.value) {
    return
  }

  if (showMessagesPanel.value && filteredMessages.value.length === 0 && messagesHasMore.value && !isLoadingMoreMessages.value) {
    loadMoreMessages().catch(() => {})
  }
})

onKeyStroke('Escape', () => {
  if (isOpen.value) {
    isOpen.value = false
  }
})

watch(isOpen, (open) => {
  if (open) {
    requestAnimationFrame(() => {
      inputRef.value?.focus()
    })
  }
})
</script>

<template>
  <Teleport to="body">
    <!-- Backdrop -->
    <Transition
      enter-active-class="transition-opacity duration-180 ease-out"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition-opacity duration-140 ease-in"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-show="isOpen"
        class="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]"
        @click="isOpen = false"
      />
    </Transition>

    <!-- Command Palette Panel (always mounted with v-show to preserve scroll retention) -->
    <div
      v-show="isOpen"
      class="fixed z-50"
      :class="isMobile
        ? 'bottom-0 left-0 right-0 h-[85dvh] max-h-[85dvh]'
        : 'left-1/2 top-[11vh] max-h-[74vh] max-w-[660px] w-[calc(100%-2rem)] -translate-x-1/2'"
      role="dialog"
      aria-modal="true"
    >
      <div
        class="h-full min-h-0 flex flex-col overflow-hidden border border-[var(--border-default)] bg-[var(--surface-elevated)] text-[var(--fg-primary)] shadow-[var(--shadow-overlay)] outline-none"
        :class="isMobile ? 'rounded-t-[18px] border-b-0' : 'rounded-[16px] max-h-[74vh]'"
      >
        <div v-if="isMobile" class="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[var(--border-strong)]" />

        <!-- Top Input Row -->
        <div class="flex shrink-0 items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <span class="i-lucide-search h-4.5 w-4.5 shrink-0 text-[var(--fg-tertiary)]" />
          <input
            ref="inputRef"
            v-model="keyword"
            type="text"
            class="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)] focus-visible:outline-none"
            :placeholder="t('searchDialog.searchMessages')"
          >

          <button
            v-if="keyword"
            type="button"
            class="h-6 w-6 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
            @click="keyword = ''"
          >
            <span class="i-lucide-x h-3.5 w-3.5" />
          </button>

          <Segmented
            v-if="hasCurrentChatScope && !isMobile"
            v-model="searchScope"
            :options="scopeOptions"
            size="sm"
          />

          <kbd
            v-if="!isMobile"
            class="shrink-0 border border-[var(--border-default)] rounded-[5px] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--fg-tertiary)] font-mono"
          >
            ESC
          </kbd>
        </div>

        <!-- Filter & Mode Bar -->
        <div class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)]/50 px-3.5 py-2">
          <div class="no-scrollbar min-w-0 flex items-center gap-1 overflow-x-auto">
            <button
              v-for="mode in activeModeMeta"
              :key="mode.key"
              type="button"
              class="h-7 inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-xs font-medium transition-colors"
              :class="activeMode === mode.key
                ? 'bg-[var(--surface-panel)] text-[var(--fg-primary)] shadow-[var(--shadow-xs)] ring-1 ring-[var(--border-subtle)]'
                : 'text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'"
              @click="activeMode = mode.key"
            >
              <span :class="mode.icon" class="h-3.5 w-3.5" />
              <span>{{ mode.label }}</span>
            </button>
          </div>

          <div class="flex items-center gap-1.5">
            <Segmented
              v-if="hasCurrentChatScope && isMobile"
              v-model="searchScope"
              :options="scopeOptions"
              size="sm"
            />

            <DropdownMenu v-if="activeMode !== 'commands'">
              <DropdownMenuTrigger as-child>
                <button
                  type="button"
                  class="h-7 inline-flex shrink-0 cursor-pointer items-center gap-1.5 border rounded-[7px] px-2.5 text-xs font-medium transition-colors"
                  :class="hasCustomChatTypeFilter
                    ? 'border-[var(--accent-solid)] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                    : 'border-[var(--border-default)] bg-[var(--surface-panel)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'"
                >
                  <span class="i-lucide-filter h-3 w-3" />
                  <span>{{ activeChatTypeFilterMeta?.label }}</span>
                  <span class="i-lucide-chevron-down h-3 w-3 opacity-60" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" class="w-48">
                <DropdownMenuLabel>
                  {{ t('searchDialog.filters') }}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  v-for="chatType in chatTypeFilterMeta"
                  :key="chatType.key"
                  class="justify-between"
                  @select="selectChatTypeFilter(chatType.key)"
                >
                  <span class="flex items-center gap-2">
                    <span :class="chatType.icon" class="h-3.5 w-3.5 text-[var(--fg-tertiary)]" />
                    <span>{{ chatType.label }}</span>
                  </span>
                  <span
                    v-if="chatTypeFilter === chatType.key"
                    class="i-lucide-check h-3.5 w-3.5 text-[var(--accent-soft-fg)]"
                  />
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <!-- Body -->
        <div class="min-h-0 flex-1 overflow-y-auto">
          <!-- Commands Tab -->
          <div v-if="activeMode === 'commands'" class="p-3">
            <p class="mb-2 px-2 text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.06em] uppercase">
              {{ t('searchDialog.quickActions') }}
            </p>
            <div v-if="filteredCommandItems.length > 0" class="space-y-1">
              <button
                v-for="item in filteredCommandItems"
                :key="item.id"
                type="button"
                class="group w-full flex cursor-pointer items-center gap-3 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--surface-hover)]"
                @click="item.action()"
              >
                <span class="h-8 w-8 flex shrink-0 items-center justify-center border border-[var(--border-subtle)] rounded-[8px] bg-[var(--surface-subtle)] text-[var(--fg-secondary)] group-hover:text-[var(--fg-primary)]">
                  <span :class="item.icon" class="h-4 w-4" />
                </span>
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[13.5px] text-[var(--fg-primary)] font-medium">
                    {{ item.title }}
                  </p>
                  <p class="truncate text-xs text-[var(--fg-tertiary)]">
                    {{ item.description }}
                  </p>
                </div>
                <span class="i-lucide-corner-down-left h-3.5 w-3.5 text-[var(--fg-quaternary)] opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            </div>
            <Empty
              v-else
              icon="i-lucide-terminal"
              :title="t('searchDialog.noCommands')"
              compact
            />
          </div>

          <!-- Active Search Results -->
          <div v-else-if="shouldRunSearch" class="h-full">
            <div v-if="isLoading || isAutoLoadingForFilter" class="flex flex-col items-center justify-center gap-2.5 py-14 text-[var(--fg-tertiary)]">
              <span class="i-lucide-loader-2 h-5 w-5 animate-spin text-[var(--accent-soft-fg)]" />
              <span class="text-xs font-medium">{{ t('searchDialog.searching') }}</span>
            </div>

            <template v-else-if="hasFilteredResults">
              <div v-if="showMessagesPanel && filteredMessages.length > 0">
                <div
                  v-if="activeMode === 'all'"
                  class="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)]/90 px-4 py-1.5 text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.05em] uppercase backdrop-blur"
                >
                  {{ t('searchDialog.messages') }} ({{ filteredMessages.length }}{{ messagesHasMore ? '+' : '' }})
                </div>
                <MessageList
                  :messages="filteredMessages"
                  :keyword="keyword"
                  :has-more="messagesHasMore"
                  :is-loading-more="isLoadingMoreMessages"
                  @load-more="loadMoreMessages"
                  @navigate="isOpen = false"
                />
              </div>

              <div v-if="showPhotosPanel && filteredPhotos.length > 0">
                <div
                  v-if="activeMode === 'all'"
                  class="sticky top-0 z-10 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)]/90 px-4 py-1.5 text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.05em] uppercase backdrop-blur"
                >
                  {{ t('searchDialog.photos') }} ({{ filteredPhotos.length }}{{ photosHasMore ? '+' : '' }})
                </div>
                <PhotoSearchResults
                  :photos="filteredPhotos"
                  :has-more="photosHasMore"
                  :is-loading-more="isLoadingMorePhotos"
                  @load-more="loadMorePhotos"
                  @navigate="isOpen = false"
                />
              </div>
            </template>

            <Empty
              v-else-if="hasResults && hasCustomChatTypeFilter"
              icon="i-lucide-filter-x"
              :title="t('searchDialog.noFilteredResults')"
              compact
            />

            <Empty
              v-else
              icon="i-lucide-search-x"
              :title="t('searchDialog.noResults')"
              compact
            />
          </div>

          <!-- Initial State: Raycast-style Quick Actions (no empty dead void) -->
          <div v-else class="p-3 space-y-3">
            <div class="flex items-center justify-between px-2 pt-1">
              <p class="text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.06em] uppercase">
                {{ t('searchDialog.quickActions') }}
              </p>
              <span class="text-xs text-[var(--fg-quaternary)]">
                {{ t('searchDialog.searchDescription') }}
              </span>
            </div>

            <div class="space-y-1">
              <button
                v-for="item in commandItems"
                :key="item.id"
                type="button"
                class="group w-full flex cursor-pointer items-center gap-3 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--surface-hover)]"
                @click="item.action()"
              >
                <span class="h-8 w-8 flex shrink-0 items-center justify-center border border-[var(--border-subtle)] rounded-[8px] bg-[var(--surface-subtle)] text-[var(--fg-secondary)] group-hover:text-[var(--fg-primary)]">
                  <span :class="item.icon" class="h-4 w-4" />
                </span>
                <div class="min-w-0 flex-1">
                  <p class="truncate text-[13.5px] text-[var(--fg-primary)] font-medium">
                    {{ item.title }}
                  </p>
                  <p class="truncate text-xs text-[var(--fg-tertiary)]">
                    {{ item.description }}
                  </p>
                </div>
                <span class="i-lucide-arrow-right h-3.5 w-3.5 text-[var(--fg-quaternary)] opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            </div>
          </div>
        </div>

        <!-- Subtle Command Palette Footer -->
        <div
          v-if="!isMobile"
          class="h-9 flex shrink-0 items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)]/40 px-4 text-[11px] text-[var(--fg-tertiary)]"
        >
          <span>{{ t('searchDialog.startTyping') }}</span>
          <div class="flex items-center gap-3">
            <span class="inline-flex items-center gap-1">
              <kbd class="border border-[var(--border-default)] rounded bg-[var(--surface-panel)] px-1 text-[10px] font-mono">↵</kbd>
              {{ t('settings.open') }}
            </span>
            <span class="inline-flex items-center gap-1">
              <kbd class="border border-[var(--border-default)] rounded bg-[var(--surface-panel)] px-1 text-[10px] font-mono">Esc</kbd>
              {{ t('settings.close') }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
