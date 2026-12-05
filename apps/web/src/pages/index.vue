<script setup lang="ts">
import type { CoreRetrievalMessages } from '@tg-search/core/types'

import type { SearchSelectionTarget } from '../components/home/SearchResultsStream.vue'
import type { HomeMode } from '../components/home/UnifiedOmnibox.vue'
import type { SearchMode } from '../utils/search-dialog'

import { useAIChatStore, useChatStore } from '@tg-search/client'
import { useDebounce } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import EntityAvatar from '../components/avatar/EntityAvatar.vue'
import ConversationReader from '../components/ConversationReader.vue'
import ArchiveStatusStrip from '../components/home/ArchiveStatusStrip.vue'
import AskAiStream from '../components/home/AskAiStream.vue'
import SearchResultsStream from '../components/home/SearchResultsStream.vue'
import UnifiedOmnibox from '../components/home/UnifiedOmnibox.vue'
import AccountSwitcher from '../components/layout/AccountSwitcher.vue'
import LeftNavLine from '../components/layout/LeftNavLine.vue'

import { BrandMark } from '../components/ui/BrandMark'
import { Button } from '../components/ui/Button'
import { Separator } from '../components/ui/Separator'
import { useSearchDialogResults } from '../composables/use-search-dialog-results'
import { useArchiveStatusStore } from '../stores/archive-status'
import { formatShortTime } from '../utils/format-short-time'

const { t, locale } = useI18n()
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
const activeTarget = ref<SearchSelectionTarget | null>(null)
const activeAiSources = ref<CoreRetrievalMessages[]>([])
const hasStartedAsk = ref(false)
const mobileContextOpen = ref(false)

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

// In Ask mode, show the first question inside the top search input so it isn't duplicated
const displayedQuery = computed({
  get: () => {
    if (mode.value === 'ask' && !query.value && aiMessages.value.length > 0) {
      const firstUser = aiMessages.value.find(m => m.role === 'user')
      if (firstUser)
        return firstUser.content
    }
    return query.value
  },
  set: (v: string) => {
    query.value = v
  },
})

// Citation number map (platformMessageId -> 1-based index) for hanging gutter markers in Right Folio
const activeCitationMap = computed<Record<string, number>>(() => {
  if (mode.value !== 'ask' || !activeTarget.value)
    return {}
  const map: Record<string, number> = {}
  activeAiSources.value.forEach((src, idx) => {
    if (String(src.chatId) === activeTarget.value?.chatId) {
      map[String(src.platformMessageId)] = idx + 1
    }
  })
  return map
})

const recentChats = computed(() => chats.value.slice(0, 5))

// Zero-click context: auto-select first search result immediately when results arrive
watch(filteredMessages, (list) => {
  if (mode.value === 'ask')
    return
  if (list.length > 0) {
    const stillValid = activeTarget.value && list.some(
      m => String(m.chatId) === activeTarget.value?.chatId && String(m.platformMessageId) === activeTarget.value?.messageId,
    )
    if (!stillValid) {
      const first = list[0]
      activeTarget.value = {
        chatId: String(first.chatId),
        messageId: String(first.platformMessageId),
        messageUuid: first.uuid,
        chatName: first.chatName ?? undefined,
      }
    }
  }
}, { immediate: true })

// Zero-click context for Ask AI: auto-select first source citation when sources arrive
function handleSourcesUpdated(sources: CoreRetrievalMessages[]) {
  activeAiSources.value = sources
  if (mode.value !== 'ask' || sources.length === 0)
    return
  const stillValid = activeTarget.value && sources.some(
    s => String(s.chatId) === activeTarget.value?.chatId && String(s.platformMessageId) === activeTarget.value?.messageId,
  )
  if (!stillValid) {
    const first = sources[0]
    activeTarget.value = {
      chatId: String(first.chatId),
      messageId: String(first.platformMessageId),
      messageUuid: first.uuid,
      chatName: first.chatName ?? undefined,
    }
  }
}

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
  if (qMode === 'all' || qMode === 'messages' || qMode === 'photos' || qMode === 'ask')
    mode.value = qMode

  const qText = typeof route.query.q === 'string' ? route.query.q : ''
  if (qText)
    query.value = qText

  const qChats = parseChatIdsParam(route.query.chatIds)
  if (qChats.length > 0)
    selectedChatIds.value = qChats
}

