<script setup lang="ts">
import { computed } from 'vue'

import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{
  tone?: 'accent' | 'neutral' | 'danger'
  class?: string
}>(), {
  tone: 'accent',
})

const toneClass = computed(() => {
  switch (props.tone) {
    case 'neutral':
      return 'bg-[var(--surface-muted)] text-[var(--fg-secondary)]'
    case 'danger':
      return 'bg-[var(--status-danger)] text-white'
    default:
      return 'bg-[var(--accent-solid)] text-[var(--accent-fg)]'
  }
})
</script>

<template>
  <span
    :class="cn(
      'inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center rounded-full px-1.5 text-[10.5px] font-semibold leading-none tabular-nums',
      toneClass,
      props.class,
    )"
  >
    <slot />
  </span>
</template>
