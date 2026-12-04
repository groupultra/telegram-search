<script setup lang="ts">
import type { CoreDialog, CoreMessage } from '@tg-search/core/types'

import { useBridge, useChatStore, useMessageStore, useSessionStore, useSettingsStore } from '@tg-search/client'
import { CoreEventType } from '@tg-search/core'
import { useStorage } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import EntityAvatar from '../../components/avatar/EntityAvatar.vue'
import ChatListSection from '../../components/layout/ChatListSection.vue'
import MinimalNav from '../../components/layout/MinimalNav.vue'
import SummaryDialog from '../../components/SummaryDialog.vue'
import VirtualMessageList from '../../components/VirtualMessageList.vue'

import { ActionIcon } from '../../components/ui/ActionIcon'
import { Button } from '../../components/ui/Button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '../../components/ui/ContextMenu'
import { MessageComposer } from '../../components/ui/MessageComposer'
import { getChatLink } from '../../utils/telegram-links'

const { t } = useI18n()
const router = useRouter()
const route = useRoute('/chat/:id')
const chatId = computed(() => String(route.params.id))

const showChatDrawer = useStorage('tg-search:chat-reader-drawer', false)
const chatSearchQuery = ref('')

const chatStore = useChatStore()
const messageStore = useMessageStore()
const bridge = useBridge()
const { debugMode } = storeToRefs(useSettingsStore())
const { activeSessionId } = storeToRefs(useSessionStore())

const { sortedMessageIds, messageWindow, sortedMessageArray } = storeToRefs(messageStore)
const currentChat = computed<CoreDialog | undefined>(() => chatStore.getChat(chatId.value))
const chatTelegramLink = computed(() => {
  if (!currentChat.value)
    return null
  return getChatLink(currentChat.value)
})

const messageFetchLimit = 50
const messageWindowSize = 500
const fetchHandle = computed(() => messageStore.useFetchMessages(chatId.value, messageWindowSize))
const isLoadingMessages = computed(() => fetchHandle.value.isLoading.value)

const isLoadingOlder = ref(false)
const isLoadingNewer = ref(false)
const virtualListRef = ref<InstanceType<typeof VirtualMessageList>>()
const messageInput = ref('')
const isContextMode = ref(false)
const isContextLoading = ref(false)

const targetMessageParams = computed(() => ({
  messageId: route.query.messageId as string | undefined,
  messageUuid: route.query.messageUuid as string | undefined,
}))

async function loadOlderMessages(): Promise<'fetched' | 'skipped'> {
  if (isContextMode.value || isLoadingOlder.value)
    return 'skipped'

  isLoadingOlder.value = true
  try {
    await fetchHandle.value.fetchMessages(messageFetchLimit, 'older')
    return 'fetched'
  }
  finally {
    isLoadingOlder.value = false
  }
}

async function loadNewerMessages(): Promise<'fetched' | 'skipped'> {
  if (isContextMode.value || isLoadingNewer.value)
    return 'skipped'

  const currentMaxId = messageWindow.value?.maxId
  if (!currentMaxId || currentMaxId === -Infinity)
    return 'skipped'

  isLoadingNewer.value = true
  try {
    await fetchHandle.value.fetchMessages(messageFetchLimit, 'newer')
    return 'fetched'
  }
  finally {
    isLoadingNewer.value = false
  }
}

function sendMessage() {
  if (!messageInput.value.trim())
    return

  bridge.sendEvent(CoreEventType.MessageSend, {
    chatId: chatId.value,
    content: messageInput.value,
  })
  messageInput.value = ''
  toast.success(t('chat.messageSent'))
}

function openTelegram() {
  if (chatTelegramLink.value) {
    window.open(chatTelegramLink.value, '_self')
  }
}

function searchInThisChat() {
  void router.push({
    path: '/',
    query: { chatIds: chatId.value },
  })
}

