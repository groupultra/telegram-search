<script setup lang="ts">
import type { CoreDialog, CoreMessage } from '@tg-search/core'

import type { LLMMessage } from '../../composables/useAIChat'

import MarkdownRender from 'markstream-vue'

import { useAccountStore, useBridge, useChatStore, useMessageStore } from '@tg-search/client'
import { CoreEventType } from '@tg-search/core'
import { breakpointsTailwind, useBreakpoints, useStorage } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { VList } from 'virtua/vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import EntityAvatar from '../avatar/EntityAvatar.vue'
import ConversationReader from '../ConversationReader.vue'

import { useTheme } from '../../composables/use-theme'
import { useAIChatLogic } from '../../composables/useAIChat'
import { useArchiveStatusStore } from '../../stores/archive-status'
import { useSummarizeStore } from '../../stores/summarize'
import { formatShortTime } from '../../utils/format-short-time'
import { Button } from '../ui/Button'
import { Segmented } from '../ui/Segmented'

type SummaryMode = 'unread' | 'today' | 'last24h'

// Circumference of the r=32 coverage ring in the inspector.
const COVERAGE_RING_LENGTH = 201

const props = withDefaults(defineProps<{
  routeChatId?: string
  targetMessageId?: string
  targetMessageUuid?: string
}>(), {
  routeChatId: undefined,
  targetMessageId: undefined,
  targetMessageUuid: undefined,
})

const { t, locale } = useI18n()
const router = useRouter()
const { isDark } = useTheme()
const bridge = useBridge()

const breakpoints = useBreakpoints(breakpointsTailwind)
const isMobile = breakpoints.smaller('md')

const chatStore = useChatStore()
const messageStore = useMessageStore()
const accountStore = useAccountStore()
const archiveStatus = useArchiveStatusStore()
const summarizeStore = useSummarizeStore()
const aiChatLogic = useAIChatLogic()

const { chats, folders } = storeToRefs(chatStore)
const { sortedMessageArray } = storeToRefs(messageStore)
const { indexedCountByChatId } = storeToRefs(archiveStatus)

const lastChatId = useStorage('tg-search:last-chat-id', '')
const searchQuery = ref('')
const selectedFolder = ref<string>('all')
const mobileMetaOpen = ref(false)
const activeSummaryMode = ref<SummaryMode>('unread')

// On desktop, always resolve an active chat (route param -> last opened -> first chat) so there is never an empty list-only page.
const activeChatId = computed<string>(() => {
  if (props.routeChatId)
    return props.routeChatId
  if (isMobile.value)
    return ''
  if (lastChatId.value && chats.value.some(c => String(c.id) === lastChatId.value))
    return lastChatId.value
  return chats.value[0] ? String(chats.value[0].id) : ''
})

watch(activeChatId, (id) => {
  if (id)
    lastChatId.value = id
}, { immediate: true })

const activeChat = computed<CoreDialog | undefined>(() =>
  activeChatId.value ? chatStore.getChat(activeChatId.value) : undefined,
)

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

const filteredChats = computed<CoreDialog[]>(() => {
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
      || (chat.lastMessage?.toLowerCase().includes(q) ?? false)
  })
})

function selectChat(chatId: number) {
  lastChatId.value = String(chatId)
  if (props.routeChatId !== String(chatId)) {
    void router.push(`/chat/${chatId}`)
  }
}

