<script setup lang="ts">
import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{
  icon?: string
  title: string
  description?: string
  compact?: boolean
  class?: string
}>(), {
  icon: 'i-lucide-inbox',
})
</script>

<template>
  <div
    :class="cn(
      'flex flex-col items-center justify-center text-center',
      compact ? 'px-4 py-8' : 'px-6 py-14',
      props.class,
    )"
  >
    <div
      :class="cn(
        'mb-3.5 flex items-center justify-center rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--fg-tertiary)]',
        compact ? 'h-10 w-10' : 'h-12 w-12',
      )"
    >
      <span :class="cn(icon, compact ? 'h-4.5 w-4.5' : 'h-5.5 w-5.5')" />
    </div>
    <p class="text-sm text-[var(--fg-primary)] font-medium">
      {{ title }}
    </p>
    <p v-if="description" class="mt-1 max-w-sm text-xs text-[var(--fg-tertiary)] leading-relaxed">
      {{ description }}
    </p>
    <div v-if="$slots.default" class="mt-4 flex flex-wrap items-center justify-center gap-2">
      <slot />
    </div>
  </div>
</template>
