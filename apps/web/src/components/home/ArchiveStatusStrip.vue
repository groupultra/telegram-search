<script setup lang="ts">
import { useChatStore, useSyncTaskStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import { useArchiveStatusStore } from '@/stores/archive-status'

const emit = defineEmits<{
  scopeChat: [chatId: number]
  openChat: [chatId: number]
}>()

const { t } = useI18n()
const router = useRouter()
const chatStore = useChatStore()
const syncTaskStore = useSyncTaskStore()
const archiveStatus = useArchiveStatusStore()

const { chats } = storeToRefs(chatStore)
const { currentTask, currentTaskProgress } = storeToRefs(syncTaskStore)
const isTaskInProgress = computed(() =>
  !!currentTask.value && currentTaskProgress.value >= 0 && currentTaskProgress.value < 100,
)
const totalProgress = computed(() => currentTaskProgress.value)
const {
  effectiveTotalMessages,
  indexedChatCount,
  archiveSpanLabel,
  uptimeLabel,
  serverOnline,
} = storeToRefs(archiveStatus)

const indexedDisplayChats = computed(() => {
  if (indexedChatCount.value > 0)
    return `${indexedChatCount.value} / ${chats.value.length}`
  return String(chats.value.length)
})

const recentChats = computed(() => chats.value.slice(0, 6))
</script>

<template>
  <div class="max-w-[660px] w-full space-y-6">
    <!-- Pure typographic telemetry strip (zero cards, zero boxes) -->
    <div class="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-[var(--border-subtle)] pt-5 sm:grid-cols-4">
      <div class="min-w-0">
        <p class="text-[11px] text-[var(--fg-tertiary)] tracking-[0.04em] uppercase">
          {{ t('home.indexedMessages') }}
        </p>
        <p class="mt-1 text-[17px] text-[var(--fg-primary)] font-medium tracking-[-0.02em] tabular-nums">
          {{ effectiveTotalMessages.toLocaleString() }}
        </p>
      </div>

      <div class="min-w-0">
        <p class="text-[11px] text-[var(--fg-tertiary)] tracking-[0.04em] uppercase">
          {{ t('home.indexedChats') }}
        </p>
        <p class="mt-1 text-[17px] text-[var(--fg-primary)] font-medium tracking-[-0.02em] tabular-nums">
          {{ indexedDisplayChats }}
        </p>
      </div>

      <div class="min-w-0">
        <p class="text-[11px] text-[var(--fg-tertiary)] tracking-[0.04em] uppercase">
          {{ t('home.archiveSpan') }}
        </p>
        <p class="mt-1 truncate text-[15px] text-[var(--fg-primary)] font-medium leading-[25px] tracking-[-0.01em] tabular-nums">
          {{ archiveSpanLabel }}
        </p>
      </div>

      <div class="min-w-0">
        <p class="text-[11px] text-[var(--fg-tertiary)] tracking-[0.04em] uppercase">
          {{ isTaskInProgress ? t('sync.sync') : t('home.uptime') }}
        </p>
        <button
          v-if="isTaskInProgress"
          type="button"
          class="mt-1 inline-flex cursor-pointer items-center gap-1.5 text-[15px] text-[var(--status-success-fg)] font-medium leading-[25px] tabular-nums hover:underline"
          @click="router.push('/sync')"
        >
          <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--status-success)]" />
          <span>{{ Math.round(totalProgress) }}%</span>
        </button>
        <div
          v-else
          class="mt-1 flex items-center gap-1.5 text-[15px] text-[var(--fg-primary)] font-medium leading-[25px] tabular-nums"
        >
          <span
            class="h-1.5 w-1.5 shrink-0 rounded-full"
            :class="serverOnline === false ? 'bg-[var(--fg-quaternary)]' : 'bg-[var(--status-success)]'"
          />
          <span class="truncate">{{ uptimeLabel || t('home.online') }}</span>
        </div>
      </div>
    </div>

    <!-- Whisper-quiet recent chats quick-jump row -->
    <div v-if="recentChats.length > 0" class="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
      <span class="text-[11px] text-[var(--fg-quaternary)] tracking-[0.04em] uppercase">
        {{ t('home.recentChats') }}
      </span>
      <button
        v-for="chat in recentChats"
        :key="chat.id"
        type="button"
        class="max-w-[160px] cursor-pointer truncate text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)]"
        :title="chat.name"
        @click="emit('scopeChat', chat.id)"
        @dblclick="emit('openChat', chat.id)"
      >
        {{ chat.name }}
      </button>
    </div>
  </div>
</template>
