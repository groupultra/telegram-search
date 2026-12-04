<script setup lang="ts">
import type { DialogCloseProps } from 'reka-ui'

import { DialogClose } from 'reka-ui'

import { cn } from '@/lib/utils'

const props = defineProps<DialogCloseProps & { class?: string }>()
</script>

<template>
  <DialogClose
    v-bind="props"
    :class="cn(
      'absolute right-3.5 top-3.5 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] text-[var(--fg-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)]',
      props.class,
    )"
  >
    <span class="i-lucide-x h-4 w-4" />
    <span class="sr-only">Close</span>
  </DialogClose>
</template>
