<script setup lang="ts">
import { cn } from '@/lib/utils'

const props = defineProps<{
  label?: string
  description?: string
  htmlFor?: string
  class?: string
}>()
</script>

<template>
  <div :class="cn('space-y-1.5', props.class)">
    <label
      v-if="label"
      :for="htmlFor"
      class="block text-xs text-[var(--fg-secondary)] font-medium leading-none"
    >
      {{ label }}
    </label>
    <slot />
    <p v-if="description" class="text-xs text-[var(--fg-tertiary)] leading-relaxed">
      {{ description }}
    </p>
  </div>
</template>
