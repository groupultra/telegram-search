<script setup lang="ts">
import type { CoreDialog, CoreMessage } from '@tg-search/core'

import type { LLMMessage } from '../../composables/useAIChat'

import MarkdownRender from 'markstream-vue'

import { useAccountStore, useBridge, useChatStore, useMessageStore } from '@tg-search/client'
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
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Progress } from '../ui/Progress'
import { Segmented } from '../ui/Segmented'
import { Separator } from '../ui/Separator'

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
  <!-- TRIPTYCH GEOMETRY (360 | 720 | 360 at 1440px, single hairline between Left & Center only) -->
  <div class="h-full w-full overflow-hidden bg-[var(--surface-panel)]">
    <div class="grid grid-cols-1 mx-auto h-full max-w-[1680px] overflow-hidden md:grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)_360px]">
      <!-- LEFT 360: Warm linen sidebar + Filter + Folder words + Virtualized 64px Chat List -->
      <aside
        class="min-h-0 flex-col overflow-hidden bg-[var(--surface-canvas)] md:border-r md:border-[var(--border-subtle)]"
        :class="isMobile && props.routeChatId ? 'hidden' : 'flex'"
      >
        <LeftNavLine />

        <!-- Filter shadcn Input -->
        <div class="shrink-0 px-5 pt-3 md:pl-[32px] md:pr-6">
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
        </div>

        <!-- Folder filter buttons -->
        <div
          v-if="filterOptions.length > 1"
          class="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto px-5 pb-2 pt-2.5 md:pl-[32px] md:pr-6"
        >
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
                  ? 'bg-[var(--surface-elevated)]'
                  : 'hover:bg-[var(--surface-hover)]'"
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
                    <Badge
                      v-if="chat.unreadCount && chat.unreadCount > 0"
                      variant="default"
                    >
                      {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
                    </Badge>
                  </div>
                </div>
              </button>
            </template>
          </VList>
        </div>
      </aside>

      <!-- CENTER 720: Warm paper reading pane (ZERO desktop top bar!) -->
      <section
        class="min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--surface-panel)]"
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

      <!-- RIGHT 360: Enriched Permanent Chat Inspector (Option 2: Coverage + AI Summary + Actions + Recent Photos) -->
      <aside
        v-if="activeChat"
        class="min-h-0 flex-col overflow-y-auto bg-[var(--surface-canvas)] xl:border-l xl:border-[var(--border-subtle)]"
        :class="mobileMetaOpen
          ? 'fixed inset-y-0 right-0 z-40 w-[340px] max-w-[90vw] flex border-l border-[var(--border-subtle)] xl:static xl:w-auto'
          : 'hidden xl:flex'"
      >
        <div class="px-6 pb-10 pt-5 space-y-5 xl:px-7">
          <!-- Chat Identity Header -->
          <div class="flex items-center justify-between gap-3">
            <div class="min-w-0 flex items-center gap-3">
              <EntityAvatar
                :id="activeChat.id"
                entity="other"
                entity-type="chat"
                :file-id="activeChat.avatarFileId"
                :name="activeChat.name"
                size="md"
                class="shrink-0"
              />
              <div class="min-w-0">
                <h2 class="truncate text-[15px] text-[var(--fg-primary)] font-semibold leading-[20px]">
                  {{ activeChat.name }}
                </h2>
                <p v-if="activeChatSubtitle" class="mt-0.5 truncate text-[12px] text-[var(--fg-tertiary)] tabular-nums">
                  {{ activeChatSubtitle }}
                </p>
              </div>
            </div>
            <Button
              v-if="mobileMetaOpen"
              type="button"
              variant="ghost"
              size="icon"
              icon="i-lucide-x"
              class="shrink-0 xl:hidden"
              @click="mobileMetaOpen = false"
            />
          </div>

          <!-- Band 1: Archive Coverage & Direct Sync -->
          <template v-if="activeChatCoverage">
            <Separator />

            <div class="space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[12px] text-[var(--fg-tertiary)] font-medium">
                  {{ t('home.archiveCoverage') }}
                </span>
                <button
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-1 text-[12px] text-[var(--accent-soft-fg)] font-medium transition-opacity hover:opacity-80"
                  @click="jumpToSync"
                >
                  <span>{{ activeChatCoverage.isIncomplete ? t('chat.syncRemaining') : t('home.manageSync') }}</span>
                  <span class="i-lucide-arrow-right h-3 w-3" />
                </button>
              </div>

              <Progress
                v-if="activeChatCoverage.percent !== null"
                :model-value="activeChatCoverage.percent"
                size="xs"
              />

              <div class="flex items-center justify-between gap-2 text-[12px] text-[var(--fg-tertiary)] tabular-nums">
                <span>
                  <template v-if="activeChatCoverage.total > 0">
                    {{ activeChatCoverage.indexed.toLocaleString() }} / {{ activeChatCoverage.total.toLocaleString() }}
                  </template>
                  <template v-else>
                    {{ activeChatCoverage.indexed.toLocaleString() }}
                  </template>
                </span>
                <span
                  v-if="activeChatCoverage.percent !== null"
                  class="text-[var(--fg-primary)] font-medium"
                >
                  {{ activeChatCoverage.percent }}%
                </span>
              </div>
            </div>
          </template>

          <Separator />

          <!-- Band 2: Ready-to-run AI Summary Workspace -->
          <div class="space-y-3">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[12px] text-[var(--fg-tertiary)] font-medium">
                {{ t('chat.aiSummary') }}
              </span>
              <span
                v-if="activeChat.unreadCount && activeChat.unreadCount > 0"
                class="text-[11.5px] text-[var(--fg-quaternary)] tabular-nums"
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
              class="h-9 w-full inline-flex cursor-pointer items-center justify-center gap-2 rounded-[8px] bg-[var(--accent-soft)] px-3 text-[12.5px] text-[var(--accent-soft-fg)] font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 hover:bg-[var(--accent-soft-hover)]"
              @click="runMarginSummary(activeSummaryMode, activeSummaryMode === 'unread')"
            >
              <span
                class="h-3.5 w-3.5 shrink-0"
                :class="summarySession?.isLoading ? 'i-lucide-loader-2 animate-spin' : 'i-lucide-sparkles'"
              />
              <span class="truncate">{{ summaryButtonLabel }}</span>
            </button>

            <!-- Inline Margin Summary Output -->
            <div
              v-if="summarySession && (summarySession.isLoading || summarySession.content)"
              class="pt-1 space-y-3"
            >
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
          </div>

          <Separator />

          <!-- Band 3: Scoped Chat Actions -->
          <div class="space-y-1.5">
            <p class="pb-1 text-[12px] text-[var(--fg-tertiary)] font-medium">
              {{ t('chat.chatActions') }}
            </p>
            <div class="flex flex-col gap-0.5 -mx-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="w-full justify-start gap-2.5 px-2.5 text-[13px]"
                @click="askAiAboutChat"
              >
                <span class="i-lucide-message-square-text h-4 w-4 shrink-0 text-[var(--accent-soft-fg)]" />
                <span class="truncate">{{ t('chat.askInChat') }}</span>
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="w-full justify-start gap-2.5 px-2.5 text-[13px]"
                @click="findInChat"
              >
                <span class="i-lucide-search h-4 w-4 shrink-0 text-[var(--fg-tertiary)]" />
                <span class="truncate">{{ t('chat.searchInChat') }}</span>
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="w-full justify-start gap-2.5 px-2.5 text-[13px]"
                @click="browsePhotosInChat"
              >
                <span class="i-lucide-image h-4 w-4 shrink-0 text-[var(--status-success-fg)]" />
                <span class="truncate">{{ t('chat.browsePhotosInChat') }}</span>
              </Button>
            </div>
          </div>

          <!-- Band 4: Recent Hydrated Photos (shown when photos exist in current message window) -->
          <template v-if="recentChatPhotos.length > 0">
            <Separator />

            <div class="space-y-2.5">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[12px] text-[var(--fg-tertiary)] font-medium">
                  {{ t('chat.recentPhotos') }}
                </span>
                <button
                  type="button"
                  class="inline-flex cursor-pointer items-center gap-1 text-[12px] text-[var(--accent-soft-fg)] font-medium transition-opacity hover:opacity-80"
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
                  class="aspect-[4/3] cursor-pointer overflow-hidden border border-[var(--border-subtle)] rounded-[7px] bg-[var(--surface-subtle)] transition-opacity hover:opacity-85"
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
            </div>
          </template>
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
