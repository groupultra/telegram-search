<script setup lang="ts">
import type { CoreMessage } from '@tg-search/core/types'

import { useBridge, useChatStore, useMessageStore, useSessionStore } from '@tg-search/client'
import { CoreEventType } from '@tg-search/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import EntityAvatar from './avatar/EntityAvatar.vue'
import VirtualMessageList from './VirtualMessageList.vue'

const props = withDefaults(defineProps<{
  chatId: string
  targetMessageId?: string
  targetMessageUuid?: string
  chatNameFallback?: string
  citationMap?: Record<string, number>
  showChatLinkHeader?: boolean
  showComposer?: boolean
  showMobileHeader?: boolean
}>(), {
  showChatLinkHeader: false,
  showComposer: false,
  showMobileHeader: false,
})

const emit = defineEmits<{
  closeMobile: []
  openMobileMeta: []
}>()

const { t } = useI18n()
const router = useRouter()
const bridge = useBridge()
const chatStore = useChatStore()
const messageStore = useMessageStore()
const sessionStore = useSessionStore()

const { sortedMessageArray, messageWindow } = storeToRefs(messageStore)
const { activeSessionId } = storeToRefs(sessionStore)

const virtualListRef = ref<InstanceType<typeof VirtualMessageList>>()
const localMessages = ref<CoreMessage[]>([])
const isLoading = ref(false)
const isLoadingOlder = ref(false)
const isLoadingNewer = ref(false)
const isContextMode = ref(false)
const replyInput = ref('')

const chatInfo = computed(() => chatStore.getChat(props.chatId))
const displayTitle = computed(() =>
  chatInfo.value?.name || props.chatNameFallback || `Chat ${props.chatId}`,
)

// Keep the in-memory message window (500) much larger than the per-request fetch limit (50)
// so incremental scrolling does not evict messages currently in view and reintroduce scroll drift.
const messageFetchLimit = 50
const messageWindowSize = 500
const fetchHandle = computed(() => messageStore.useFetchMessages(props.chatId, messageWindowSize))
let hydrateSeq = 0
let pendingHydrateAfterOlder = false

const renderedMessages = computed<CoreMessage[]>(() => {
  if (props.targetMessageId && localMessages.value.length > 0) {
    return localMessages.value
  }
  const fromStore = sortedMessageArray.value.filter(m => String(m.chatId) === String(props.chatId))
  if (fromStore.length > 0) {
    return fromStore
  }
  return localMessages.value
})

async function scrollToTarget() {
  if (!props.targetMessageId && !props.targetMessageUuid)
    return
  await nextTick()
  const targetUuid = props.targetMessageUuid
    ?? renderedMessages.value.find(m => m.platformMessageId === props.targetMessageId)?.uuid
  if (targetUuid) {
    await nextTick()
    virtualListRef.value?.scrollToMessage(targetUuid)
  }
}

async function loadOlderMessages(): Promise<'fetched' | 'skipped'> {
  if (isContextMode.value || !props.chatId)
    return 'skipped'
  if (isLoadingOlder.value) {
    pendingHydrateAfterOlder = true
    return 'skipped'
  }
  const requestedChatId = props.chatId
  const handle = fetchHandle.value
  isLoadingOlder.value = true
  try {
    await handle.fetchMessages(messageFetchLimit, 'older')
    return 'fetched'
  }
  finally {
    isLoadingOlder.value = false
    if (pendingHydrateAfterOlder && props.chatId && props.chatId !== requestedChatId) {
      pendingHydrateAfterOlder = false
      void hydrateConversation()
    }
    else {
      pendingHydrateAfterOlder = false
    }
  }
}

