<script setup lang="ts">
import type { ContextTarget } from '../components/home/ContextReaderPane.vue'
import type { HomeMode } from '../components/home/UnifiedOmnibox.vue'
import type { SearchMode } from '../utils/search-dialog'

import { useAIChatStore, useChatStore } from '@tg-search/client'
import { useDebounce } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import ArchiveStatusStrip from '../components/home/ArchiveStatusStrip.vue'
import AskAiStream from '../components/home/AskAiStream.vue'
import ContextReaderPane from '../components/home/ContextReaderPane.vue'
import SearchResultsStream from '../components/home/SearchResultsStream.vue'
import UnifiedOmnibox from '../components/home/UnifiedOmnibox.vue'
import MinimalNav from '../components/layout/MinimalNav.vue'

import { useSearchDialogResults } from '../composables/use-search-dialog-results'
import { useArchiveStatusStore } from '../stores/archive-status'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const chatStore = useChatStore()
const aiChatStore = useAIChatStore()
const archiveStatus = useArchiveStatusStore()

const { chats } = storeToRefs(chatStore)
const { messages: aiMessages, isLoading: isAiLoading } = storeToRefs(aiChatStore)

const omniboxRef = ref<InstanceType<typeof UnifiedOmnibox> | null>(null)
const askStreamRef = ref<InstanceType<typeof AskAiStream> | null>(null)

const query = ref('')
const mode = ref<HomeMode>('all')
const selectedChatIds = ref<number[]>([])
const activeContext = ref<ContextTarget | null>(null)
const hasStartedAsk = ref(false)

const searchMode = computed<SearchMode>(() => {
  if (mode.value === 'messages' || mode.value === 'photos')
    return mode.value
  if (mode.value === 'ask')
    return 'commands'
  return 'all'
})

const singleScopedChatId = computed<string | undefined>(() =>
  selectedChatIds.value.length === 1 ? String(selectedChatIds.value[0]) : undefined,
)

const queryDebounced = useDebounce(query, 280)

const {
  isLoading: isSearchLoading,
  isLoadingMoreMessages,
  isLoadingMorePhotos,
  messagesHasMore,
  photosHasMore,
  photoResult,
  searchResult,
  loadMoreMessages,
  loadMorePhotos,
} = useSearchDialogResults({
  activeMode: searchMode,
  keyword: query,
  keywordDebounced: queryDebounced,
  scopedChatId: singleScopedChatId,
})

const filteredMessages = computed(() => {
  if (selectedChatIds.value.length <= 1)
    return searchResult.value
  const allowed = new Set(selectedChatIds.value.map(String))
  return searchResult.value.filter(msg => allowed.has(String(msg.chatId)))
})

const filteredPhotos = computed(() => {
  if (selectedChatIds.value.length <= 1)
    return photoResult.value
  const allowed = new Set(selectedChatIds.value.map(String))
  return photoResult.value.filter(photo => photo.chatId && allowed.has(String(photo.chatId)))
})

const isActiveView = computed(() => {
  if (mode.value === 'ask')
    return hasStartedAsk.value || aiMessages.value.length > 0 || isAiLoading.value
  return query.value.trim().length > 0 || filteredMessages.value.length > 0 || filteredPhotos.value.length > 0
})

const isOmniboxLoading = computed(() =>
  mode.value === 'ask' ? isAiLoading.value : isSearchLoading.value,
)

function parseChatIdsParam(raw: unknown): number[] {
  const str = Array.isArray(raw) ? raw.join(',') : (typeof raw === 'string' ? raw : '')
  if (!str)
    return []
  return Array.from(new Set(
    str
      .split(',')
      .map(s => Number.parseInt(s.trim(), 10))
      .filter(n => Number.isFinite(n) && n > 0),
  ))
}

function syncFromRouteQuery() {
  const qMode = route.query.mode
  if (qMode === 'all' || qMode === 'messages' || qMode === 'photos' || qMode === 'ask') {
    mode.value = qMode
  }

  const qText = typeof route.query.q === 'string' ? route.query.q : ''
  if (qText) {
    query.value = qText
  }

  const qChats = parseChatIdsParam(route.query.chatIds)
  if (qChats.length > 0) {
    selectedChatIds.value = qChats
  }
}

watch(() => route.query, syncFromRouteQuery, { immediate: true })

async function handleSubmit() {
  const trimmed = query.value.trim()
  if (!trimmed)
    return

  if (mode.value === 'ask') {
    query.value = ''
    hasStartedAsk.value = true
    await nextTick()
    await askStreamRef.value?.ask(trimmed)
  }
}

