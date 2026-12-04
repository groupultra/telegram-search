<script setup lang="ts">
import type { CoreRetrievalMessages, CoreRetrievalPhoto } from '@tg-search/core/types'

import type { ContextTarget } from './ContextReaderPane.vue'
import type { HomeMode } from './UnifiedOmnibox.vue'

import { formatMessageTimestamp } from '@tg-search/client'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import PhotoSearchResults from '../PhotoSearchResults.vue'

import { Button } from '../ui/Button'
import { Empty } from '../ui/Empty'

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
  activeContext?: ContextTarget | null
}>(), {
  activeContext: null,
})

const emit = defineEmits<{
  selectContext: [target: ContextTarget]
  escalateToAi: []
  loadMoreMessages: []
  loadMorePhotos: []
}>()

const { t } = useI18n()

const showMessages = computed(() => props.mode === 'all' || props.mode === 'messages')
const showPhotos = computed(() => props.mode === 'all' || props.mode === 'photos')

const visibleMessageCount = computed(() => (showMessages.value ? props.messages.length : 0))
const visiblePhotoCount = computed(() => (showPhotos.value ? props.photos.length : 0))
const hasAnyResults = computed(() => visibleMessageCount.value > 0 || visiblePhotoCount.value > 0)

function isActive(item: CoreRetrievalMessages) {
  return props.activeContext?.chatId === String(item.chatId)
    && props.activeContext?.messageId === String(item.platformMessageId)
}

function selectMessage(item: CoreRetrievalMessages) {
  emit('selectContext', {
    chatId: String(item.chatId),
    messageId: String(item.platformMessageId),
    messageUuid: item.uuid,
    chatName: item.chatName ?? undefined,
  })
}

function selectPhoto(photo: CoreRetrievalPhoto) {
  if (!photo.chatId || !photo.platformMessageId)
    return
  emit('selectContext', {
    chatId: String(photo.chatId),
    messageId: String(photo.platformMessageId),
    messageUuid: photo.messageId ?? undefined,
  })
}
</script>

<template>
  <div class="mx-auto max-w-3xl px-5 py-6 md:px-8">
    <!-- Loading skeleton (calm minimal lines) -->
    <div v-if="props.isLoading && !hasAnyResults" class="py-6 space-y-5">
      <div v-for="i in 4" :key="i" class="space-y-2">
        <div class="h-3 w-36 animate-pulse rounded bg-[var(--surface-muted)]" />
        <div class="h-4 w-4/5 animate-pulse rounded bg-[var(--surface-subtle)]" />
      </div>
    </div>

    <!-- Empty state -->
    <div v-else-if="!props.isLoading && !hasAnyResults" class="py-16">
      <Empty
        icon="i-lucide-search"
        :title="t('home.noResultsTitle')"
        :description="t('home.noResultsDescription')"
        compact
      >
        <Button size="sm" variant="secondary" icon="i-lucide-sparkles" @click="emit('escalateToAi')">
          {{ t('home.askAboutResults') }}
        </Button>
      </Empty>
    </div>

    <!-- Results Feed -->
    <div v-else class="space-y-8">
      <!-- Quiet top meta bar + seamless escalation into Ask AI -->
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fg-tertiary)]">
        <span class="tabular-nums">
          <template v-if="visibleMessageCount > 0">
            {{ visibleMessageCount }} {{ t('home.modeMessages').toLowerCase() }}
          </template>
          <template v-if="visibleMessageCount > 0 && visiblePhotoCount > 0">
            ·
          </template>
          <template v-if="visiblePhotoCount > 0">
            {{ visiblePhotoCount }} {{ t('home.modePhotos').toLowerCase() }}
          </template>
        </span>

        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--fg-secondary)] font-medium transition-colors hover:text-[var(--fg-primary)]"
          @click="emit('escalateToAi')"
        >
          <span class="i-lucide-sparkles h-3.5 w-3.5" />
          <span>{{ t('home.askAboutResults') }}</span>
          <span class="i-lucide-arrow-right h-3 w-3" />
        </button>
      </div>

      <!-- Photos Section (borderless grid, clicks open Context Reader) -->
      <section v-if="showPhotos && props.photos.length > 0" class="space-y-3">
        <h3 class="text-[11px] text-[var(--fg-tertiary)] font-medium tracking-[0.06em] uppercase">
          {{ t('home.modePhotos') }}
        </h3>
        <PhotoSearchResults
          :photos="props.photos"
          :has-more="props.photosHasMore"
          :is-loading-more="props.isLoadingMorePhotos"
          inline-select
          @select="selectPhoto"
          @load-more="emit('loadMorePhotos')"
        />
      </section>

      <!-- Messages Section (flat editorial hairline-divided stream) -->
      <section v-if="showMessages && props.messages.length > 0" class="space-y-1">
        <h3
          v-if="showPhotos && props.photos.length > 0"
          class="mb-2 text-[11px] text-[var(--fg-tertiary)] font-medium tracking-[0.06em] uppercase"
        >
          {{ t('home.modeMessages') }}
        </h3>

        <div class="divide-y divide-[var(--border-subtle)]/70">
          <button
            v-for="item in props.messages"
            :key="`${item.chatId}-${item.platformMessageId}-${item.uuid}`"
            type="button"
            class="group w-full cursor-pointer rounded-[8px] px-3 py-3.5 text-left transition-colors -mx-3"
            :class="isActive(item)
              ? 'bg-[var(--surface-muted)]/80'
              : 'hover:bg-[var(--surface-hover)]'"
            @click="selectMessage(item)"
          >
            <div class="flex items-baseline justify-between gap-3">
              <div class="min-w-0 flex items-center gap-1.5 text-xs">
                <span class="truncate text-[var(--fg-primary)] font-medium">
                  {{ item.chatName || `Chat ${item.chatId}` }}
                </span>
                <span v-if="item.fromName" class="text-[var(--fg-quaternary)]">·</span>
                <span v-if="item.fromName" class="truncate text-[var(--fg-tertiary)]">
                  {{ item.fromName }}
                </span>
              </div>

              <span class="shrink-0 text-[11px] text-[var(--fg-quaternary)] tabular-nums">
                {{ formatMessageTimestamp(item.platformTimestamp) }}
              </span>
            </div>

            <p class="line-clamp-3 mt-1.5 text-[13.5px] text-[var(--fg-secondary)] leading-relaxed">
              {{ item.content || '[Media]' }}
            </p>
          </button>
        </div>

        <div v-if="props.messagesHasMore" class="pt-4">
          <Button
            variant="ghost"
            size="sm"
            :loading="props.isLoadingMoreMessages"
            @click="emit('loadMoreMessages')"
          >
            {{ t('common.loadMore') }}
          </Button>
        </div>
      </section>
    </div>
  </div>
</template>
