<script setup lang="ts">
import { computed } from 'vue'

import { cn } from '@/lib/utils'

interface Props {
  icon: string
  size?: 'sm' | 'md' | 'lg'
  variant?: 'ghost' | 'subtle' | 'outline'
  active?: boolean
  danger?: boolean
  disabled?: boolean
  title?: string
  ariaLabel?: string
  class?: string
  type?: 'button' | 'submit' | 'reset'
}

const props = withDefaults(defineProps<Props>(), {
  size: 'md',
  variant: 'ghost',
  type: 'button',
})

const boxSizeClass = computed(() => {
  switch (props.size) {
    case 'sm': return 'h-7 w-7 rounded-[7px]'
    case 'lg': return 'h-9.5 w-9.5 rounded-[10px]'
    default: return 'h-8.5 w-8.5 rounded-[8px]'
  }
})

const iconSizeClass = computed(() => {
  switch (props.size) {
    case 'sm': return 'h-3.5 w-3.5'
    case 'lg': return 'h-4.5 w-4.5'
    default: return 'h-4 w-4'
  }
})

const variantClass = computed(() => {
  if (props.active) {
    return 'bg-[var(--surface-muted)] text-[var(--fg-primary)] shadow-[var(--shadow-xs)]'
  }

  if (props.danger) {
    return 'text-[var(--fg-tertiary)] hover:bg-[var(--status-danger-soft)] hover:text-[var(--status-danger-fg)]'
  }

  switch (props.variant) {
    case 'subtle':
      return 'bg-[var(--surface-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--fg-primary)]'
    case 'outline':
      return 'border border-[var(--border-default)] bg-[var(--surface-panel)] text-[var(--fg-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)] hover:border-[var(--border-strong)]'
    default:
      return 'text-[var(--fg-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'
  }
})
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    :title="title"
    :aria-label="ariaLabel || title"
    :class="cn(
      'inline-flex shrink-0 cursor-pointer items-center justify-center transition-all duration-150 ease-out active:scale-[0.95] disabled:pointer-events-none disabled:opacity-40',
      boxSizeClass,
      variantClass,
      props.class,
    )"
  >
    <span :class="cn(icon, iconSizeClass)" />
  </button>
</template>
