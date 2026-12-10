<script setup lang="ts">
import type { CoreMessageMediaFromBlob, CoreRetrievalPhoto } from '@tg-search/core/types'

import { formatMessageTimestamp, getMediaBinaryProvider, hydrateMediaBlobWithCore } from '@tg-search/client'
import { models } from '@tg-search/core'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import EntityAvatar from './avatar/EntityAvatar.vue'

const props = withDefaults(defineProps<{
  photos: CoreRetrievalPhoto[]
  hasMore?: boolean
  isLoadingMore?: boolean
  inlineSelect?: boolean
  // `list` scrolls on its own (search dialog); `grid` is a masonry wall that grows inside the caller's scroller;
  // `strip` is one horizontal row of thumbnails for mixed results.
  layout?: 'list' | 'grid' | 'strip'
}>(), {
  hasMore: false,
  isLoadingMore: false,
  inlineSelect: false,
  layout: 'list',
})

const emit = defineEmits<{
  loadMore: []
  navigate: []
  select: [photo: CoreRetrievalPhoto]
}>()

const { t } = useI18n()
const router = useRouter()
const scrollRef = ref<HTMLElement | null>(null)

type ProcessedRetrievalPhoto = CoreRetrievalPhoto & {
  blobUrl?: string
}

const processedPhotos = ref<ProcessedRetrievalPhoto[]>([])

watch(() => props.photos, async (newPhotos) => {
  processedPhotos.value = newPhotos.map(p => ({ ...p }))

  for (const photo of processedPhotos.value) {
    if (!photo.id)
      continue

    const mediaItem = {
      type: 'photo',
      queryId: photo.id,
      mimeType: photo.mimeType,
      platformId: 'mock',
    } as CoreMessageMediaFromBlob

    try {
      await hydrateMediaBlobWithCore(
        mediaItem,
        models.photoModels,
        models.stickerModels,
        getMediaBinaryProvider(),
      )

      if (mediaItem.blobUrl) {
        photo.blobUrl = mediaItem.blobUrl
      }
    }
    catch (e) {
      console.error('Failed to hydrate photo', e)
    }
  }
}, { immediate: true, deep: true })

function navigateToPhoto(photo: CoreRetrievalPhoto) {
  if (!photo.chatId || !photo.platformMessageId) {
    return
  }

  if (props.inlineSelect) {
    emit('select', photo)
    return
  }

  emit('navigate')
  router.push({
    path: `/chat/${photo.chatId}`,
    query: {
      messageId: photo.platformMessageId,
      messageUuid: photo.messageId,
    },
  })
}

function getPhotoTimestamp(photo: CoreRetrievalPhoto) {
  return formatMessageTimestamp(Math.floor(photo.createdAt / 1000))
}

function onScroll() {
  const el = scrollRef.value
  if (!el || !props.hasMore || props.isLoadingMore)
    return

  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
  if (distanceFromBottom < 200) {
    emit('loadMore')
  }
}

onMounted(() => {
  scrollRef.value?.addEventListener('scroll', onScroll, { passive: true })
})

onUnmounted(() => {
  scrollRef.value?.removeEventListener('scroll', onScroll)
})
</script>

