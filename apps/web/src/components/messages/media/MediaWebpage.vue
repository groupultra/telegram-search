<script setup lang="ts">
import type { ProcessedMedia } from './MediaRenderer.vue'

defineProps<{
  processedMedia: ProcessedMedia
}>()

const runtimeError = defineModel<string>('runtimeError')

function openLink(url: string) {
  window.open(url, '_blank')
}
</script>

<template>
  <div
    class="mt-1.5 max-w-md cursor-pointer overflow-hidden border border-[var(--border-default)] rounded-[10px] bg-[var(--surface-panel)] text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)]"
    @click="processedMedia.webpageData?.url && openLink(processedMedia.webpageData.url)"
  >
    <div v-if="processedMedia.webpageData?.previewImage && !runtimeError" class="aspect-video bg-[var(--surface-subtle)]">
      <img
        :src="processedMedia.webpageData.previewImage"
        class="h-full w-full object-cover"
        :alt="processedMedia.webpageData.title || 'Webpage Preview'"
        @error="runtimeError = 'Preview image failed to load'"
      >
    </div>

    <div class="p-3">
      <div class="mb-1.5 flex items-center gap-1.5 text-[11px] text-[var(--fg-tertiary)]">
        <span class="i-lucide-globe h-3 w-3 shrink-0" />
        <span class="truncate">
          {{ processedMedia.webpageData?.siteName || processedMedia.webpageData?.displayUrl }}
        </span>
      </div>

      <h3 class="line-clamp-2 text-[13px] text-[var(--fg-primary)] font-semibold leading-snug">
        {{ processedMedia.webpageData?.title }}
      </h3>

      <p v-if="processedMedia.webpageData?.description" class="line-clamp-2 mt-1 text-xs text-[var(--fg-secondary)] leading-relaxed">
        {{ processedMedia.webpageData.description }}
      </p>

      <div class="mt-2 truncate text-[11px] text-[var(--accent-soft-fg)] font-mono">
        {{ processedMedia.webpageData?.displayUrl }}
      </div>
    </div>
  </div>
</template>
