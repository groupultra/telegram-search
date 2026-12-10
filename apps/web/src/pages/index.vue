<script setup lang="ts">
import type { CoreRetrievalMessages } from '@tg-search/core/types'

import type { SearchSelectionTarget } from '../components/home/SearchResultsStream.vue'
import type { HomeMode } from '../components/home/UnifiedOmnibox.vue'
import type { SearchMode } from '../utils/search-dialog'

import { useAIChatStore, useChatStore, useSessionStore } from '@tg-search/client'
import { TransitionPresets, useDebounce, useNow, useTransition } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import EntityAvatar from '../components/avatar/EntityAvatar.vue'
import ConversationReader from '../components/ConversationReader.vue'
import ArchiveHorizon from '../components/home/ArchiveHorizon.vue'
import AskAiStream from '../components/home/AskAiStream.vue'
import SearchResultsStream from '../components/home/SearchResultsStream.vue'
import UnifiedOmnibox from '../components/home/UnifiedOmnibox.vue'
import AccountSwitcher from '../components/layout/AccountSwitcher.vue'

import { BrandMark } from '../components/ui/BrandMark'
import { useAmbientMode } from '../composables/use-ambient-mode'
import { useSearchDialogResults } from '../composables/use-search-dialog-results'
import { useArchiveStatusStore } from '../stores/archive-status'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const chatStore = useChatStore()
const aiChatStore = useAIChatStore()
const archiveStatus = useArchiveStatusStore()

const { chats } = storeToRefs(chatStore)
const { activeSession } = storeToRefs(useSessionStore())
const { effectiveTotalMessages } = storeToRefs(archiveStatus)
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

// Citation number map (platformMessageId -> 1-based index) for the citation badges on bubbles in the conversation sheet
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

const recentChats = computed(() => chats.value.slice(0, 6))

// Hero copy: a time-of-day greeting and the archive size counting up to its real value.
const now = useNow({ interval: 60_000 })
const greeting = computed(() => {
  const hour = now.value.getHours()
  const key = hour < 5 ? 'home.greetingNight' : hour < 12 ? 'home.greetingMorning' : hour < 18 ? 'home.greetingAfternoon' : 'home.greetingEvening'
  const name = activeSession.value?.me?.name
  return name ? `${t(key)}, ${name}` : t(key)
})

const animatedTotal = useTransition(effectiveTotalMessages, {
  duration: 1500,
  transition: TransitionPresets.easeOutQuart,
})
const displayedTotal = computed(() => Math.round(animatedTotal.value).toLocaleString())

// The canvas follows the page: blue while searching, violet for Ask AI, warm for photos,
// and calmer once results take over the stage.
const { setAmbient } = useAmbientMode()
watch([mode, isActiveView], ([currentMode, active]) => {
  setAmbient(currentMode === 'ask' ? 'ask' : currentMode === 'photos' ? 'photos' : 'search', active)
}, { immediate: true })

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

async function triggerQuickAsk(promptText: string) {
  mode.value = 'ask'
  query.value = promptText
  // The answer stream only mounts once the Ask view is active, so start the
  // session first; otherwise there is no stream to send the prompt to.
  aiChatStore.clearChat()
  hasStartedAsk.value = true
  await nextTick()
  await askStreamRef.value?.ask(promptText)
}

