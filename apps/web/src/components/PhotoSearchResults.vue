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
}>(), {
  hasMore: false,
  isLoadingMore: false,
  inlineSelect: false,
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
  <div ref="scrollRef" class="h-full overflow-y-auto p-1.5">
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
