<script setup lang="ts">
import type { SelectTriggerProps } from 'reka-ui'

import { SelectTrigger, useForwardProps } from 'reka-ui'
import { computed } from 'vue'

import { cn } from '@/lib/utils'

const props = defineProps<SelectTriggerProps & { class?: string }>()

const delegatedProps = computed(() => {
  const { class: _, ...delegated } = props
  void _
  return delegated
})

const forwarded = useForwardProps(delegatedProps)
</script>

<template>
  <SelectTrigger
    v-bind="forwarded"
    :class="cn(
      'flex h-8.5 w-full cursor-pointer items-center justify-between gap-2 rounded-[12px] border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 text-[13px] text-[var(--fg-primary)] shadow-[var(--shadow-xs)] transition-all duration-150 placeholder:text-[var(--fg-quaternary)] hover:border-[var(--border-strong)] focus:border-[var(--accent-solid)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)] disabled:cursor-not-allowed disabled:opacity-45 [&>span]:line-clamp-1',
      props.class,
    )"
  >
    <slot />
    <span class="i-lucide-chevron-down h-3.5 w-3.5 shrink-0 text-[var(--fg-tertiary)]" />
  </SelectTrigger>
</template>