async function loadNewerMessages(): Promise<'fetched' | 'skipped'> {
  if (isContextMode.value || isLoadingNewer.value || !props.chatId)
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

async function hydrateConversation() {
  if (!props.chatId)
    return

  const requestSeq = ++hydrateSeq
  const requestedChatId = props.chatId
  const requestedTargetId = props.targetMessageId
  const cached = sortedMessageArray.value.filter(m => String(m.chatId) === String(requestedChatId))

  if (requestedTargetId) {
    isContextMode.value = true
    if (cached.length > 0) {
      localMessages.value = cached
      void scrollToTarget()
    }
    isLoading.value = cached.length === 0
    try {
      const loaded = await Promise.race([
        messageStore.loadMessageContext(requestedChatId, requestedTargetId, {
          before: 30,
          after: 30,
          limit: 200,
        }),
        new Promise<CoreMessage[]>(resolve => window.setTimeout(() => resolve([]), 2500)),
      ])
      if (requestSeq !== hydrateSeq || props.chatId !== requestedChatId || props.targetMessageId !== requestedTargetId)
        return
      if (loaded.length > 0) {
        localMessages.value = loaded
        await scrollToTarget()
      }
    }
    catch {
      // Keep cached messages when offline/preview
    }
    finally {
      if (requestSeq === hydrateSeq)
        isLoading.value = false
    }
    return
  }

  isContextMode.value = false
  localMessages.value = cached
  // Initialize the chat window handle before checking cached messages so a prior chat's messages cannot suppress loading.
  const handle = fetchHandle.value
  if (cached.length === 0 && handle) {
    const outcome = await loadOlderMessages()
    if (outcome === 'skipped') {
      pendingHydrateAfterOlder = true
    }
  }
}

watch(
  () => [props.chatId, props.targetMessageId, props.targetMessageUuid, activeSessionId.value],
  () => {
    void hydrateConversation()
  },
  { immediate: true },
)

watch(sortedMessageArray, (next) => {
  const matching = next.filter(m => String(m.chatId) === String(props.chatId))
  if (matching.length > 0 && localMessages.value.length === 0) {
    localMessages.value = matching
    if (props.targetMessageId)
      void scrollToTarget()
  }
})

function openInChats() {
  void router.push({
    path: `/chat/${props.chatId}`,
    query: {
      ...(props.targetMessageId ? { messageId: props.targetMessageId } : {}),
      ...(props.targetMessageUuid ? { messageUuid: props.targetMessageUuid } : {}),
    },
  })
}

function sendReply() {
  const text = replyInput.value.trim()
  if (!text || !props.chatId)
    return

  bridge.sendEvent(CoreEventType.MessageSend, {
    chatId: props.chatId,
    content: text,
  })
  replyInput.value = ''
  toast.success(t('chat.messageSent'))
}

function handleReplyKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    sendReply()
  }
}
</script>

