<script setup lang="ts">
import type { CoreMessage } from '@tg-search/core/types'

import { formatMessageTimestamp } from '@tg-search/client'
import { useClipboard } from '@vueuse/core'
import { onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import EntityAvatar from '../avatar/EntityAvatar.vue'

const props = withDefaults(defineProps<{
  messages: CoreMessage[]
  keyword: string
  hasMore?: boolean
  isLoadingMore?: boolean
}>(), {
  hasMore: false,
  isLoadingMore: false,
})

const emit = defineEmits<{
  loadMore: []
  navigate: []
}>()

const router = useRouter()
const listRef = ref<HTMLElement | null>(null)
const { copy } = useClipboard()

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' } as Record<string, string>)[c])
}

function highlightKeyword(text: string, keyword: string) {
  const safe = escapeHtml(text)
  if (!keyword)
    return safe
  const escaped = escapeHtml(keyword).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(`(${escaped})`, 'gi')
  return safe.replace(regex, '<mark class="rounded-[3px] bg-[var(--accent-soft)] px-0.5 text-[var(--accent-soft-fg)] font-medium">$1</mark>')
}

function copyMessageLink(message: CoreMessage) {
  copy(`https://t.me/c/${message.chatId}/${message.platformMessageId}`)
}

function navigateToMessage(message: CoreMessage) {
  emit('navigate')
  router.push({
    path: `/chat/${message.chatId}`,
    query: {
      messageId: message.platformMessageId,
      messageUuid: message.uuid,
    },
  })
}

function onScroll() {
  const el = listRef.value
  if (!el || !props.hasMore || props.isLoadingMore)
    return

  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
  if (distanceFromBottom < 200) {
    emit('loadMore')
  }
}

onMounted(() => {
  listRef.value?.addEventListener('scroll', onScroll, { passive: true })
})

onUnmounted(() => {
  listRef.value?.removeEventListener('scroll', onScroll)
})
</script>

<template>
  <ul ref="listRef" class="h-full flex flex-col overflow-y-auto p-1.5 md:max-h-[460px]">
    <li
      v-for="item in props.messages"
      :key="item.uuid"
      class="group relative flex cursor-pointer items-start gap-3 rounded-[10px] px-3 py-2.5 transition-colors duration-150 hover:bg-[var(--surface-hover)]"
      tabindex="0"
      @keydown.enter="copyMessageLink(item)"
      @click="navigateToMessage(item)"
    >
      <div class="shrink-0 pt-0.5">
        <EntityAvatar
          :id="item.fromId"
          entity="other"
          entity-type="user"
          :name="item.fromName"
          size="sm"
        />
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex items-baseline justify-between gap-2">
          <span class="truncate text-[13.5px] text-[var(--fg-primary)] font-medium">
            {{ item.fromName }}
          </span>
          <span class="shrink-0 text-[11px] text-[var(--fg-quaternary)] tabular-nums">
            {{ formatMessageTimestamp(item.platformTimestamp) }}
          </span>
        </div>
        <div
          class="line-clamp-2 mt-0.5 whitespace-pre-wrap break-words text-[13px] text-[var(--fg-secondary)] leading-relaxed"
          v-html="highlightKeyword(item.content, props.keyword)"
        />
        <div class="mt-1 flex items-center gap-1 text-[11px] text-[var(--fg-quaternary)] font-mono">
          <span>#{{ item.platformMessageId }}</span>
        </div>
      </div>
    </li>

    <li v-if="isLoadingMore" class="flex items-center justify-center py-4">
      <span class="i-lucide-loader-2 h-4 w-4 animate-spin text-[var(--accent-soft-fg)]" />
    </li>
  </ul>
</template>
