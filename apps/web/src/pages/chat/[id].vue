<script setup lang="ts">
import type { CoreDialog, CoreMessage } from '@tg-search/core/types'
import type { Ref } from 'vue'

import { useBridge, useChatStore, useMessageStore, useSessionStore, useSettingsStore } from '@tg-search/client'
import { CoreEventType } from '@tg-search/core'
import { storeToRefs } from 'pinia'
import { computed, inject, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import EntityAvatar from '../../components/avatar/EntityAvatar.vue'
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
const id = route.params.id

const isChatSidebarCollapsed = inject<Ref<boolean>>('isChatSidebarCollapsed', ref(false))
const toggleChatSidebar = inject<() => void>('toggleChatSidebar', () => {})

const chatStore = useChatStore()
const messageStore = useMessageStore()
const bridge = useBridge()
const { debugMode } = storeToRefs(useSettingsStore())
const { activeSessionId } = storeToRefs(useSessionStore())

const { sortedMessageIds, messageWindow, sortedMessageArray } = storeToRefs(messageStore)
const currentChat = computed<CoreDialog | undefined>(() => chatStore.getChat(id.toString()))
const chatTelegramLink = computed(() => {
  if (!currentChat.value)
    return null
  return getChatLink(currentChat.value)
})

const messageFetchLimit = 50
const messageWindowSize = 500
const { isLoading: isLoadingMessages, fetchMessages } = messageStore.useFetchMessages(id.toString(), messageWindowSize)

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

onMounted(async () => {
  const initialMessageId = targetMessageParams.value.messageId

  if (typeof initialMessageId === 'string' && initialMessageId.length > 0) {
    await openMessageContext(initialMessageId, targetMessageParams.value.messageUuid)
  }

  if (!isContextMode.value && sortedMessageIds.value.length === 0) {
    await loadOlderMessages()
  }
})

watch(
  () => activeSessionId.value,
  async () => {
    if (!id)
      return

    isContextMode.value = false
    messageStore.replaceMessages([], { chatId: id.toString(), limit: messageWindowSize })
    await loadOlderMessages()
  },
)

async function loadOlderMessages(): Promise<'fetched' | 'skipped'> {
  if (isContextMode.value || isLoadingOlder.value)
    return 'skipped'

  isLoadingOlder.value = true
  try {
    await fetchMessages(messageFetchLimit, 'older')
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
  if (!currentMaxId || currentMaxId === -Infinity) {
    return 'skipped'
  }

  isLoadingNewer.value = true
  try {
    await fetchMessages(messageFetchLimit, 'newer')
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
    chatId: id.toString(),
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

function openGlobalSearch() {
  window.dispatchEvent(new Event('tg-search:open-global-search'))
}

async function openMessageContext(messageId: string, messageUuid?: string) {
  if (!messageId || isContextLoading.value)
    return

  isContextLoading.value = true
  isContextMode.value = true

  try {
    const messages = await messageStore.loadMessageContext(id.toString(), messageId, {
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
      messageStore.replaceMessages([], { chatId: id.toString(), limit: messageWindowSize })
      await loadOlderMessages()
    }
  },
)
</script>

<template>
  <div class="relative h-full flex flex-col bg-[var(--surface-panel)]">
    <!-- Debug Panel -->
    <div
      v-if="debugMode"
      class="absolute right-4 top-16 z-30 w-64 flex flex-col gap-2 border border-[var(--border-default)] rounded-[12px] bg-[var(--surface-elevated)] p-3 text-xs text-[var(--fg-secondary)] font-mono shadow-[var(--shadow-md)]"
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

    <!-- Chat Header -->
    <header class="h-13 flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-panel)]/90 px-3.5 backdrop-blur-md md:px-5">
      <div class="min-w-0 flex flex-1 items-center gap-2.5">
        <!-- Mobile back button -->
        <ActionIcon
          icon="i-lucide-arrow-left"
          size="sm"
          class="md:hidden"
          :title="t('common.back')"
          @click="router.push('/chats')"
        />

        <!-- Desktop expand chat list button when collapsed -->
        <ActionIcon
          v-if="isChatSidebarCollapsed"
          icon="i-lucide-panel-left-open"
          size="sm"
          class="hidden md:inline-flex"
          :title="t('nav.expandSidebar')"
          @click="toggleChatSidebar"
        />

        <ContextMenu v-if="currentChat && currentChat.id != null">
          <ContextMenuTrigger>
            <div :class="chatTelegramLink ? 'cursor-context-menu' : ''">
              <EntityAvatar
                :id="currentChat.id"
                entity="other"
                entity-type="chat"
                :file-id="currentChat?.avatarFileId"
                :name="currentChat?.name"
                size="sm"
              />
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent v-if="chatTelegramLink">
            <ContextMenuItem @select="openTelegram">
              <span class="i-lucide-external-link h-3.5 w-3.5 text-[var(--fg-secondary)]" />
              <span>{{ t('messages.openInTelegram') }}</span>
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>

        <div class="min-w-0">
          <h2 class="truncate text-[14.5px] text-[var(--fg-primary)] font-semibold leading-tight tracking-[-0.01em]">
            {{ currentChat?.name }}
          </h2>
          <p v-if="currentChat?.id" class="mt-0.5 truncate text-[11px] text-[var(--fg-tertiary)] leading-none font-mono">
            ID {{ currentChat.id }}
          </p>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-1.5">
        <SummaryDialog :chat-id="id.toString()">
          <template #default="{ open }">
            <Button
              icon="i-lucide-sparkles"
              variant="outline"
              size="sm"
              @click="open"
            >
              {{ t('chat.summarize') }}
            </Button>
          </template>
        </SummaryDialog>

        <ActionIcon
          icon="i-lucide-search"
          size="sm"
          :title="t('chat.search')"
          data-search-button
          @click="openGlobalSearch"
        />
      </div>
    </header>

    <!-- Message Stream -->
    <div class="relative min-h-0 flex-1 overflow-hidden">
      <VirtualMessageList
        ref="virtualListRef"
        :messages="sortedMessageArray"
        :on-scroll-to-top="loadOlderMessages"
        :on-scroll-to-bottom="loadNewerMessages"
        :auto-scroll-to-bottom="!isContextMode"
        :debug="debugMode"
      />

      <!-- Floating Bottom Composer Dock with subtle fade -->
      <div class="pointer-events-none absolute inset-x-0 bottom-0 z-20 from-[var(--surface-panel)] via-[var(--surface-panel)]/90 to-transparent bg-gradient-to-t px-4 pb-3.5 pt-6 md:px-7">
        <div class="pointer-events-auto mx-auto max-w-[820px]">
          <MessageComposer
            v-model="messageInput"
            :placeholder="t('chat.typeAMessage')"
            :submit-on-enter="false"
            :submit-on-shift-enter="true"
            @submit="sendMessage"
          >
            <template #leading>
              <ActionIcon icon="i-lucide-smile" size="sm" title="Emoji" />
            </template>
            <template #trailing>
              <ActionIcon icon="i-lucide-paperclip" size="sm" title="Attachment" />
            </template>
          </MessageComposer>
        </div>
      </div>
    </div>
  </div>
</template>
