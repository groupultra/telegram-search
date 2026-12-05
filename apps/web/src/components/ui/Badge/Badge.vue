<script setup lang="ts">
import { computed } from 'vue'

import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{
  variant?: 'default' | 'secondary' | 'outline' | 'destructive'
  tone?: 'accent' | 'neutral' | 'danger' | 'warning'
  class?: string
}>(), {
  variant: undefined,
  tone: 'neutral',
})

const styleClass = computed(() => {
  if (props.variant === 'default')
    return 'border-transparent bg-[var(--accent-solid)] text-[var(--accent-fg)]'
  if (props.variant === 'secondary')
    return 'border-transparent bg-[var(--surface-subtle)] text-[var(--fg-secondary)]'
  if (props.variant === 'outline')
    return 'border-[var(--border-default)] bg-transparent text-[var(--fg-secondary)]'
  if (props.variant === 'destructive')
    return 'border-transparent bg-[var(--status-danger-soft)] text-[var(--status-danger-fg)]'

  switch (props.tone) {
    case 'accent':
      return 'border-transparent bg-[var(--accent-solid)] text-[var(--accent-fg)]'
    case 'danger':
      return 'border-transparent bg-[var(--status-danger)] text-white'
    case 'warning':
      return 'border-transparent bg-[var(--status-warning-soft)] text-[var(--status-warning-fg)]'
    default:
      return 'border-transparent bg-[var(--surface-subtle)] text-[var(--fg-secondary)]'
  }
})
</script>

<template>
  <span
    :class="cn(
      'inline-flex h-5 min-w-5 shrink-0 items-center justify-center gap-1 rounded-[6px] border px-1.5 text-[11px] font-medium leading-none tabular-nums transition-colors',
      styleClass,
      props.class,
    )"
  >
    <slot />
  </span>
</template>
