<script setup lang="ts">
import type { CoreRetrievalMessages, CoreRetrievalPhoto } from '@tg-search/core/types'

import type { HomeMode } from './UnifiedOmnibox.vue'

import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import EntityAvatar from '../avatar/EntityAvatar.vue'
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
  <div class="px-1 pb-12 pt-1">
    <!-- Minimal in-place loading -->
    <div
      v-if="props.isLoading && !hasAnyResults"
      class="flex items-center gap-2 px-3 py-8 text-[13px] text-[var(--fg-tertiary)]"
    >
      <span class="i-lucide-loader-2 h-3.5 w-3.5 animate-spin" />
      <span>{{ t('common.loading') }}</span>
    </div>

    <!-- Empty: offer the semantic route instead of a dead end -->
    <div
      v-else-if="!props.isLoading && !hasAnyResults"
      class="anim-rise px-3 py-10 space-y-3"
    >
      <p class="text-[17px] text-[var(--fg-primary)] font-medium tracking-[-0.01em]">
        {{ t('home.noResultsTitle') }}
      </p>
      <p class="text-[13.5px] text-[var(--fg-tertiary)] leading-[22px]">
        {{ t('home.noResultsDescription') }}
      </p>
      <button
        type="button"
        class="spring-press bg-gradient-accent h-9 inline-flex cursor-pointer items-center gap-2 rounded-full px-4 text-[13px] text-white font-medium"
        @click="emit('escalateToAi')"
      >
        <span class="i-lucide-sparkles h-3.5 w-3.5" />
        <span>{{ t('home.askAboutResults') }}</span>
      </button>
    </div>

    <!-- Results Feed -->
    <div v-else class="space-y-5">
      <!-- Photos: a full masonry wall in Photos mode, one compact strip above the messages otherwise -->
      <div
        v-if="showPhotos && props.photos.length > 0"
        class="px-2"
      >
        <PhotoSearchResults
          :photos="props.photos"
          :has-more="props.mode === 'photos' && props.photosHasMore"
          :is-loading-more="props.isLoadingMorePhotos"
          :layout="props.mode === 'photos' ? 'grid' : 'strip'"
          inline-select
          @select="selectPhoto"
          @load-more="emit('loadMorePhotos')"
        />
      </div>

      <!-- Messages: avatar rows that stagger in; the selected one is a glass row with an accent bar -->
      <div v-if="showMessages && props.messages.length > 0">
        <button
          v-for="(item, index) in props.messages"
          :key="`${item.chatId}-${item.platformMessageId}-${item.uuid}`"
          type="button"
          class="hit-row anim-rise"
          :class="isSelected(item) ? 'is-selected' : ''"
          :style="{ '--i': index }"
          @click="selectMessage(item)"
        >
          <EntityAvatar
            :id="item.chatId"
            entity="other"
            entity-type="chat"
            :name="item.chatName || String(item.chatId)"
            size="md"
            class="h-[38px] w-[38px] shrink-0 text-[15px]"
          />
          <span class="min-w-0 flex-1">
            <span class="flex items-baseline gap-2 text-[12.5px] text-[var(--fg-tertiary)]">
              <span class="max-w-[46%] shrink-0 truncate text-[14px] text-[var(--fg-primary)] font-semibold">
                {{ item.fromName || item.chatName || `Chat ${item.chatId}` }}
              </span>
              <span v-if="item.fromName" class="min-w-0 truncate">
                {{ item.chatName || `Chat ${item.chatId}` }}
              </span>
              <span class="ml-auto shrink-0 tabular-nums">{{ formatTime(item.platformTimestamp) }}</span>
            </span>
            <span class="line-clamp-2 mt-0.5 block text-[14px] text-[var(--fg-secondary)] leading-[22px]">
              <template v-for="(seg, idx) in splitHighlight(item.content || '[Media]')" :key="idx">
                <mark v-if="seg.match" class="search-mark">{{ seg.text }}</mark>
                <span v-else>{{ seg.text }}</span>
              </template>
            </span>
          </span>
        </button>

        <div
          v-if="props.messagesHasMore"
          class="flex justify-center pt-3"
        >
          <button
            type="button"
            class="spring-press h-8 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[var(--surface-subtle)] px-3.5 text-[12.5px] text-[var(--fg-secondary)] font-medium hover:bg-[var(--surface-active)] hover:text-[var(--fg-primary)]"
            :disabled="props.isLoadingMoreMessages"
            @click="emit('loadMoreMessages')"
          >
            <span v-if="props.isLoadingMoreMessages" class="i-lucide-loader-2 h-3.5 w-3.5 animate-spin" />
            <span>{{ props.isLoadingMoreMessages ? t('common.loading') : t('common.loadMore') }}</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hit-row {
  position: relative;
  display: flex;
  gap: 12px;
  width: 100%;
  padding: 12px;
  border-radius: 16px;
  cursor: pointer;
  text-align: left;
  transition:
    background-color 0.2s,
    box-shadow 0.2s,
    transform 0.45s var(--spring);
}

.hit-row:hover {
  background: var(--surface-hover);
  transform: translateX(3px);
}

.hit-row.is-selected {
  background: var(--surface-panel);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.hit-row.is-selected::before {
  position: absolute;
  top: 16px;
  bottom: 16px;
  left: -1px;
  width: 3px;
  border-radius: 2px;
  background: linear-gradient(var(--accent-solid), var(--accent-2));
  content: '';
  animation: lumen-pop 0.4s var(--spring);
}
</style>