<template>
  <!-- Transparent by design: the caller decides whether this sits in a glass sheet or fills a mobile layer -->
  <div class="h-full min-h-0 flex flex-col overflow-hidden">
    <!-- Context header (Search / Ask AI): who this conversation is, and a way into the full chat -->
    <div
      v-if="props.showChatLinkHeader"
      class="h-16 flex shrink-0 items-center gap-3 border-b border-[var(--border-subtle)] pl-4 pr-3 md:pl-5"
    >
      <button
        type="button"
        class="spring-press h-8 w-8 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--fg-secondary)] hover:bg-[var(--surface-hover)] md:hidden"
        :aria-label="t('home.closeContext')"
        @click="emit('closeMobile')"
      >
        <span class="i-lucide-arrow-left h-4.5 w-4.5" />
      </button>

      <EntityAvatar
        :id="props.chatId"
        :key="props.chatId"
        entity="other"
        entity-type="chat"
        :file-id="chatInfo?.avatarFileId"
        :name="displayTitle"
        size="md"
        class="h-[38px] w-[38px] shrink-0 text-[15px]"
      />

      <div class="min-w-0 flex-1">
        <p class="truncate text-[15px] text-[var(--fg-primary)] font-semibold leading-[20px] tracking-[-0.01em]">
          {{ displayTitle }}
        </p>
        <p class="truncate text-[12px] text-[var(--fg-tertiary)]">
          {{ t('home.contextTitle') }}
        </p>
      </div>

      <button
        type="button"
        class="spring-press h-8.5 inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 text-[12.5px] text-[var(--accent-soft-fg)] font-medium hover:bg-[var(--accent-soft-hover)]"
        @click="openInChats"
      >
        <span>{{ t('home.openFullChat') }}</span>
        <span class="i-lucide-arrow-right h-3.5 w-3.5" />
      </button>
    </div>

    <!-- Chat header (Chats page): always shows who you are reading; the inspector button appears below xl -->
    <div
      v-else-if="props.showMobileHeader"
      class="h-16 flex shrink-0 items-center gap-3 border-b border-[var(--border-subtle)] pl-3 pr-3 md:pl-5"
    >
      <button
        type="button"
        class="spring-press h-8 w-8 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--fg-secondary)] hover:bg-[var(--surface-hover)] md:hidden"
        :aria-label="t('nav.chats')"
        @click="emit('closeMobile')"
      >
        <span class="i-lucide-arrow-left h-4.5 w-4.5" />
      </button>

      <EntityAvatar
        :id="props.chatId"
        :key="props.chatId"
        entity="other"
        entity-type="chat"
        :file-id="chatInfo?.avatarFileId"
        :name="displayTitle"
        size="md"
        class="h-[38px] w-[38px] shrink-0 text-[15px]"
      />

      <div class="min-w-0 flex-1">
        <p class="truncate text-[15px] text-[var(--fg-primary)] font-semibold leading-[20px] tracking-[-0.01em]">
          {{ displayTitle }}
        </p>
      </div>

      <button
        type="button"
        class="spring-press h-8 w-8 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--fg-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)] xl:hidden"
        :aria-label="t('chat.chatActions')"
        @click="emit('openMobileMeta')"
      >
        <span class="i-lucide-panel-right h-4 w-4" />
      </button>
    </div>

    <!-- Message stream on a faint dot grid (fixed 640px inner measure) -->
    <div class="dot-grid relative min-h-0 flex-1 overflow-hidden">
      <div
        v-if="isLoading && renderedMessages.length === 0"
        class="h-full flex items-center justify-center gap-2 text-[13px] text-[var(--fg-tertiary)]"
      >
        <span class="i-lucide-loader-2 h-3.5 w-3.5 animate-spin" />
        <span>{{ t('home.loadingContext') }}</span>
      </div>

      <VirtualMessageList
        v-else
        ref="virtualListRef"
        :messages="renderedMessages"
        :on-scroll-to-top="props.targetMessageId ? undefined : loadOlderMessages"
        :on-scroll-to-bottom="props.targetMessageId ? undefined : loadNewerMessages"
        :auto-scroll-to-bottom="!isContextMode"
        :citation-map="props.citationMap"
        :highlighted-message-id="props.targetMessageId"
        :content-padding-class="props.showComposer ? 'px-4 pb-6 pt-4 md:px-6' : 'px-4 pb-8 pt-3 md:px-6'"
      />
    </div>

    <!-- Reply capsule (Chats only) -->
    <div
      v-if="props.showComposer"
      class="shrink-0 border-t border-[var(--border-subtle)] px-3.5 py-3"
    >
      <div class="mx-auto max-w-[640px] flex items-center gap-2">
        <input
          v-model="replyInput"
          type="text"
          :placeholder="t('chat.typeAMessage')"
          :aria-label="t('chat.typeAMessage')"
          class="reply-input"
          @keydown="handleReplyKeydown"
        >
        <button
          type="button"
          class="spring-press bubble-own h-10 w-10 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full disabled:cursor-default disabled:opacity-35"
          :disabled="replyInput.trim().length === 0"
          :aria-label="t('chat.send')"
          @click="sendReply"
        >
          <span class="i-lucide-arrow-up h-4 w-4" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.reply-input {
  flex: 1;
  min-width: 0;
  height: 40px;
  padding: 0 16px;
  border: 1px solid var(--border-subtle);
  border-radius: 9999px;
  outline: 0;
  background: var(--surface-subtle);
  color: var(--fg-primary);
  font-size: 14px;
  transition:
    border-color 0.2s,
    box-shadow 0.3s;
}

.reply-input::placeholder {
  color: var(--fg-tertiary);
}

.reply-input:focus {
  border-color: var(--accent-solid);
  box-shadow: 0 0 0 4px var(--accent-soft);
}
</style>
