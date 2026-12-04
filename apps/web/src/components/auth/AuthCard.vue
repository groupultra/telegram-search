<script setup lang="ts">
import OptionsDropdown from '../layout/OptionsDropdown.vue'

import { BrandMark } from '../ui/BrandMark'

defineProps<{
  icon?: string
  title: string
  description?: string
  wide?: boolean
  brand?: boolean
}>()
</script>

<template>
  <div class="bg-auth-grid relative isolate flex flex-col items-center justify-center overflow-y-auto px-5 py-12 min-h-dvh">
    <!-- Quick Theme & Language Control -->
    <div class="fixed right-4 top-4 z-20">
      <OptionsDropdown />
    </div>

    <div
      :class="wide ? 'max-w-[500px]' : 'max-w-[360px]'"
      class="relative z-10 w-full"
    >
      <div :class="wide ? 'mb-6' : 'mb-7'" class="flex flex-col items-center text-center">
        <BrandMark v-if="brand" size="lg" class="mb-4" />
        <div
          v-else-if="icon"
          class="mb-4 h-11 w-11 flex items-center justify-center rounded-full bg-[var(--surface-subtle)] text-[var(--fg-primary)]"
        >
          <span :class="icon" class="h-5 w-5" />
        </div>

        <h1 class="text-xl text-[var(--fg-primary)] font-semibold tracking-[-0.02em]">
          {{ title }}
        </h1>
        <p v-if="description" class="mt-1.5 text-[13px] text-[var(--fg-tertiary)] leading-relaxed">
          {{ description }}
        </p>
      </div>

      <slot />
    </div>
  </div>
</template>
