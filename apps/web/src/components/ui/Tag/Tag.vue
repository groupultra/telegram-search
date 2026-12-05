<script setup lang="ts">
import { computed } from 'vue'

import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info'
  size?: 'sm' | 'md'
  icon?: string
  class?: string
}>(), {
  tone: 'neutral',
  size: 'md',
})

const toneClass = computed(() => {
  switch (props.tone) {
    case 'accent':
      return 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] border-transparent'
    case 'success':
      return 'bg-[var(--status-success-soft)] text-[var(--status-success-fg)] border-transparent'
    case 'warning':
      return 'bg-[var(--status-warning-soft)] text-[var(--status-warning-fg)] border-transparent'
    case 'danger':
      return 'bg-[var(--status-danger-soft)] text-[var(--status-danger-fg)] border-transparent'
    case 'info':
      return 'bg-[var(--status-info-soft)] text-[var(--status-info-fg)] border-transparent'
    default:
      return 'bg-[var(--surface-subtle)] text-[var(--fg-secondary)] border-[var(--border-subtle)]'
  }
})
</script>

<template>
  <span
    :class="cn(
      'inline-flex shrink-0 items-center gap-1 rounded-[6px] border font-medium leading-none',
      size === 'sm' ? 'h-5 px-1.5 text-[11px]' : 'h-6 px-2 text-xs',
      toneClass,
      props.class,
    )"
  >
    <span v-if="icon" :class="cn(icon, size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5')" />
    <slot />
  </span>
</template>
