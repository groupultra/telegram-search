<script setup lang="ts">
import type { VariantProps } from 'class-variance-authority'
import type { PrimitiveProps } from 'reka-ui'

import { cva } from 'class-variance-authority'
import { Primitive } from 'reka-ui'
import { computed, useSlots } from 'vue'

import { cn } from '@/lib/utils'

interface Props extends PrimitiveProps {
  variant?: VariantProps<typeof buttonVariants>['variant']
  size?: VariantProps<typeof buttonVariants>['size']
  class?: string
  icon?: string
  loading?: boolean
  disabled?: boolean
  block?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  as: 'button',
})

const buttonVariants = cva(
  'spring-press inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap font-medium disabled:pointer-events-none disabled:opacity-45 cursor-pointer',
  {
    variants: {
      variant: {
        primary:
          'bg-gradient-accent text-white shadow-[0_10px_24px_-14px_var(--accent-2)] hover:brightness-110',
        default:
          'bg-gradient-accent text-white shadow-[0_10px_24px_-14px_var(--accent-2)] hover:brightness-110',
        secondary:
          'bg-[var(--surface-subtle)] text-[var(--fg-primary)] border border-[var(--border-subtle)] hover:bg-[var(--surface-muted)] hover:border-[var(--border-default)]',
        outline:
          'border border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--fg-primary)] hover:bg-[var(--surface-active)] hover:border-[var(--border-strong)]',
        ghost:
          'bg-transparent text-[var(--fg-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]',
        danger:
          'border border-[var(--status-danger)]/25 bg-[var(--status-danger-soft)] text-[var(--status-danger-fg)] hover:bg-[var(--status-danger)] hover:text-white hover:border-transparent',
        destructive:
          'bg-[var(--status-danger)] text-white shadow-[var(--shadow-xs)] hover:bg-[var(--status-danger-hover)]',
        link: 'bg-transparent text-[var(--accent-soft-fg)] underline-offset-4 hover:underline p-0 h-auto active:!scale-100',
      },
      size: {
        sm: 'h-8 rounded-full px-3 text-xs',
        md: 'h-9 rounded-full px-4 text-[13px]',
        default: 'h-9 rounded-full px-4 text-[13px]',
        lg: 'h-11 rounded-full px-5 text-sm',
        icon: 'h-8 w-8 rounded-full p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

const slots = useSlots()
const hasDefaultSlot = computed(() => Boolean(slots.default))
const iconSizeClass = computed(() => {
  if (props.size === 'sm')
    return 'h-3.5 w-3.5'
  if (props.size === 'lg')
    return 'h-4 w-4'
  return 'h-3.75 w-3.75'
})
</script>

<template>
  <Primitive
    :as="as"
    :as-child="asChild"
    :disabled="Boolean(props.disabled) || Boolean(props.loading)"
    :aria-busy="props.loading || undefined"
    :class="cn(buttonVariants({ variant, size }), props.block && 'w-full', props.class)"
  >
    <span
      v-if="loading"
      :class="cn('i-lucide-loader-2 animate-spin shrink-0', iconSizeClass)"
    />
    <span
      v-else-if="icon"
      :class="cn(icon, 'shrink-0', iconSizeClass, !hasDefaultSlot && 'm-0')"
    />
    <slot />
  </Primitive>
</template>