function formatChatTime(date?: Date | string | number) {
  return formatShortTime(date, { locale: locale.value, yesterdayLabel: t('nav.yesterday') })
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

const activeChatSubtitle = computed(() => {
  const chat = activeChat.value
  if (!chat)
    return ''
  const parts: string[] = []
  const typeText = chatTypeLabel(chat.type)
  if (typeText)
    parts.push(typeText)
  if (chat.unreadCount && chat.unreadCount > 0)
    parts.push(t('chat.unreadCountLabel', { count: chat.unreadCount }))
  return parts.join(' · ')
})

const activeChatCoverage = computed(() => {
  const chat = activeChat.value
  if (!chat)
    return null
  const indexed = indexedCountByChatId.value[String(chat.id)] ?? 0
  const total = chat.messageCount ?? 0
  if (indexed <= 0 && total <= 0)
    return null
  const clampedIndexed = total > 0 ? Math.min(indexed, total) : indexed
  const percent = total > 0 ? Math.max(0, Math.min(100, Math.round((clampedIndexed / total) * 100))) : null
  return {
    indexed: clampedIndexed,
    total,
    percent,
    isIncomplete: percent !== null && percent < 100,
  }
})

const recentChatPhotos = computed(() => {
  if (!activeChatId.value)
    return []
  const items: Array<{ key: string, url: string, messageUuid?: string, platformMessageId?: string }> = []
  const msgs = sortedMessageArray.value
  for (let i = msgs.length - 1; i >= 0 && items.length < 6; i--) {
    const msg = msgs[i]
    if (String(msg.chatId) !== activeChatId.value || !msg.media?.length)
      continue
    for (let j = 0; j < msg.media.length && items.length < 6; j++) {
      const m = msg.media[j]
      if (m.type === 'photo' && 'blobUrl' in m && typeof m.blobUrl === 'string' && m.blobUrl) {
        items.push({
          key: `${msg.uuid || msg.platformMessageId}-${j}`,
          url: m.blobUrl,
          messageUuid: msg.uuid,
          platformMessageId: msg.platformMessageId ? String(msg.platformMessageId) : undefined,
        })
      }
    }
  }
  return items
})

const summaryButtonLabel = computed(() => {
  const chat = activeChat.value
  if (activeSummaryMode.value === 'unread' && chat?.unreadCount && chat.unreadCount > 0)
    return t('chat.summarizeUnread', { count: chat.unreadCount })
  if (activeSummaryMode.value === 'today')
    return `${t('chat.summarize')} · ${t('summaryDialog.tabToday')}`
  if (activeSummaryMode.value === 'last24h')
    return `${t('chat.summarize')} · ${t('summaryDialog.tabLast24h')}`
  return t('chat.summarize')
})

watch(activeChat, (chat) => {
  if (!chat)
    return
  activeSummaryMode.value = chat.unreadCount && chat.unreadCount > 0 ? 'unread' : 'last24h'
}, { immediate: true })

const summarySession = computed(() =>
  activeChatId.value ? summarizeStore.getSession(activeChatId.value) : null,
)

async function runMarginSummary(mode: SummaryMode = 'unread', autoFallback = true) {
  const chatId = activeChatId.value
  if (!chatId)
    return

  activeSummaryMode.value = mode
  summarizeStore.setLoading(chatId, true)
  summarizeStore.setSummary(chatId, '', [], { mode: 'none' })
  summarizeStore.setSourceMessages(chatId, [], { mode: 'none' })

  bridge.sendEvent(CoreEventType.MessageFetchSummary, {
    chatId,
    mode,
    limit: 1000,
  })

  try {
    const data = await bridge.waitForEvent(CoreEventType.MessageSummaryData)
    summarizeStore.setSourceMessages(chatId, data.messages, { mode: data.mode })

    if (data.messages.length === 0) {
      if (autoFallback && mode === 'unread') {
        await runMarginSummary('last24h', false)
        return
      }
      summarizeStore.setLoading(chatId, false)
      summarizeStore.setSummary(chatId, t('summaryDialog.noMessagesToSummarizeDescription'), [], { mode: 'none' })
      return
    }

    await streamMarginSummary(chatId, data.messages, { mode: data.mode })
  }
  catch {
    toast.error(t('summaryDialog.fetchFailed'))
    summarizeStore.setLoading(chatId, false)
  }
}

async function streamMarginSummary(chatId: string, msgs: CoreMessage[], meta?: { mode?: SummaryMode }) {
  const settings = accountStore.accountSettings?.llm
  if (!settings?.apiKey) {
    toast.error(t('summaryDialog.noApiKey'))
    summarizeStore.setSummary(chatId, t('summaryDialog.configureApiKey'), msgs, meta)
    summarizeStore.setLoading(chatId, false)
    return
  }

  const content = msgs.map((m) => {
    const name = m.fromName || (m.fromId ? t('summaryDialog.userWithId', { id: m.fromId }) : t('common.unknown'))
    return `${name}: ${m.content}`
  }).join('\n')

  const llmMessages: LLMMessage[] = [
    {
      role: 'system',
      content: 'You are a helpful assistant. Summarize the following telegram messages concisely.',
    },
    { role: 'user', content },
  ]

  try {
    summarizeStore.setSummary(chatId, '', msgs, meta)
    summarizeStore.setLoading(chatId, true)
    await aiChatLogic.streamSimpleText(
      {
        apiKey: settings.apiKey,
        apiBase: settings.apiBase || 'https://api.openai.com/v1',
        model: settings.model || 'gpt-4o-mini',
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
      },
      llmMessages,
      delta => summarizeStore.appendSummary(chatId, delta),
    )
    summarizeStore.setLoading(chatId, false)
  }
  catch {
    toast.error(t('summaryDialog.summaryFailed'))
    summarizeStore.setLoading(chatId, false)
  }
}

function markChatRead() {
  if (!activeChatId.value)
    return
  bridge.sendEvent(CoreEventType.MessageRead, { chatId: activeChatId.value })
  toast.success(t('summaryDialog.messagesMarkedRead'))
}

function jumpToSync() {
  if (!activeChatId.value)
    return
  void router.push({ path: '/sync', query: { chatId: activeChatId.value } })
}

function askAiAboutChat() {
  if (!activeChatId.value)
    return
  void router.push({ path: '/', query: { mode: 'ask', chatIds: activeChatId.value } })
}

function findInChat() {
  if (!activeChatId.value)
    return
  void router.push({ path: '/', query: { chatIds: activeChatId.value } })
}

function browsePhotosInChat() {
  if (!activeChatId.value)
    return
  void router.push({ path: '/', query: { mode: 'photos', chatIds: activeChatId.value } })
}

function jumpToChatMessage(item: { messageUuid?: string, platformMessageId?: string }) {
  if (!activeChatId.value)
    return
  void router.push({
    path: `/chat/${activeChatId.value}`,
    query: {
      ...(item.platformMessageId ? { messageId: item.platformMessageId } : {}),
      ...(item.messageUuid ? { messageUuid: item.messageUuid } : {}),
    },
  })
}

onMounted(() => {
  void archiveStatus.fetchStats(false)
})
</script>

<template>
  <!-- Three regions on the open canvas: the chat list, one glass reading sheet, and the permanent inspector -->
  <div class="h-full w-full overflow-hidden">
    <div class="grid grid-cols-1 mx-auto h-full max-w-[1680px] overflow-hidden md:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_304px] md:gap-4 md:px-5 md:pb-5">
      <!-- LEFT: filter capsule + folder chips + virtualized chat rows, directly on the canvas -->
      <aside
        class="min-h-0 flex-col overflow-hidden"
        :class="isMobile && props.routeChatId ? 'hidden' : 'flex'"
      >
        <div class="shrink-0 px-4 pt-3 md:px-1 md:pt-0">
          <label class="filter-capsule">
            <span class="i-lucide-search h-3.5 w-3.5 shrink-0 text-[var(--fg-tertiary)]" />
            <input
              v-model="searchQuery"
              type="text"
              :placeholder="t('chatSelector.searchPlaceholder')"
              :aria-label="t('chatSelector.searchPlaceholder')"
              class="min-w-0 flex-1 border-0 bg-transparent text-[13.5px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-tertiary)]"
            >
            <button
              v-if="searchQuery"
              type="button"
              class="h-6 w-6 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
              :aria-label="t('common.clear')"
              @click="searchQuery = ''"
            >
              <span class="i-lucide-x h-3.5 w-3.5" />
            </button>
          </label>
        </div>

        <!-- Folder chips -->
        <div
          v-if="filterOptions.length > 1"
          class="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto px-4 pb-1.5 pt-2.5 md:px-1"
        >
          <button
            v-for="option in filterOptions"
            :key="option.value"
            type="button"
            class="spring-press h-7 shrink-0 cursor-pointer rounded-full px-3 text-[12.5px] font-medium"
            :class="selectedFolder === option.value
              ? 'bg-[var(--surface-panel)] text-[var(--fg-primary)] shadow-[inset_0_0_0_1px_var(--border-subtle)]'
              : 'text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'"
            @click="selectedFolder = option.value"
          >
            {{ option.label }}
          </button>
        </div>

        <!-- Virtualized 68px rows -->
        <div class="min-h-0 flex-1 overflow-hidden pt-1.5">
          <p
            v-if="filteredChats.length === 0"
            class="px-5 py-8 text-[13px] text-[var(--fg-tertiary)]"
          >
            {{ t('chatSelector.noChatsFound') }}
          </p>

          <VList v-else :data="filteredChats" class="no-scrollbar h-full">
            <template #default="{ item: chat }">
              <div :key="chat.id" class="h-[68px] px-2 py-[2px] md:px-0">
                <button
                  type="button"
                  class="chat-row"
                  :class="String(chat.id) === activeChatId ? 'is-active' : ''"
                  @click="selectChat(chat.id)"
                >
                  <EntityAvatar
                    :id="chat.id"
                    entity="other"
                    entity-type="chat"
                    :file-id="chat.avatarFileId"
                    :name="chat.name"
                    size="lg"
                    class="h-[46px] w-[46px] shrink-0 text-[18px]"
                  />

                  <span class="min-w-0 flex-1">
                    <span class="flex items-baseline justify-between gap-2">
                      <span class="truncate text-[14.5px] text-[var(--fg-primary)] font-semibold leading-[21px] tracking-[-0.01em]">
                        {{ chat.name }}
                      </span>
                      <span class="shrink-0 text-[11.5px] text-[var(--fg-tertiary)] tabular-nums">
                        {{ formatChatTime(chat.lastMessageDate) }}
                      </span>
                    </span>

                    <span class="mt-0.5 flex items-center justify-between gap-2">
                      <span class="truncate text-[13px] text-[var(--fg-tertiary)] leading-[18px]">
                        <span v-if="chat.lastMessageFromName">{{ chat.lastMessageFromName }}: </span>
                        <span>{{ chat.lastMessage || '' }}</span>
                      </span>
                      <span
                        v-if="chat.unreadCount && chat.unreadCount > 0"
                        class="unread-badge"
                      >
                        {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
                      </span>
                    </span>
                  </span>
                </button>
              </div>
            </template>
          </VList>
        </div>
      </aside>

      <!-- CENTER: the conversation as one glass sheet -->
      <section
        class="sheet-md min-h-0 min-w-0 flex-col overflow-hidden"
        :class="isMobile && !props.routeChatId ? 'hidden' : 'flex'"
      >
        <ConversationReader
          v-if="activeChatId"
          :key="activeChatId"
          :chat-id="activeChatId"
          :target-message-id="props.targetMessageId"
          :target-message-uuid="props.targetMessageUuid"
          show-composer
          show-mobile-header
          class="anim-sheet-in min-h-0 flex-1"
          @close-mobile="router.push('/chats')"
          @open-mobile-meta="mobileMetaOpen = true"
        />

        <div
          v-else
          class="flex flex-1 items-center justify-center text-[13px] text-[var(--fg-quaternary)]"
        >
          {{ t('nav.emptyChatTitle') }}
        </div>
      </section>

      <!-- RIGHT: permanent chat inspector (coverage, AI summary, scoped actions, recent photos) -->
      <aside
        v-if="activeChat"
        class="no-scrollbar min-h-0 flex-col overflow-y-auto"
        :class="mobileMetaOpen
          ? 'fixed inset-y-0 right-0 z-40 w-[340px] max-w-[90vw] flex border-l border-[var(--border-subtle)] bg-[var(--surface-solid)] px-5 xl:static xl:w-auto xl:border-l-0 xl:bg-transparent xl:px-0'
          : 'hidden xl:flex'"
      >
        <div class="pb-10 pt-4 space-y-7 xl:px-1.5 xl:pt-1.5">
          <!-- Drawer header (below xl only; on xl the sheet header already names the chat) -->
          <div class="flex items-center justify-between gap-3 xl:hidden">
            <div class="min-w-0">
              <h2 class="truncate text-[15px] text-[var(--fg-primary)] font-semibold leading-[20px]">
                {{ activeChat.name }}
              </h2>
              <p v-if="activeChatSubtitle" class="mt-0.5 truncate text-[12px] text-[var(--fg-tertiary)] tabular-nums">
                {{ activeChatSubtitle }}
              </p>
            </div>
            <button
              type="button"
              class="spring-press h-8 w-8 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--fg-secondary)] hover:bg-[var(--surface-hover)]"
              :aria-label="t('home.closeContext')"
              @click="mobileMetaOpen = false"
            >
              <span class="i-lucide-x h-4 w-4" />
            </button>
          </div>

          <!-- Band 1: Archive coverage ring & direct sync -->
          <section v-if="activeChatCoverage">
            <div class="inspector-heading">
              <span>{{ t('home.archiveCoverage') }}</span>
              <button
                type="button"
                class="inline-flex cursor-pointer items-center gap-1 text-[12px] text-[var(--accent-soft-fg)] font-medium tracking-normal transition-transform duration-300 hover:translate-x-0.5"
                @click="jumpToSync"
              >
                <span>{{ activeChatCoverage.isIncomplete ? t('chat.syncRemaining') : t('home.manageSync') }}</span>
                <span class="i-lucide-arrow-right h-3 w-3" />
              </button>
            </div>

            <div class="flex items-center gap-4">
              <div v-if="activeChatCoverage.percent !== null" class="relative h-[72px] w-[72px] shrink-0">
                <svg viewBox="0 0 72 72" class="h-full w-full -rotate-90">
                  <defs>
                    <linearGradient id="chat-coverage-ring" x1="0" x2="1">
                      <stop offset="0" stop-color="var(--accent-solid)" />
                      <stop offset="1" stop-color="var(--accent-2)" />
                    </linearGradient>
                  </defs>
                  <circle cx="36" cy="36" r="32" fill="none" stroke="var(--heatmap-0)" stroke-width="6" />
                  <circle
                    :key="activeChatId"
                    cx="36"
                    cy="36"
                    r="32"
                    fill="none"
                    stroke="url(#chat-coverage-ring)"
                    stroke-width="6"
                    stroke-linecap="round"
                    :stroke-dasharray="COVERAGE_RING_LENGTH"
                    :stroke-dashoffset="COVERAGE_RING_LENGTH * (1 - activeChatCoverage.percent / 100)"
                    class="coverage-ring"
                    :style="{ '--ring-length': COVERAGE_RING_LENGTH }"
                  />
                </svg>
                <span class="font-display absolute inset-0 flex items-center justify-center text-[24px] text-[var(--fg-primary)] tabular-nums">
                  {{ activeChatCoverage.percent }}
                </span>
              </div>

              <p class="min-w-0 text-[12.5px] text-[var(--fg-tertiary)] leading-[20px] tabular-nums">
                <span class="block truncate text-[14px] text-[var(--fg-primary)] font-semibold">
                  <template v-if="activeChatCoverage.total > 0">
                    {{ activeChatCoverage.indexed.toLocaleString() }} / {{ activeChatCoverage.total.toLocaleString() }}
                  </template>
                  <template v-else>
                    {{ activeChatCoverage.indexed.toLocaleString() }}
                  </template>
                </span>
                <span class="block">{{ t('home.indexedMessages') }}</span>
              </p>
            </div>
          </section>

          <!-- Band 2: Ready-to-run AI summary -->
          <section>
            <div class="inspector-heading">
              <span>{{ t('chat.aiSummary') }}</span>
              <span
                v-if="activeChat.unreadCount && activeChat.unreadCount > 0"
                class="tracking-normal tabular-nums"
              >
                {{ t('chat.unreadCountLabel', { count: activeChat.unreadCount }) }}
              </span>
            </div>

            <Segmented
              :model-value="activeSummaryMode"
              :options="[
                { value: 'unread', label: t('summaryDialog.tabUnread') },
                { value: 'today', label: t('summaryDialog.tabToday') },
                { value: 'last24h', label: t('summaryDialog.tabLast24h') },
              ]"
              size="sm"
              block
              @update:model-value="v => activeSummaryMode = v as SummaryMode"
            />

            <button
              type="button"
              :disabled="summarySession?.isLoading"
              class="summary-button mt-2.5"
              @click="runMarginSummary(activeSummaryMode, activeSummaryMode === 'unread')"
            >
              <span
                class="h-4 w-4 shrink-0"
                :class="summarySession?.isLoading ? 'i-lucide-loader-2 animate-spin' : 'i-lucide-sparkles'"
              />
              <span class="truncate">{{ summaryButtonLabel }}</span>
            </button>

            <!-- Inline summary output -->
            <div
              v-if="summarySession && (summarySession.isLoading || summarySession.content)"
              class="pt-3 space-y-3"
            >
              <p v-if="summarySession.isLoading && !summarySession.content" class="text-[13px] text-[var(--fg-tertiary)]">
                {{ t('aiChat.aiThinking') }}
              </p>

              <div
                v-else
                class="assistant-message max-w-none text-[13.5px] text-[var(--fg-secondary)] leading-[22px]"
              >
                <MarkdownRender
                  :custom-id="`margin-summary-${activeChatId}`"
                  :content="summarySession.content"
                  :final="!summarySession.isLoading"
                  :is-dark="isDark"
                />
              </div>

              <Button
                v-if="activeChat.unreadCount && activeChat.unreadCount > 0 && !summarySession.isLoading"
                type="button"
                variant="outline"
                size="sm"
                icon="i-lucide-check-check"
                block
                @click="markChatRead"
              >
                {{ t('summaryDialog.markAsRead', { count: activeChat.unreadCount }) }}
              </Button>
            </div>
          </section>

          <!-- Band 3: Scoped chat actions -->
          <section>
            <div class="inspector-heading">
              <span>{{ t('chat.chatActions') }}</span>
            </div>
            <div class="flex flex-col gap-0.5 -mx-2.5">
              <button type="button" class="inspector-action" @click="askAiAboutChat">
                <span class="i-lucide-message-square-text h-4 w-4 shrink-0 text-[var(--accent-2)]" />
                <span class="truncate">{{ t('chat.askInChat') }}</span>
              </button>
              <button type="button" class="inspector-action" @click="findInChat">
                <span class="i-lucide-search h-4 w-4 shrink-0 text-[var(--accent-soft-fg)]" />
                <span class="truncate">{{ t('chat.searchInChat') }}</span>
              </button>
              <button type="button" class="inspector-action" @click="browsePhotosInChat">
                <span class="i-lucide-image h-4 w-4 shrink-0 text-[var(--status-warning-fg)]" />
                <span class="truncate">{{ t('chat.browsePhotosInChat') }}</span>
              </button>
            </div>
          </section>

          <!-- Band 4: Recent hydrated photos (shown when photos exist in the current message window) -->
          <section v-if="recentChatPhotos.length > 0">
            <div class="inspector-heading">
              <span>{{ t('chat.recentPhotos') }}</span>
              <button
                type="button"
                class="inline-flex cursor-pointer items-center gap-1 text-[12px] text-[var(--accent-soft-fg)] font-medium tracking-normal transition-transform duration-300 hover:translate-x-0.5"
                @click="browsePhotosInChat"
              >
                <span>{{ t('home.modePhotos') }}</span>
                <span class="i-lucide-arrow-right h-3 w-3" />
              </button>
            </div>

            <div class="grid grid-cols-3 gap-1.5">
              <button
                v-for="photo in recentChatPhotos"
                :key="photo.key"
                type="button"
                class="photo-thumb"
                @click="jumpToChatMessage(photo)"
              >
                <img
                  :src="photo.url"
                  alt=""
                  class="h-full w-full object-cover"
                  loading="lazy"
                >
              </button>
            </div>
          </section>
        </div>
      </aside>
    </div>

    <!-- Overlay backdrop when the inspector drawer is open on tablet/mobile -->
    <div
      v-if="mobileMetaOpen"
      class="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm xl:hidden"
      @click="mobileMetaOpen = false"
    />
  </div>
</template>

<style scoped>
.filter-capsule {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  padding: 0 8px 0 13px;
  border: 1px solid var(--border-subtle);
  border-radius: 9999px;
  background: var(--surface-subtle);
  transition:
    border-color 0.2s,
    box-shadow 0.3s;
}

.filter-capsule:focus-within {
  border-color: var(--accent-solid);
  box-shadow: 0 0 0 4px var(--accent-soft);
}

.chat-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 100%;
  padding: 0 12px;
  border-radius: 18px;
  cursor: pointer;
  text-align: left;
  transition:
    background-color 0.2s,
    box-shadow 0.25s,
    transform 0.45s var(--spring);
}

