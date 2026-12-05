<script setup lang="ts">
import type { CoreMessage } from '@tg-search/core/types'

import { useBridge, useChatStore, useMessageStore, useSessionStore } from '@tg-search/client'
import { CoreEventType } from '@tg-search/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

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
  <div class="h-full min-h-0 flex flex-col overflow-hidden bg-[var(--surface-panel)]">
    <!-- Right-pane single-line chat title (Search / Ask AI mode only; aligned to y=32 baseline, zero subtitle/buttons) -->
    <div
      v-if="props.showChatLinkHeader"
      class="h-16 flex shrink-0 items-center justify-between px-5 md:px-[40px]"
    >
      <div class="min-w-0 flex items-center gap-3">
        <button
          type="button"
          class="inline-flex cursor-pointer items-center justify-center text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] md:hidden"
          @click="emit('closeMobile')"
        >
          <span class="i-lucide-arrow-left h-4.5 w-4.5" />
        </button>

        <button
          type="button"
          class="cursor-pointer truncate text-[15px] text-[var(--fg-primary)] font-medium transition-opacity hover:opacity-70"
          @click="openInChats"
        >
          {{ displayTitle }}
        </button>
      </div>
    </div>

    <!-- Compact bar for mobile (<md) and tablet margin-drawer opener (md..xl); zero bar on xl desktop -->
    <div
      v-else-if="props.showMobileHeader"
      class="h-11 flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4 md:h-12 md:border-b-0 md:px-[40px] xl:hidden"
    >
      <button
        type="button"
        class="inline-flex cursor-pointer items-center text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] md:hidden"
        @click="emit('closeMobile')"
      >
        <span class="i-lucide-arrow-left h-4.5 w-4.5" />
      </button>
      <span class="truncate px-3 text-[15px] text-[var(--fg-primary)] font-medium md:px-0">
        {{ displayTitle }}
      </span>
      <button
        type="button"
        class="inline-flex cursor-pointer items-center text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
        @click="emit('openMobileMeta')"
      >
        <span class="i-lucide-more-horizontal h-4.5 w-4.5" />
      </button>
    </div>

    <!-- Unified Message Stream (fixed 640px inner measure) -->
    <div class="relative min-h-0 flex-1 overflow-hidden">
      <div
        v-if="isLoading && renderedMessages.length === 0"
        class="h-full flex items-center justify-center text-[13px] text-[var(--fg-tertiary)]"
      >
        {{ t('home.loadingContext') }}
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
        :content-padding-class="props.showComposer ? 'px-5 pb-16 pt-6 md:px-[40px]' : 'px-5 pb-10 pt-2 md:px-[40px]'"
      />
    </div>

    <!-- Minimal Bottom Underline Reply Input (Chats only; send arrow appears only when typing) -->
    <div
      v-if="props.showComposer"
      class="shrink-0 px-5 pb-5 pt-2 md:px-[40px]"
    >
      <div class="mx-auto max-w-[640px] flex items-center gap-3 border-b border-[var(--border-subtle)] pb-2 transition-colors focus-within:border-[var(--fg-primary)]">
        <input
          v-model="replyInput"
          type="text"
          :placeholder="t('chat.typeAMessage')"
          class="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)]"
          @keydown="handleReplyKeydown"
        >
        <button
          v-if="replyInput.trim().length > 0"
          type="button"
          class="h-7 w-7 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--accent-solid)] text-[var(--accent-fg)] transition-opacity hover:opacity-90"
          @click="sendReply"
        >
          <span class="i-lucide-arrow-up h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  </div>
</template>
