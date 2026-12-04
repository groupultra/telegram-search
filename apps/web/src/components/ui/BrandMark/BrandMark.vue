<script setup lang="ts">
import { computed } from 'vue'

import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{
  size?: 'sm' | 'md' | 'lg'
  class?: string
}>(), {
  size: 'md',
})

const boxClass = computed(() => {
  switch (props.size) {
    case 'sm': return 'h-7 w-7 rounded-[8px]'
    case 'lg': return 'h-11 w-11 rounded-[12px]'
    default: return 'h-8.5 w-8.5 rounded-[9px]'
  }
})

const svgSizeClass = computed(() => {
  switch (props.size) {
    case 'sm': return 'h-4 w-4'
    case 'lg': return 'h-6 w-6'
    default: return 'h-4.5 w-4.5'
  }
})
</script>

<template>
  <div
    :class="cn(
      'inline-flex shrink-0 items-center justify-center bg-[var(--accent-solid)] text-[var(--accent-fg)] shadow-[var(--shadow-sm)]',
      boxClass,
      props.class,
    )"
  >
    <!-- Bespoke geometric mark: intersecting radar arc + paper-plane chevron -->
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      :class="svgSizeClass"
      aria-hidden="true"
    >
      <path
        d="M4.5 11.25L19.25 5.25L15.75 18.75L11.2 14.3L15.1 9.85L9.7 13.05L4.5 11.25Z"
        fill="currentColor"
      />
      <circle cx="17.75" cy="17.75" r="2.1" fill="currentColor" fill-opacity="0.45" />
    </svg>
  </div>
</template>