.chat-row:hover {
  background: var(--surface-hover);
}

.chat-row:active {
  transform: scale(0.98);
}

.chat-row.is-active {
  background: var(--surface-panel);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.unread-badge {
  display: grid;
  flex: none;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 9999px;
  background: var(--accent-solid);
  color: var(--accent-fg);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.inspector-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  color: var(--fg-tertiary);
  font-size: 11.5px;
  font-weight: 500;
  letter-spacing: 0.06em;
}

.coverage-ring {
  animation: coverage-draw 1.4s var(--ease-out) 0.2s both;
}

@keyframes coverage-draw {
  from {
    stroke-dashoffset: var(--ring-length);
  }
}

.summary-button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  height: 42px;
  padding: 0 14px;
  border-radius: 14px;
  background: linear-gradient(120deg, var(--accent-solid), var(--accent-2));
  background-size: 200% 100%;
  box-shadow: 0 10px 24px -12px var(--accent-2);
  color: #fff;
  cursor: pointer;
  font-size: 13.5px;
  font-weight: 600;
  transition:
    transform 0.45s var(--spring),
    background-position 0.6s,
    opacity 0.2s;
}

.summary-button:hover {
  background-position: 100% 0;
  transform: translateY(-2px);
}

.summary-button:active {
  transform: scale(0.97);
}

.summary-button:disabled {
  opacity: 0.6;
  pointer-events: none;
}

.inspector-action {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 38px;
  padding: 0 10px;
  border-radius: 12px;
  color: var(--fg-secondary);
  cursor: pointer;
  font-size: 13.5px;
  text-align: left;
  transition:
    background-color 0.2s,
    color 0.2s,
    transform 0.45s var(--spring);
}

.inspector-action:hover {
  background: var(--surface-hover);
  color: var(--fg-primary);
  transform: translateX(3px);
}

.photo-thumb {
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 10px;
  background: var(--surface-subtle);
  cursor: pointer;
  transition: transform 0.45s var(--spring);
}

.photo-thumb:hover {
  transform: scale(1.08) rotate(-2deg);
}

@media (prefers-reduced-motion: reduce) {
  .coverage-ring {
    animation: none;
  }
}
</style>
