<script setup lang="ts">
import type { CoreDialog, CoreMessage } from '@tg-search/core'

import type { LLMMessage } from '../../composables/useAIChat'

import MarkdownRender from 'markstream-vue'

import { useAccountStore, useBridge, useChatStore } from '@tg-search/client'
import { CoreEventType } from '@tg-search/core'
import { breakpointsTailwind, useBreakpoints, useDark, useStorage } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { VList } from 'virtua/vue'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import EntityAvatar from '../avatar/EntityAvatar.vue'
import ConversationReader from '../ConversationReader.vue'
import LeftNavLine from '../layout/LeftNavLine.vue'

import { useAIChatLogic } from '../../composables/useAIChat'
import { useArchiveStatusStore } from '../../stores/archive-status'
import { useSummarizeStore } from '../../stores/summarize'
import { formatShortTime } from '../../utils/format-short-time'

type SummaryMode = 'unread' | 'today' | 'last24h'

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
const isDark = useDark()
const bridge = useBridge()

const breakpoints = useBreakpoints(breakpointsTailwind)
const isMobile = breakpoints.smaller('md')

const chatStore = useChatStore()
const accountStore = useAccountStore()
const archiveStatus = useArchiveStatusStore()
const summarizeStore = useSummarizeStore()
const aiChatLogic = useAIChatLogic()

const { chats, folders } = storeToRefs(chatStore)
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

const activeChatIndexedLine = computed(() => {
  const chat = activeChat.value
  if (!chat)
    return ''
  const parts: string[] = []
  const typeText = chatTypeLabel(chat.type)
  if (typeText)
    parts.push(typeText)

  const indexed = indexedCountByChatId.value[String(chat.id)] ?? 0
  const total = chat.messageCount ?? 0
  if (indexed > 0 && total > 0) {
    parts.push(`${t('home.indexedMessages')} ${Math.min(indexed, total).toLocaleString()} / ${total.toLocaleString()}`)
  }
  else if (indexed > 0) {
    parts.push(`${t('home.indexedMessages')} ${indexed.toLocaleString()}`)
  }
  else if (total > 0) {
    parts.push(`${total.toLocaleString()}`)
  }

  return parts.join(' · ')
})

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

onMounted(() => {
  void archiveStatus.fetchStats(false)
})
</script>