function askAiAboutThisChat() {
  void router.push({
    path: '/',
    query: { mode: 'ask', chatIds: chatId.value },
  })
}

async function openMessageContext(messageId: string, messageUuid?: string) {
  if (!messageId || isContextLoading.value)
    return

  isContextLoading.value = true
  isContextMode.value = true

  try {
    const messages = await messageStore.loadMessageContext(chatId.value, messageId, {
      before: 40,
      after: 40,
      limit: messageWindowSize,
    })

    if (messages.length === 0) {
      isContextMode.value = false
      toast.warning(t('search.noRelatedMessages'))
      await loadOlderMessages()
      return
    }

    await nextTick()

    const targetUuid = messageUuid
      ?? messages.find((msg: CoreMessage) => msg.platformMessageId === messageId)?.uuid

    if (targetUuid) {
      await nextTick()
      virtualListRef.value?.scrollToMessage(targetUuid)
    }
  }
  finally {
    isContextLoading.value = false
  }
}

async function initChatView() {
  const initialMessageId = targetMessageParams.value.messageId
  if (typeof initialMessageId === 'string' && initialMessageId.length > 0) {
    await openMessageContext(initialMessageId, targetMessageParams.value.messageUuid)
    return
  }

  isContextMode.value = false
  if (sortedMessageIds.value.length === 0) {
    await loadOlderMessages()
  }
}

onMounted(() => {
  void initChatView()
})

watch(chatId, async (nextId, prevId) => {
  if (!nextId || nextId === prevId)
    return
  isContextMode.value = false
  messageStore.replaceMessages([], { chatId: nextId, limit: messageWindowSize })
  await initChatView()
})

watch(
  () => activeSessionId.value,
  async () => {
    if (!chatId.value)
      return
    isContextMode.value = false
    messageStore.replaceMessages([], { chatId: chatId.value, limit: messageWindowSize })
    await loadOlderMessages()
  },
)

watch(
  () => [targetMessageParams.value.messageId, targetMessageParams.value.messageUuid],
  async ([newMessageId, newMessageUuid], [oldMessageId]) => {
    if (newMessageId === oldMessageId)
      return
    if (typeof newMessageId === 'string' && newMessageId.length > 0) {
      await openMessageContext(newMessageId, typeof newMessageUuid === 'string' ? newMessageUuid : undefined)
    }
    else if (oldMessageId) {
      isContextMode.value = false
      messageStore.replaceMessages([], { chatId: chatId.value, limit: messageWindowSize })
      await loadOlderMessages()
    }
  },
)
</script>