function triggerQuickPhotos() {
  mode.value = 'photos'
  omniboxRef.value?.focus()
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
  <!--
    STAGE: one focal point at a time. Idle = a sentence and the search capsule on the open canvas;
    active = the capsule docks into the top strip while results and the original conversation unfold.
  -->
  <div class="home">
    <!-- Mobile-only compact brand + multi-account switcher bar -->
    <div class="h-14 flex shrink-0 items-center justify-between px-5 md:hidden">
      <BrandMark size="sm" />
      <AccountSwitcher compact />
    </div>

    <Transition name="stage">
      <div v-if="!isActiveView" class="hero-text">
        <p class="text-[13px] text-[var(--fg-tertiary)] tracking-[0.02em]">
          {{ greeting }}
        </p>
        <h1 class="hero-headline">
          <i18n-t
            v-if="effectiveTotalMessages > 0"
            keypath="home.heroLine1"
            tag="span"
            scope="global"
          >
            <template #count>
              <span class="hero-count text-gradient">{{ displayedTotal }}</span>
            </template>
          </i18n-t>
          <span v-else>{{ t('home.heroLine1Empty') }}</span>
          <br>
          <span>{{ t('home.heroLine2') }}</span>
        </h1>
      </div>
    </Transition>

    <!-- The capsule morphs from the hero slot into the top-centre dock on desktop -->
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

    <!-- IDLE: suggestions, the people you talk to, and the archive horizon -->
    <Transition name="stage">
      <div v-if="!isActiveView" class="home-idle">
        <div class="home-hints no-scrollbar">
          <span class="shrink-0 text-[13px] text-[var(--fg-tertiary)]">{{ t('home.quickPrompts') }}</span>
          <button type="button" class="hint-chip" @click="triggerQuickAsk(t('home.promptRecentSummary'))">
            <span class="i-lucide-sparkles h-3.5 w-3.5 shrink-0" />
            <span>{{ t('home.promptRecentSummary') }}</span>
          </button>
          <button type="button" class="hint-chip" @click="triggerQuickAsk(t('home.promptDecisions'))">
            <span class="i-lucide-list-checks h-3.5 w-3.5 shrink-0" />
            <span>{{ t('home.promptDecisions') }}</span>
          </button>
          <button type="button" class="hint-chip" @click="triggerQuickPhotos">
            <span class="i-lucide-image h-3.5 w-3.5 shrink-0" />
            <span>{{ t('home.promptPhotos') }}</span>
          </button>
        </div>

        <div v-if="recentChats.length > 0" class="home-people no-scrollbar">
          <button
            v-for="(chat, index) in recentChats"
            :key="chat.id"
            type="button"
            class="person anim-rise"
            :style="{ '--i': index + 4 }"
            :title="chat.name"
            @click="openChat(chat.id)"
          >
            <span class="person-avatar">
              <EntityAvatar
                :id="chat.id"
                entity="other"
                entity-type="chat"
                :file-id="chat.avatarFileId"
                :name="chat.name"
                size="lg"
                class="h-[46px] w-[46px] text-[18px]"
              />
              <span
                v-if="chat.unreadCount && chat.unreadCount > 0"
                class="person-badge"
              >
                {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
              </span>
            </span>
            <span class="max-w-full truncate">{{ chat.name }}</span>
          </button>
        </div>

        <div class="home-horizon">
          <ArchiveHorizon />
        </div>
      </div>
    </Transition>

    <!-- ACTIVE: results on the left, the original conversation as one glass sheet on the right -->
    <Transition name="stage">
      <div v-if="isActiveView" class="home-active">
        <div class="home-results">
          <AskAiStream
            v-if="mode === 'ask'"
            ref="askStreamRef"
            :selected-chat-ids="selectedChatIds"
            :active-target="activeTarget"
            @select-target="handleSelectTarget"
            @sources-updated="handleSourcesUpdated"
          />

          <div v-else class="no-scrollbar min-h-0 flex-1 overflow-y-auto">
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
        </div>

        <div
          class="home-reader"
          :class="mobileContextOpen && activeTarget ? 'is-open' : ''"
        >
          <ConversationReader
            v-if="activeTarget"
            :key="activeTarget.chatId"
            :chat-id="activeTarget.chatId"
            :target-message-id="activeTarget.messageId"
            :target-message-uuid="activeTarget.messageUuid"
            :chat-name-fallback="activeTarget.chatName"
            :citation-map="activeCitationMap"
            show-chat-link-header
            class="anim-sheet-in min-h-0 flex-1"
            @close-mobile="mobileContextOpen = false"
          />

          <div
            v-else
            class="flex flex-1 items-center justify-center px-10 text-[13px] text-[var(--fg-quaternary)]"
          >
            {{ isOmniboxLoading ? t('common.loading') : t('home.contextTitle') }}
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.home {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.hero-text {
  flex: none;
  padding: 10px 20px 14px;
}

.hero-headline {
  margin-top: 6px;
  color: var(--fg-primary);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -0.03em;
  line-height: 36px;
}

.hero-count {
  padding: 0 0.12em;
  font-family: var(--font-display);
  font-size: 1.26em;
  font-style: italic;
  font-variant-numeric: tabular-nums;
  font-weight: 400;
  letter-spacing: -0.01em;
}

.home-idle {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 26px;
  min-height: 0;
  padding: 18px 20px 24px;
  overflow-y: auto;
}

.home-hints {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
}

.hint-chip {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: 1px dashed var(--fg-quaternary);
  border-radius: 9999px;
  color: var(--fg-secondary);
  cursor: pointer;
  font-size: 13px;
  white-space: nowrap;
  transition:
    transform 0.45s var(--spring),
    background-color 0.25s,
    border-color 0.25s,
    color 0.25s;
}

.hint-chip:hover {
  border-color: var(--accent-solid);
  background: var(--accent-soft);
  color: var(--fg-primary);
  transform: translateY(-2px);
}

.home-people {
  display: flex;
  flex: none;
  gap: 18px;
  overflow-x: auto;
}

.person {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: 76px;
  color: var(--fg-tertiary);
  cursor: pointer;
  font-size: 12px;
  transition:
    transform 0.5s var(--spring),
    color 0.2s;
}

.person-avatar {
  position: relative;
  display: block;
  border-radius: 9999px;
  box-shadow:
    0 0 0 2px var(--surface-canvas),
    0 0 0 3px var(--border-subtle);
  transition: box-shadow 0.3s;
}

.person:hover {
  color: var(--fg-primary);
  transform: translateY(-6px) scale(1.06);
}

.person:hover .person-avatar {
  box-shadow:
    0 0 0 2px var(--surface-canvas),
    0 0 0 3.5px var(--accent-solid),
    0 10px 24px -6px var(--accent-solid);
}

.person-badge {
  position: absolute;
  top: -4px;
  right: -8px;
  z-index: 2;
  display: grid;
  place-items: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 9999px;
  background: var(--accent-solid);
  box-shadow: 0 0 0 2px var(--surface-canvas);
  color: var(--accent-fg);
  font-size: 10.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.home-active {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding-top: 8px;
}

.home-results {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

/* Mobile: the conversation context is a full-screen layer opened from a result. */
.home-reader {
  display: none;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.home-reader.is-open {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  background: var(--surface-canvas);
}

@media (max-width: 767px) {
  /* In the mobile flow a leaving block would push the entering one down for a frame. */
  .stage-leave-active {
    display: none;
  }
}

@media (min-width: 768px) {
  .home {
    /* Slot coordinates shared with UnifiedOmnibox: greeting (20) + gap (8) + two headline lines (112) + gap (24). */
    --hero-top: clamp(84px, 17vh, 150px);
    --omni-top: calc(var(--hero-top) + 164px);
    --dock-top: 72px;
    --dock-width: calc(100vw - 40px);
    --active-top: 128px;
  }

  .hero-text {
    position: absolute;
    inset-inline: 0;
    top: var(--hero-top);
    padding: 0 24px;
    text-align: center;
  }

  .hero-headline {
    margin-top: 8px;
    font-size: 46px;
    line-height: 56px;
  }

  .home-idle {
    position: absolute;
    inset-inline: 0;
    top: calc(var(--omni-top) + 134px);
    bottom: 0;
    align-items: center;
    gap: 0;
    padding: 0 64px 30px;
    overflow: hidden;
  }

  .home-hints {
    max-width: 100%;
  }

  .home-people {
    gap: 26px;
    max-width: 100%;
    margin-top: 34px;
    padding: 8px 12px 0;
    overflow: visible;
  }

  .home-horizon {
    width: 100%;
    margin-top: auto;
  }

  .home-active {
    position: absolute;
    inset: var(--active-top) 20px 20px;
    display: grid;
    /* Capped for reading on wide screens, proportional on tablets so the conversation sheet keeps a usable width. */
    grid-template-columns: minmax(0, min(600px, 46%)) minmax(0, 1fr);
    gap: 24px;
    padding: 0;
  }

  /* Leaves room for the docked mode chips that float above the result column. */
  .home-results {
    padding-top: 52px;
  }

  .home-reader,
  .home-reader.is-open {
    position: static;
    display: flex;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-xl);
    background: var(--surface-panel);
    box-shadow: var(--shadow-overlay);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
  }
}

@media (min-width: 1100px) {
  .home {
    --dock-top: 16px;
    --dock-width: min(520px, calc(100vw - 720px));
    --active-top: 76px;
  }
}

/* Short desktop windows: drop the lowest-priority rows instead of overlapping them. */
@media (min-width: 768px) and (max-height: 739px) {
  .home-people {
    display: none;
  }
}

@media (min-width: 768px) and (max-height: 599px) {
  .home-horizon {
    display: none;
  }
}
</style>