watch(() => route.query, syncFromRouteQuery, { immediate: true })

async function handleSubmit() {
  const trimmed = query.value.trim()
  if (!trimmed)
    return

  if (mode.value === 'ask') {
    aiChatStore.clearChat()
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
  aiChatStore.clearChat()
  hasStartedAsk.value = true
  await nextTick()
  await askStreamRef.value?.ask(currentQuery)
}

function handleClear() {
  query.value = ''
  activeTarget.value = null
  activeAiSources.value = []
  mobileContextOpen.value = false
  hasStartedAsk.value = false
  if (mode.value === 'ask') {
    aiChatStore.clearChat()
    mode.value = 'all'
  }
  void nextTick(() => omniboxRef.value?.focus())
}

function handleSelectTarget(target: SearchSelectionTarget) {
  activeTarget.value = target
  mobileContextOpen.value = true
}

function openChat(chatId: number) {
  void router.push(`/chat/${chatId}`)
}

function triggerQuickAsk(promptText: string) {
  mode.value = 'ask'
  query.value = promptText
  void nextTick(() => {
    void askStreamRef.value?.ask(promptText)
  })
}

function triggerQuickPhotos() {
  mode.value = 'photos'
  omniboxRef.value?.focus()
}

function formatRecentDate(date?: Date | string | number) {
  return formatShortTime(date, { locale: locale.value, yesterdayLabel: t('nav.yesterday') })
}

function onKeydown(event: KeyboardEvent) {
  const tag = (event.target as HTMLElement | null)?.tagName
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA'

  if (event.key === '/' && !isTyping) {
    event.preventDefault()
    omniboxRef.value?.focus()
    return
  }

  if (event.key === 'Escape') {
    if (mobileContextOpen.value) {
      mobileContextOpen.value = false
      return
    }
    if (isActiveView.value) {
      event.preventDefault()
      handleClear()
    }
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
  <!-- FOLIO GEOMETRY (50/50 split: 720 | 720 at 1440px, warm paper left + warm linen right) -->
  <div class="grid grid-cols-1 h-full overflow-hidden bg-[var(--surface-panel)] md:grid-cols-2">
    <!-- LEFT FOLIO (720px, crisp white + subtle sky glow, hugs seam on >1440px) -->
    <div
      class="min-h-0 flex flex-col overflow-hidden bg-[var(--surface-panel)]"
      style="background-image: var(--ambient-glow)"
    >
      <div class="ml-auto h-full max-w-[720px] min-h-0 w-full flex flex-col overflow-hidden">
        <!-- Mobile-only compact brand + multi-account switcher bar -->
        <div class="h-14 flex shrink-0 items-center justify-between px-5 md:hidden">
          <BrandMark size="sm" />
          <AccountSwitcher compact />
        </div>

        <!-- Fixed left-column navigation (x=32 logo, x=96 text, right-aligned account switcher) -->
        <LeftNavLine />

        <!-- Omnibox shifts smoothly from balanced idle height to top active dock -->
        <div :class="isActiveView ? 'pt-2' : 'pt-8 md:pt-[116px]'">
          <UnifiedOmnibox
            ref="omniboxRef"
            v-model="displayedQuery"
            v-model:mode="mode"
            v-model:selected-chat-ids="selectedChatIds"
            :chats="chats"
            :active="isActiveView"
            :loading="isOmniboxLoading"
            @submit="handleSubmit"
            @clear="handleClear"
          />
        </div>

        <!-- IDLE LEFT: Recent chats + Quick start actions + mobile inline dashboard -->
        <div
          v-if="!isActiveView"
          class="min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-8 md:pl-[96px] md:pr-[64px]"
        >
          <div v-if="recentChats.length > 0" class="space-y-1">
            <p class="pb-1.5 text-[12px] text-[var(--fg-tertiary)] font-medium">
              {{ t('home.recentChats') }}
            </p>
            <button
              v-for="chat in recentChats"
              :key="chat.id"
              type="button"
              class="w-full flex cursor-pointer items-center justify-between gap-3 rounded-[8px] px-2 py-2 text-left transition-colors -mx-2 hover:bg-[var(--surface-subtle)]"
              @click="openChat(chat.id)"
            >
              <div class="min-w-0 flex items-center gap-2.5">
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
                <span class="truncate text-[14.5px] text-[var(--fg-primary)]">
                  {{ chat.name }}
                </span>
              </div>
              <span class="shrink-0 text-[12px] text-[var(--fg-quaternary)] tabular-nums">
                {{ formatRecentDate(chat.lastMessageDate) }}
              </span>
            </button>
          </div>

          <!-- Quick start actions -->
          <div class="mt-8 space-y-2.5">
            <Separator />
            <p class="pt-3 text-[12px] text-[var(--fg-tertiary)] font-medium">
              {{ t('home.quickPrompts') }}
            </p>
            <div class="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="gap-1.5"
                @click="triggerQuickAsk(t('home.promptRecentSummary'))"
              >
                <span class="i-lucide-sparkles h-3.5 w-3.5 shrink-0 text-[var(--accent-soft-fg)]" />
                <span>{{ t('home.promptRecentSummary') }}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="gap-1.5"
                @click="triggerQuickAsk(t('home.promptDecisions'))"
              >
                <span class="i-lucide-list-checks h-3.5 w-3.5 shrink-0 text-[var(--status-info-fg)]" />
                <span>{{ t('home.promptDecisions') }}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="gap-1.5"
                @click="triggerQuickPhotos"
              >
                <span class="i-lucide-image h-3.5 w-3.5 shrink-0 text-[var(--status-success-fg)]" />
                <span>{{ t('home.promptPhotos') }}</span>
              </Button>
            </div>
          </div>

          <!-- Mobile-only archive dashboard underneath recent chats -->
          <div class="mt-10 border-t border-[var(--border-subtle)] pt-8 md:hidden">
            <ArchiveStatusStrip />
          </div>
        </div>

        <!-- ACTIVE LEFT: Search Results or Ask AI Stream -->
        <template v-else>
          <AskAiStream
            v-if="mode === 'ask'"
            ref="askStreamRef"
            :selected-chat-ids="selectedChatIds"
            :active-target="activeTarget"
            @select-target="handleSelectTarget"
            @sources-updated="handleSourcesUpdated"
          />

          <div v-else class="min-h-0 flex-1 overflow-y-auto">
            <SearchResultsStream
              :keyword="query"
              :mode="mode"
              :messages="filteredMessages"
              :photos="filteredPhotos"
              :is-loading="isSearchLoading"
              :is-loading-more-messages="isLoadingMoreMessages"
              :is-loading-more-photos="isLoadingMorePhotos"
              :messages-has-more="messagesHasMore"
              :photos-has-more="photosHasMore"
              :active-target="activeTarget"
              @select-target="handleSelectTarget"
              @escalate-to-ai="handleEscalateToAi"
              @load-more-messages="loadMoreMessages"
              @load-more-photos="loadMorePhotos"
            />
          </div>
        </template>
      </div>
    </div>

    <!-- RIGHT FOLIO (720px, warm linen study pane, starts at y=0 full height, hugs seam on >1440px) -->
    <div
      class="min-h-0 flex-col overflow-hidden bg-[var(--surface-canvas)] md:border-l md:border-[var(--border-subtle)]"
      :class="mobileContextOpen && activeTarget ? 'fixed inset-0 z-30 flex md:static' : 'hidden md:flex'"
    >
      <div class="mr-auto h-full max-w-[720px] min-h-0 w-full flex flex-col overflow-hidden">
        <!-- IDLE RIGHT: Card-free shadcn Archive Dashboard (KPIs, 52w heatmap, coverage, attention) -->
        <div
          v-if="!isActiveView"
          class="flex-1 overflow-y-auto px-8 pb-12 pt-[56px] md:px-[56px]"
        >
          <ArchiveStatusStrip />
        </div>

        <!-- ACTIVE RIGHT: Unified Conversation Reader (zero-click context!) -->
        <ConversationReader
          v-else-if="activeTarget"
          :chat-id="activeTarget.chatId"
          :target-message-id="activeTarget.messageId"
          :target-message-uuid="activeTarget.messageUuid"
          :chat-name-fallback="activeTarget.chatName"
          :citation-map="activeCitationMap"
          show-chat-link-header
          class="min-h-0 flex-1"
          @close-mobile="mobileContextOpen = false"
        />

        <div
          v-else
          class="flex flex-1 items-center justify-center px-[40px] text-[13px] text-[var(--fg-quaternary)]"
        >
          {{ isOmniboxLoading ? t('common.loading') : '' }}
        </div>
      </div>
    </div>
  </div>
</template>