<template>
  <div class="h-full flex flex-col overflow-hidden bg-[var(--surface-panel)]">
    <!-- Single unified minimal bar: nav on left, active chat identity in center, contextual actions on right -->
    <MinimalNav compact bordered>
      <template #center>
        <div class="min-w-0 flex items-center gap-2.5">
          <ActionIcon
            icon="i-lucide-arrow-left"
            size="sm"
            class="md:hidden"
            :title="t('common.back')"
            @click="router.push('/chats')"
          />

          <ActionIcon
            :icon="showChatDrawer ? 'i-lucide-panel-left-close' : 'i-lucide-panel-left-open'"
            size="sm"
            class="hidden md:inline-flex"
            :title="showChatDrawer ? t('nav.collapseSidebar') : t('nav.expandSidebar')"
            @click="showChatDrawer = !showChatDrawer"
          />

          <ContextMenu v-if="currentChat && currentChat.id != null">
            <ContextMenuTrigger>
              <div class="flex items-center gap-2" :class="chatTelegramLink ? 'cursor-context-menu' : ''">
                <EntityAvatar
                  :id="currentChat.id"
                  entity="other"
                  entity-type="chat"
                  :file-id="currentChat.avatarFileId"
                  :name="currentChat.name"
                  size="xs"
                />
                <span class="max-w-[240px] truncate text-[13.5px] text-[var(--fg-primary)] font-medium sm:max-w-[360px]">
                  {{ currentChat.name }}
                </span>
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent v-if="chatTelegramLink">
              <ContextMenuItem @select="openTelegram">
                <span class="i-lucide-external-link h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                <span>{{ t('messages.openInTelegram') }}</span>
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        </div>
      </template>

      <template #right>
        <button
          type="button"
          class="cursor-pointer items-center gap-1 rounded-[7px] px-2 py-1 text-xs text-[var(--fg-tertiary)] transition-colors hidden sm:inline-flex hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
          @click="askAiAboutThisChat"
        >
          <span class="i-lucide-sparkles h-3.5 w-3.5" />
          <span>{{ t('home.askAction') }}</span>
        </button>

        <SummaryDialog :chat-id="chatId">
          <template #default="{ open }">
            <button
              type="button"
              class="cursor-pointer items-center gap-1 rounded-[7px] px-2 py-1 text-xs text-[var(--fg-tertiary)] transition-colors hidden md:inline-flex hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
              @click="open"
            >
              <span>{{ t('chat.summarize') }}</span>
            </button>
          </template>
        </SummaryDialog>

        <ActionIcon
          icon="i-lucide-search"
          size="sm"
          :title="t('chat.search')"
          data-search-button
          @click="searchInThisChat"
        />
      </template>
    </MinimalNav>

    <!-- Optional Collapsible Side Index + Full-Bleed Conversation Canvas -->
    <div class="relative min-h-0 flex flex-1 overflow-hidden">
      <aside
        v-if="showChatDrawer"
        class="w-[280px] shrink-0 overflow-hidden border-r border-[var(--border-subtle)] bg-[var(--surface-canvas)]/45 hidden md:flex md:flex-col"
      >
        <ChatListSection v-model:search-query="chatSearchQuery" class="flex-1 overflow-hidden" />
      </aside>

      <div class="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        <!-- Debug Panel -->
        <div
          v-if="debugMode"
          class="absolute right-4 top-4 z-30 w-64 flex flex-col gap-2 border border-[var(--border-default)] rounded-[12px] bg-[var(--surface-elevated)] p-3 text-xs text-[var(--fg-secondary)] font-mono shadow-[var(--shadow-md)]"
        >
          <span>Messages: {{ sortedMessageArray.length }}</span>
          <span>IDs: {{ sortedMessageIds[0] }} - {{ sortedMessageIds[sortedMessageIds.length - 1] }}</span>
          <span>Min/Max: {{ messageWindow?.minId }} / {{ messageWindow?.maxId }}</span>
          <div class="flex gap-1.5 pt-1">
            <Button size="sm" variant="secondary" :disabled="isLoadingOlder || isLoadingMessages" @click="loadOlderMessages">
              {{ t('chat.forceLoadOlder') }}
            </Button>
            <Button size="sm" variant="secondary" :disabled="isLoadingNewer || isLoadingMessages" @click="loadNewerMessages">
              {{ t('chat.forceLoadNewer') }}
            </Button>
          </div>
        </div>

        <VirtualMessageList
          ref="virtualListRef"
          :messages="sortedMessageArray"
          :on-scroll-to-top="loadOlderMessages"
          :on-scroll-to-bottom="loadNewerMessages"
          :auto-scroll-to-bottom="!isContextMode"
          :debug="debugMode"
        />

        <!-- Minimal Floating Composer -->
        <div class="pointer-events-none absolute inset-x-0 bottom-0 z-20 from-[var(--surface-panel)] via-[var(--surface-panel)]/90 to-transparent bg-gradient-to-t px-4 pb-3.5 pt-6 md:px-8">
          <div class="pointer-events-auto mx-auto max-w-[780px]">
            <MessageComposer
              v-model="messageInput"
              :placeholder="t('chat.typeAMessage')"
              :submit-on-enter="false"
              :submit-on-shift-enter="true"
              @submit="sendMessage"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
