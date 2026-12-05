<script setup lang="ts">
import { computed } from 'vue'

import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{
  modelValue?: number
  tone?: 'accent' | 'success' | 'danger'
  size?: 'xs' | 'sm' | 'md'
  class?: string
}>(), {
  modelValue: 0,
  tone: 'accent',
  size: 'sm',
})

const clamped = computed(() => Math.max(0, Math.min(100, props.modelValue ?? 0)))

const fillClass = computed(() => {
  switch (props.tone) {
    case 'success':
      return 'bg-[var(--status-success)]'
    case 'danger':
      return 'bg-[var(--status-danger)]'
    default:
      return 'bg-[var(--accent-solid)]'
  }
})
</script>

<template>
  <div
    role="progressbar"
    :aria-valuenow="clamped"
    aria-valuemin="0"
    aria-valuemax="100"
    :class="cn(
      'relative w-full overflow-hidden rounded-full bg-[var(--surface-muted)]',
      size === 'xs' ? 'h-1' : size === 'sm' ? 'h-1.5' : 'h-2',
      props.class,
    )"
  >
    <div
      :class="cn('h-full rounded-full transition-all duration-300 ease-out', fillClass)"
      :style="{ width: `${clamped}%` }"
    />
  </div>
</template>