<template>
  <!-- TRIPTYCH GEOMETRY (360 | 720 | 360 at 1440px, single hairline between Left & Center only) -->
  <div class="h-full w-full overflow-hidden bg-[var(--surface-panel)]">
    <div class="grid grid-cols-1 mx-auto h-full max-w-[1680px] overflow-hidden md:grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)_360px]">
      <!-- LEFT 360: Nav line (x=32 logo, x=96 nav) + Filter + Folder words + Virtualized 64px Chat List -->
      <aside
        class="min-h-0 flex-col overflow-hidden md:border-r md:border-[var(--border-subtle)]"
        :class="isMobile && props.routeChatId ? 'hidden' : 'flex'"
      >
        <LeftNavLine />

        <!-- Filter underline input (hanging icon at x=60, text x=96) -->
        <div class="relative shrink-0 px-5 pt-4 md:pl-[96px] md:pr-6">
          <span class="i-lucide-search pointer-events-none absolute top-[23px] h-3.5 w-3.5 text-[var(--fg-tertiary)] hidden md:left-[60px] md:inline-block" />
          <div class="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-1.5 transition-colors focus-within:border-[var(--fg-primary)]">
            <input
              v-model="searchQuery"
              type="text"
              :placeholder="t('chatSelector.searchPlaceholder')"
              class="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)]"
            >
            <button
              v-if="searchQuery"
              type="button"
              class="cursor-pointer text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]"
              @click="searchQuery = ''"
            >
              <span class="i-lucide-x h-3 w-3" />
            </button>
          </div>
        </div>

        <!-- Folder words (pl-96px) -->
        <div
          v-if="filterOptions.length > 1"
          class="no-scrollbar flex shrink-0 items-center gap-4 overflow-x-auto px-5 pb-2 pt-3 md:pl-[96px] md:pr-6"
        >
          <button
            v-for="option in filterOptions"
            :key="option.value"
            type="button"
            class="shrink-0 cursor-pointer text-[12px] transition-colors"
            :class="selectedFolder === option.value
              ? 'text-[var(--fg-primary)] font-medium'
              : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
            @click="selectedFolder = option.value"
          >
            {{ option.label }}
          </button>
        </div>

        <!-- Virtualized 64px rows (40px neutral avatar hanging at x=32, text strictly x=96, zero dividers/pills/pins) -->
        <div class="min-h-0 flex-1 overflow-hidden pt-2">
          <p
            v-if="filteredChats.length === 0"
            class="px-5 py-8 text-[13px] text-[var(--fg-tertiary)] md:pl-[96px]"
          >
            {{ t('chatSelector.noChatsFound') }}
          </p>

          <VList v-else :data="filteredChats" class="no-scrollbar h-full">
            <template #default="{ item: chat }">
              <button
                :key="chat.id"
                type="button"
                class="relative h-16 w-full flex cursor-pointer items-center text-left transition-colors"
                :class="String(chat.id) === activeChatId
                  ? 'bg-[var(--surface-subtle)]'
                  : 'hover:bg-[var(--surface-subtle)]/60'"
                @click="selectChat(chat.id)"
              >
                <!-- 40px neutral avatar hanging in x=32..72 -->
                <div class="absolute left-5 top-1/2 md:left-[32px] -translate-y-1/2">
                  <EntityAvatar
                    :id="chat.id"
                    entity="other"
                    entity-type="chat"
                    :file-id="chat.avatarFileId"
                    :name="chat.name"
                    size="md"
                  />
                </div>

                <!-- Text block from x=96 to right edge -->
                <div class="min-w-0 flex-1 pl-[72px] pr-5 md:pl-[96px] md:pr-6">
                  <div class="flex items-baseline justify-between gap-2">
                    <span
                      class="truncate text-[15px] leading-[22px]"
                      :class="String(chat.id) === activeChatId || (chat.unreadCount && chat.unreadCount > 0)
                        ? 'text-[var(--fg-primary)] font-medium'
                        : 'text-[var(--fg-primary)] font-normal'"
                    >
                      {{ chat.name }}
                    </span>
                    <span class="shrink-0 text-[12px] text-[var(--fg-quaternary)] tabular-nums">
                      {{ formatChatTime(chat.lastMessageDate) }}
                    </span>
                  </div>

                  <div class="mt-0.5 flex items-baseline justify-between gap-3">
                    <p class="truncate text-[13px] text-[var(--fg-tertiary)] leading-[18px]">
                      <span v-if="chat.lastMessageFromName">{{ chat.lastMessageFromName }}: </span>
                      <span>{{ chat.lastMessage || '' }}</span>
                    </p>
                    <span
                      v-if="chat.unreadCount && chat.unreadCount > 0"
                      class="shrink-0 text-[12px] text-[var(--fg-primary)] font-medium tabular-nums"
                    >
                      {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
                    </span>
                  </div>
                </div>
              </button>
            </template>
          </VList>
        </div>
      </aside>

      <!-- CENTER 720: The ONE Shared Conversation Reader (ZERO desktop top bar!) -->
      <section
        class="min-h-0 min-w-0 flex-col overflow-hidden"
        :class="isMobile && !props.routeChatId ? 'hidden' : 'flex'"
      >
        <ConversationReader
          v-if="activeChatId"
          :chat-id="activeChatId"
          :target-message-id="props.targetMessageId"
          :target-message-uuid="props.targetMessageUuid"
          show-composer
          show-mobile-header
          class="min-h-0 flex-1"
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

      <!-- RIGHT 360: Margin Notes / 旁注栏 (NO border, text from x=1120; mobile/tablet overlay drawer) -->
      <aside
        v-if="activeChat"
        class="min-h-0 flex-col overflow-y-auto bg-[var(--surface-panel)]"
        :class="mobileMetaOpen
          ? 'fixed inset-y-0 right-0 z-40 w-[340px] max-w-[90vw] flex border-l border-[var(--border-subtle)] xl:static xl:w-auto xl:border-l-0'
          : 'hidden xl:flex'"
      >
        <div class="px-8 pb-10 pt-[22px] xl:pl-[40px] xl:pr-8">
          <div class="flex items-start justify-between gap-2">
            <h2 class="truncate text-[15px] text-[var(--fg-primary)] font-medium leading-[20px]">
              {{ activeChat.name }}
            </h2>
            <button
              v-if="mobileMetaOpen"
              type="button"
              class="cursor-pointer text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] xl:hidden"
              @click="mobileMetaOpen = false"
            >
              <span class="i-lucide-x h-4 w-4" />
            </button>
          </div>

          <button
            v-if="activeChatIndexedLine"
            type="button"
            class="mt-1.5 block cursor-pointer text-left text-[12px] text-[var(--fg-tertiary)] tabular-nums transition-colors hover:text-[var(--fg-primary)]"
            @click="jumpToSync"
          >
            {{ activeChatIndexedLine }}
          </button>

          <!-- Three plain text actions -->
          <div class="mt-8 flex flex-col items-start gap-3 text-[13px]">
            <button
              type="button"
              class="cursor-pointer text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
              @click="runMarginSummary(activeChat.unreadCount && activeChat.unreadCount > 0 ? 'unread' : 'last24h', true)"
            >
              {{ activeChat.unreadCount && activeChat.unreadCount > 0
                ? `${t('chat.summarize')} (${activeChat.unreadCount})`
                : t('chat.summarize') }}
            </button>

            <button
              type="button"
              class="cursor-pointer text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
              @click="askAiAboutChat"
            >
              {{ t('home.askAction') }}
            </button>

            <button
              type="button"
              class="cursor-pointer text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
              @click="findInChat"
            >
              {{ t('chat.search') }}
            </button>
          </div>

          <!-- Inline Margin Summary Output (appears directly under actions like margin notes) -->
          <div
            v-if="summarySession && (summarySession.isLoading || summarySession.content)"
            class="mt-8 border-t border-[var(--border-subtle)] pt-5 space-y-3"
          >
            <div class="flex items-center gap-3 text-[12px]">
              <button
                v-for="m in (['unread', 'today', 'last24h'] as const)"
                :key="m"
                type="button"
                class="cursor-pointer transition-colors"
                :class="activeSummaryMode === m
                  ? 'text-[var(--fg-primary)] font-medium'
                  : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
                @click="runMarginSummary(m, false)"
              >
                {{ m === 'unread' ? t('summaryDialog.tabUnread') : m === 'today' ? t('summaryDialog.tabToday') : t('summaryDialog.tabLast24h') }}
              </button>
            </div>

            <p v-if="summarySession.isLoading && !summarySession.content" class="text-[13px] text-[var(--fg-tertiary)]">
              {{ t('aiChat.aiThinking') }}
            </p>

            <div
              v-else
              class="assistant-message max-w-none text-[13px] text-[var(--fg-secondary)] leading-[21px]"
            >
              <MarkdownRender
                :custom-id="`margin-summary-${activeChatId}`"
                :content="summarySession.content"
                :final="!summarySession.isLoading"
                :is-dark="isDark"
              />
            </div>

            <button
              v-if="activeChat.unreadCount && activeChat.unreadCount > 0 && !summarySession.isLoading"
              type="button"
              class="cursor-pointer text-[12px] text-[var(--fg-primary)] font-medium hover:opacity-75"
              @click="markChatRead"
            >
              {{ t('summaryDialog.markAsRead', { count: activeChat.unreadCount }) }}
            </button>
          </div>
        </div>
      </aside>
    </div>

    <!-- Overlay backdrop when margin drawer is open on tablet/mobile -->
    <div
      v-if="mobileMetaOpen"
      class="fixed inset-0 z-30 bg-black/20 xl:hidden"
      @click="mobileMetaOpen = false"
    />
  </div>
</template>
