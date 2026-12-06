<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const emit = defineEmits<{
  open: []
}>()

const { t } = useI18n()
</script>

<template>
  <!-- Docked search island for pages other than Search: opens the global search dialog (⌘K) -->
  <button
    type="button"
    class="glass-island spring-press group h-11 w-full flex cursor-pointer items-center gap-3 pl-4 pr-2 text-left"
    :aria-label="t('nav.openSearch')"
    @click="emit('open')"
  >
    <span class="i-lucide-search h-4 w-4 shrink-0 text-[var(--fg-tertiary)] transition-colors group-hover:text-[var(--accent-solid)]" />
    <span class="min-w-0 flex-1 truncate text-[14px] text-[var(--fg-tertiary)]">
      {{ t('home.placeholder') }}
    </span>
    <kbd class="h-6.5 inline-flex shrink-0 items-center border border-[var(--border-subtle)] rounded-[8px] bg-[var(--surface-subtle)] px-2 text-[11px] text-[var(--fg-tertiary)] font-mono">
      ⌘K
    </kbd>
  </button>
</template>
