<script setup lang="ts">
import { useChatStore, useSyncTaskStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import { useArchiveStatusStore } from '@/stores/archive-status'

const { t } = useI18n()
const router = useRouter()
const chatStore = useChatStore()
const syncTaskStore = useSyncTaskStore()
const archiveStatus = useArchiveStatusStore()

const { chats } = storeToRefs(chatStore)
const { currentTask, currentTaskProgress } = storeToRefs(syncTaskStore)
const {
  effectiveTotalMessages,
  indexedChatCount,
  archiveSpanLabel,
  uptimeLabel,
  serverOnline,
} = storeToRefs(archiveStatus)

const isTaskInProgress = computed(() =>
  !!currentTask.value && currentTaskProgress.value >= 0 && currentTaskProgress.value < 100,
)

const indexedDisplayChats = computed(() => {
  if (indexedChatCount.value > 0)
    return `${indexedChatCount.value} / ${chats.value.length}`
  return String(chats.value.length)
})
</script>

<template>
  <!-- Right Folio 2×2 typographic status grid: 40px tabular numerals at x=840 and x=1120 (pl-120px inside right 720px half) -->
  <div class="grid grid-cols-2 gap-x-10 gap-y-12 md:gap-x-16 md:gap-y-14">
    <div class="min-w-0">
      <p class="text-[32px] text-[var(--fg-primary)] font-normal leading-none tracking-[-0.03em] tabular-nums md:text-[40px]">
        {{ effectiveTotalMessages.toLocaleString() }}
      </p>
      <p class="mt-2.5 text-[12px] text-[var(--fg-tertiary)]">
        {{ t('home.indexedMessages') }}
      </p>
    </div>

    <div class="min-w-0">
      <p class="text-[32px] text-[var(--fg-primary)] font-normal leading-none tracking-[-0.03em] tabular-nums md:text-[40px]">
        {{ indexedDisplayChats }}
      </p>
      <p class="mt-2.5 text-[12px] text-[var(--fg-tertiary)]">
        {{ t('home.indexedChats') }}
      </p>
    </div>

    <div class="min-w-0">
      <p class="whitespace-nowrap text-[19px] text-[var(--fg-primary)] font-normal leading-[32px] tracking-[-0.02em] tabular-nums md:text-[28px] md:leading-[40px]">
        {{ archiveSpanLabel }}
      </p>
      <p class="mt-2.5 text-[12px] text-[var(--fg-tertiary)]">
        {{ t('home.archiveSpan') }}
      </p>
    </div>

    <div class="min-w-0">
      <button
        v-if="isTaskInProgress"
        type="button"
        class="inline-flex cursor-pointer items-center gap-2.5 text-[32px] text-[var(--accent-soft-fg)] font-normal leading-none tracking-[-0.03em] tabular-nums md:text-[40px] hover:opacity-80"
        @click="router.push('/sync')"
      >
        <span>{{ Math.round(currentTaskProgress) }}%</span>
      </button>
      <div
        v-else
        class="flex items-center gap-2.5 text-[32px] text-[var(--fg-primary)] font-normal leading-none tracking-[-0.03em] tabular-nums md:text-[40px]"
      >
        <span
          class="h-2 w-2 shrink-0 rounded-full"
          :class="serverOnline === false ? 'bg-[var(--fg-quaternary)]' : 'bg-[var(--status-success)]'"
        />
        <span>{{ uptimeLabel || t('home.online') }}</span>
      </div>
      <p class="mt-2.5 text-[12px] text-[var(--fg-tertiary)]">
        {{ isTaskInProgress ? t('sync.syncing') : t('home.uptime') }}
      </p>
    </div>
  </div>
</template>