<template>
  <div v-if="props.layout === 'strip'" class="no-scrollbar flex gap-2 overflow-x-auto">
    <button
      v-for="(photo, index) in processedPhotos"
      :key="photo.id"
      type="button"
      class="photo-tile is-strip anim-rise group"
      :style="{ '--i': index }"
      :title="photo.chatName || undefined"
      @click="navigateToPhoto(photo)"
    >
      <img
        v-if="photo.blobUrl"
        :src="photo.blobUrl"
        :alt="photo.description || photo.chatName || ''"
        class="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-108"
        loading="lazy"
      >
      <span v-else class="h-full w-full flex items-center justify-center text-[var(--fg-tertiary)]">
        <span class="i-lucide-image h-5 w-5" />
      </span>
    </button>
  </div>

  <div v-else-if="props.layout === 'grid'">
    <div class="columns-2 gap-2 sm:columns-3">
      <button
        v-for="(photo, index) in processedPhotos"
        :key="photo.id"
        type="button"
        class="photo-tile anim-rise group"
        :style="{ '--i': index }"
        @click="navigateToPhoto(photo)"
      >
        <img
          v-if="photo.blobUrl"
          :src="photo.blobUrl"
          :alt="photo.description || photo.chatName || ''"
          class="block w-full transition-transform duration-700 ease-out group-hover:scale-108"
          loading="lazy"
        >
        <span v-else class="aspect-[4/3] w-full flex items-center justify-center bg-[var(--surface-subtle)] text-[var(--fg-tertiary)]">
          <span class="i-lucide-image h-5 w-5" />
        </span>
        <span class="photo-caption">
          <span class="block truncate font-medium">{{ photo.chatName || t('common.unknownChat') }}</span>
          <span class="block truncate opacity-80">{{ getPhotoTimestamp(photo) }}</span>
        </span>
      </button>
    </div>

    <div v-if="props.hasMore" class="flex justify-center pt-3">
      <button
        type="button"
        class="spring-press h-8 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[var(--surface-subtle)] px-3.5 text-[12.5px] text-[var(--fg-secondary)] font-medium hover:bg-[var(--surface-active)] hover:text-[var(--fg-primary)]"
        :disabled="props.isLoadingMore"
        @click="emit('loadMore')"
      >
        <span v-if="props.isLoadingMore" class="i-lucide-loader-2 h-3.5 w-3.5 animate-spin" />
        <span>{{ props.isLoadingMore ? t('common.loading') : t('common.loadMore') }}</span>
      </button>
    </div>
  </div>

  <div v-else ref="scrollRef" class="h-full overflow-y-auto p-1.5">
    <ul class="flex flex-col">
      <li
        v-for="photo in processedPhotos"
        :key="photo.id"
        class="group relative flex cursor-pointer items-start gap-3 rounded-[10px] px-3 py-2.5 transition-colors duration-150 hover:bg-[var(--surface-hover)]"
        tabindex="0"
        @keydown.enter="navigateToPhoto(photo)"
        @click="navigateToPhoto(photo)"
      >
        <div class="shrink-0">
          <img
            v-if="photo.blobUrl"
            :src="photo.blobUrl"
            class="h-11 w-11 border border-[var(--border-subtle)] rounded-[8px] object-cover"
            alt="Result thumbnail"
          >
          <EntityAvatar
            v-else-if="photo.chatId"
            :id="photo.chatId"
            entity="other"
            entity-type="chat"
            :name="photo.chatName || ''"
            size="md"
          />
          <div v-else class="h-11 w-11 flex items-center justify-center border border-[var(--border-subtle)] rounded-[8px] bg-[var(--surface-subtle)] text-[var(--fg-tertiary)]">
            <span class="i-lucide-image h-4.5 w-4.5" />
          </div>
        </div>

        <div class="min-w-0 flex-1">
          <div class="flex items-baseline justify-between gap-2">
            <span class="truncate text-[13.5px] text-[var(--fg-primary)] font-medium">
              {{ photo.chatName || t('common.unknownChat') }}
            </span>
            <span class="shrink-0 text-[11px] text-[var(--fg-quaternary)] tabular-nums">
              {{ getPhotoTimestamp(photo) }}
            </span>
          </div>

          <div v-if="photo.description" class="line-clamp-2 mt-0.5 whitespace-pre-wrap break-words text-[13px] text-[var(--fg-secondary)]">
            {{ photo.description }}
          </div>

          <div v-if="photo.platformMessageId" class="mt-1 text-[11px] text-[var(--fg-quaternary)] font-mono">
            #{{ photo.platformMessageId }}
          </div>
        </div>
      </li>

      <li v-if="isLoadingMore" class="flex items-center justify-center py-4">
        <span class="i-lucide-loader-2 h-4 w-4 animate-spin text-[var(--accent-soft-fg)]" />
      </li>
    </ul>
  </div>
</template>

<style scoped>
.photo-tile {
  position: relative;
  display: block;
  width: 100%;
  margin-bottom: 8px;
  overflow: hidden;
  border-radius: 14px;
  background: var(--surface-subtle);
  break-inside: avoid;
  cursor: pointer;
  text-align: left;
  transition:
    transform 0.5s var(--spring),
    box-shadow 0.3s;
}

.photo-tile.is-strip {
  flex: none;
  width: 138px;
  height: 104px;
  margin-bottom: 0;
}

.photo-tile:hover {
  z-index: 2;
  box-shadow: 0 18px 40px -14px rgba(0, 0, 0, 0.55);
  transform: scale(1.03);
}

.photo-caption {
  position: absolute;
  inset-inline: 0;
  bottom: 0;
  padding: 22px 10px 8px;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.62));
  color: #fff;
  font-size: 11.5px;
  line-height: 1.4;
  opacity: 0;
  transform: translateY(6px);
  transition:
    opacity 0.3s var(--ease-out),
    transform 0.3s var(--ease-out);
}

.photo-tile:hover .photo-caption,
.photo-tile:focus-visible .photo-caption {
  opacity: 1;
  transform: none;
}
</style>
