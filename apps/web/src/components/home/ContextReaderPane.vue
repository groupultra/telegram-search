<script setup lang="ts">
import type { CoreMessage } from '@tg-search/core/types'

import { useChatStore, useMessageStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import EntityAvatar from '../avatar/EntityAvatar.vue'
import VirtualMessageList from '../VirtualMessageList.vue'

import { ActionIcon } from '../ui/ActionIcon'

export interface ContextTarget {
  chatId: string
  messageId: string
  messageUuid?: string
  chatName?: string
}

const props = defineProps<{
  target: ContextTarget
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useI18n()
const router = useRouter()
const chatStore = useChatStore()
const messageStore = useMessageStore()
const { sortedMessageArray } = storeToRefs(messageStore)

const isLoading = ref(false)
const contextMessages = ref<CoreMessage[]>([])
const virtualListRef = ref<InstanceType<typeof VirtualMessageList>>()

const chatInfo = computed(() => chatStore.getChat(props.target.chatId))
const displayTitle = computed(() =>
  chatInfo.value?.name || props.target.chatName || `Chat ${props.target.chatId}`,
)

async function scrollToTarget() {
  await nextTick()
  const targetUuid = props.target.messageUuid
    ?? contextMessages.value.find(m => m.platformMessageId === props.target.messageId)?.uuid
  if (targetUuid) {
    await nextTick()
    virtualListRef.value?.scrollToMessage(targetUuid)
  }
}

async function loadContext() {
  const cached = sortedMessageArray.value.filter(
    msg => String(msg.chatId) === String(props.target.chatId),
  )
  if (cached.length > 0) {
    contextMessages.value = cached
    void scrollToTarget()
  }

  isLoading.value = cached.length === 0
  try {
    const loaded = await Promise.race([
      messageStore.loadMessageContext(props.target.chatId, props.target.messageId, {
        before: 30,
        after: 30,
        limit: 200,
      }),
      new Promise<CoreMessage[]>(resolve => window.setTimeout(() => resolve([]), 2500)),
    ])

    if (loaded.length > 0) {
      contextMessages.value = loaded
      await scrollToTarget()
    }
  }
  catch {
    // Keep already-hydrated cached messages if remote context fetch is unavailable
  }
  finally {
    isLoading.value = false
  }
}

watch(
  () => [props.target.chatId, props.target.messageId, props.target.messageUuid],
  () => {
    void loadContext()
  },
  { immediate: true },
)

watch(sortedMessageArray, (next) => {
  if (contextMessages.value.length > 0)
    return
  const matching = next.filter(msg => String(msg.chatId) === String(props.target.chatId))
  if (matching.length > 0) {
    contextMessages.value = matching
    void scrollToTarget()
  }
})

function openFullChat() {
  void router.push({
    path: `/chat/${props.target.chatId}`,
    query: {
      messageId: props.target.messageId,
      ...(props.target.messageUuid ? { messageUuid: props.target.messageUuid } : {}),
    },
  })
}
</script>

<template>
  <aside
    class="h-full min-h-0 flex flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-canvas)]/45"
    aria-label="Message Context"
  >
    <!-- Minimal Pane Header -->
    <div class="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
      <div class="min-w-0 flex items-center gap-2.5">
        <EntityAvatar
          :id="Number(props.target.chatId) || 0"
          entity="other"
          entity-type="chat"
          :file-id="chatInfo?.avatarFileId"
          :name="displayTitle"
          size="xs"
          class="shrink-0"
        />
        <div class="min-w-0">
          <p class="truncate text-[13px] text-[var(--fg-primary)] font-medium leading-tight">
            {{ displayTitle }}
          </p>
          <p class="mt-0.5 text-[11px] text-[var(--fg-tertiary)] leading-none">
            {{ t('home.contextTitle') }}
          </p>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1 rounded-[7px] px-2 py-1 text-xs text-[var(--fg-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
          @click="openFullChat"
        >
          <span>{{ t('home.openFullChat') }}</span>
          <span class="i-lucide-arrow-up-right h-3 w-3" />
        </button>

        <ActionIcon
          icon="i-lucide-x"
          size="sm"
          :title="t('home.closeContext')"
          @click="emit('close')"
        />
      </div>
    </div>

    <!-- Context Message Stream -->
    <div class="relative min-h-0 flex-1 overflow-hidden">
      <div
        v-if="isLoading && contextMessages.length === 0"
        class="h-full flex items-center justify-center gap-2 text-xs text-[var(--fg-tertiary)]"
      >
        <span class="i-lucide-loader-2 h-3.5 w-3.5 animate-spin" />
        <span>{{ t('home.loadingContext') }}</span>
      </div>

      <VirtualMessageList
        v-else
        ref="virtualListRef"
        :messages="contextMessages"
        :auto-scroll-to-bottom="false"
      />
    </div>
  </aside>
</template>
