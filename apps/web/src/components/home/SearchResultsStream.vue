<script setup lang="ts">
import type { CoreRetrievalMessages, CoreRetrievalPhoto } from '@tg-search/core/types'

import type { HomeMode } from './UnifiedOmnibox.vue'

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import PhotoSearchResults from '../PhotoSearchResults.vue'

import { formatShortTime } from '../../utils/format-short-time'

export interface SearchSelectionTarget {
  chatId: string
  messageId: string
  messageUuid?: string
  chatName?: string
}

const props = withDefaults(defineProps<{
  keyword: string
  mode: HomeMode
  messages: CoreRetrievalMessages[]
  photos: CoreRetrievalPhoto[]
  isLoading: boolean
  isLoadingMoreMessages: boolean
  isLoadingMorePhotos: boolean
  messagesHasMore: boolean
  photosHasMore: boolean
  activeTarget?: SearchSelectionTarget | null
}>(), {
  activeTarget: null,
})

const emit = defineEmits<{
  selectTarget: [target: SearchSelectionTarget]
  escalateToAi: []
  loadMoreMessages: []
  loadMorePhotos: []
}>()

const { t, locale } = useI18n()

const showMessages = computed(() => props.mode === 'all' || props.mode === 'messages')
const showPhotos = computed(() => props.mode === 'all' || props.mode === 'photos')
const hasAnyResults = computed(() =>
  (showMessages.value && props.messages.length > 0)
  || (showPhotos.value && props.photos.length > 0),
)

function isSelected(item: CoreRetrievalMessages) {
  return props.activeTarget?.chatId === String(item.chatId)
    && props.activeTarget?.messageId === String(item.platformMessageId)
}

function selectMessage(item: CoreRetrievalMessages) {
  emit('selectTarget', {
    chatId: String(item.chatId),
    messageId: String(item.platformMessageId),
    messageUuid: item.uuid,
    chatName: item.chatName ?? undefined,
  })
}

function selectPhoto(photo: CoreRetrievalPhoto) {
  if (!photo.chatId || !photo.platformMessageId)
    return
  emit('selectTarget', {
    chatId: String(photo.chatId),
    messageId: String(photo.platformMessageId),
    messageUuid: photo.messageId ?? undefined,
  })
}

function formatTime(ts: number) {
  return formatShortTime(ts, { locale: locale.value, yesterdayLabel: t('nav.yesterday') })
}

function splitHighlight(text: string): { text: string, match: boolean }[] {
  const kw = props.keyword.trim()
  if (!kw)
    return [{ text, match: false }]
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'))
  return parts.filter(Boolean).map(part => ({
    text: part,
    match: part.toLowerCase() === kw.toLowerCase(),
  }))
}
</script>

<template>
  <div class="pb-12 pt-2">
    <!-- Minimal in-place loading -->
    <div
      v-if="props.isLoading && !hasAnyResults"
      class="px-5 py-8 text-[13px] text-[var(--fg-tertiary)] md:pl-[96px] md:pr-[64px]"
    >
      {{ t('common.loading') }}
    </div>

    <!-- Minimal empty message -->
    <div
      v-else-if="!props.isLoading && !hasAnyResults"
      class="px-5 py-10 space-y-2 md:pl-[96px] md:pr-[64px]"
    >
      <p class="text-[15px] text-[var(--fg-secondary)]">
        {{ t('home.noResultsTitle') }}
      </p>
      <button
        type="button"
        class="cursor-pointer text-[13px] text-[var(--accent-soft-fg)] transition-opacity hover:opacity-75"
        @click="emit('escalateToAi')"
      >
        {{ t('home.askAboutResults') }}
      </button>
    </div>

    <!-- Results Feed -->
    <div v-else class="space-y-6">
      <!-- Photos 4-col clean square grid -->
      <div
        v-if="showPhotos && props.photos.length > 0"
        class="px-5 md:pl-[96px] md:pr-[64px]"
      >
        <PhotoSearchResults
          :photos="props.photos"
          :has-more="props.photosHasMore"
          :is-loading-more="props.isLoadingMorePhotos"
          inline-select
          @select="selectPhoto"
          @load-more="emit('loadMorePhotos')"
        />
      </div>

      <!-- Messages: 2-line minimal rows, zero avatars, zero scores, sharp full-bleed active band -->
      <div v-if="showMessages && props.messages.length > 0">
        <button
          v-for="item in props.messages"
          :key="`${item.chatId}-${item.platformMessageId}-${item.uuid}`"
          type="button"
          class="w-full cursor-pointer px-5 py-3.5 text-left transition-colors md:pl-[96px] md:pr-[64px]"
          :class="isSelected(item)
            ? 'bg-[var(--surface-subtle)]'
            : 'hover:bg-[var(--surface-subtle)]/60'"
          @click="selectMessage(item)"
        >
          <p class="truncate text-[12px] text-[var(--fg-tertiary)] tabular-nums">
            <span>{{ item.chatName || `Chat ${item.chatId}` }}</span>
            <template v-if="item.fromName">
              <span> · {{ item.fromName }}</span>
            </template>
            <span> · {{ formatTime(item.platformTimestamp) }}</span>
          </p>
          <p class="line-clamp-2 mt-1 text-[15px] text-[var(--fg-primary)] leading-[24px]">
            <template v-for="(seg, idx) in splitHighlight(item.content || '[Media]')" :key="idx">
              <span v-if="seg.match" class="text-[var(--accent-soft-fg)] font-medium">{{ seg.text }}</span>
              <span v-else>{{ seg.text }}</span>
            </template>
          </p>
        </button>

        <div
          v-if="props.messagesHasMore"
          class="px-5 pt-4 md:pl-[96px] md:pr-[64px]"
        >
          <button
            type="button"
            :disabled="props.isLoadingMoreMessages"
            class="cursor-pointer text-[13px] text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)] disabled:opacity-40"
            @click="emit('loadMoreMessages')"
          >
            {{ props.isLoadingMoreMessages ? t('common.loading') : t('common.loadMore') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