async function handleEscalateToAi() {
  const currentQuery = query.value.trim()
  mode.value = 'ask'
  if (!currentQuery)
    return
  query.value = ''
  hasStartedAsk.value = true
  await nextTick()
  await askStreamRef.value?.ask(currentQuery)
}

function handleClear() {
  query.value = ''
  activeContext.value = null
  hasStartedAsk.value = false
  if (mode.value === 'ask') {
    aiChatStore.clearChat()
    mode.value = 'all'
  }
  void nextTick(() => omniboxRef.value?.focus())
}

function handleScopeChat(chatId: number) {
  selectedChatIds.value = [chatId]
  void nextTick(() => omniboxRef.value?.focus())
}

function handleOpenChat(chatId: number) {
  void router.push(`/chat/${chatId}`)
}

function handleSelectContext(target: ContextTarget) {
  activeContext.value = target
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && activeContext.value) {
    event.preventDefault()
    activeContext.value = null
  }
}

onMounted(() => {
  void archiveStatus.fetchHealth()
  void archiveStatus.fetchStats(false)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="h-full flex flex-col overflow-hidden bg-[var(--surface-panel)]">
    <!-- Whisper-quiet borderless top navigation -->
    <MinimalNav>
      <template v-if="isActiveView" #right>
        <button
          type="button"
          class="cursor-pointer rounded-[7px] px-2 py-1 text-xs text-[var(--fg-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
          @click="handleClear"
        >
          {{ t('home.clearSession') }}
        </button>
      </template>
    </MinimalNav>

    <!-- IDLE STATE: Serene centered Memory & Search Canvas -->
    <div
      v-if="!isActiveView"
      class="flex flex-1 flex-col items-center justify-center overflow-y-auto px-5 pb-16 pt-4 md:px-8"
    >
      <div class="max-w-[660px] w-full space-y-8">
        <div>
          <h1 class="text-[28px] text-[var(--fg-primary)] font-medium leading-tight tracking-[-0.03em] sm:text-[32px]">
            {{ t('home.headline') }}
          </h1>
        </div>

        <UnifiedOmnibox
          ref="omniboxRef"
          v-model="query"
          v-model:mode="mode"
          v-model:selected-chat-ids="selectedChatIds"
          :chats="chats"
          :loading="isOmniboxLoading"
          @submit="handleSubmit"
          @clear="handleClear"
        />

        <ArchiveStatusStrip
          @scope-chat="handleScopeChat"
          @open-chat="handleOpenChat"
        />
      </div>
    </div>

    <!-- ACTIVE STATE: Docked Omnibox + Unified Stream + Inline Slide-In Context Reader -->
    <template v-else>
      <UnifiedOmnibox
        ref="omniboxRef"
        v-model="query"
        v-model:mode="mode"
        v-model:selected-chat-ids="selectedChatIds"
        :chats="chats"
        :loading="isOmniboxLoading"
        docked
        @submit="handleSubmit"
        @clear="handleClear"
      />

      <div class="relative min-h-0 flex flex-1 overflow-hidden">
        <!-- Primary Search / Ask Stream -->
        <div class="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <AskAiStream
            v-if="mode === 'ask'"
            ref="askStreamRef"
            :selected-chat-ids="selectedChatIds"
            :active-context="activeContext"
            @select-context="handleSelectContext"
          />

          <SearchResultsStream
            v-else
            :keyword="query"
            :mode="mode"
            :messages="filteredMessages"
            :photos="filteredPhotos"
            :is-loading="isSearchLoading"
            :is-loading-more-messages="isLoadingMoreMessages"
            :is-loading-more-photos="isLoadingMorePhotos"
            :messages-has-more="messagesHasMore"
            :photos-has-more="photosHasMore"
            :active-context="activeContext"
            @select-context="handleSelectContext"
            @escalate-to-ai="handleEscalateToAi"
            @load-more-messages="loadMoreMessages"
            @load-more-photos="loadMorePhotos"
          />
        </div>

        <!-- Inline Slide-In Context Reader (anchored right beside results or AI citations) -->
        <div
          v-if="activeContext"
          class="absolute inset-0 z-20 h-full flex flex-col bg-[var(--surface-panel)] md:static lg:w-[480px] md:w-[440px] md:shrink-0"
        >
          <ContextReaderPane
            :target="activeContext"
            class="min-h-0 flex-1"
            @close="activeContext = null"
          />
        </div>
      </div>
    </template>
  </div>
</template>
