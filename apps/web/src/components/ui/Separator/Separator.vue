<script setup lang="ts">
import type { SeparatorProps } from 'reka-ui'

import { Separator as RekaSeparator } from 'reka-ui'
import { computed } from 'vue'

import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<SeparatorProps & { class?: string }>(), {
  orientation: 'horizontal',
  decorative: true,
})

const delegatedProps = computed(() => {
  const { class: _, ...delegated } = props
  void _
  return delegated
})
</script>

<template>
  <RekaSeparator
    v-bind="delegatedProps"
    :class="cn(
      'shrink-0 bg-[var(--border-subtle)]',
      props.orientation === 'vertical' ? 'h-full w-px' : 'h-px w-full',
      props.class,
    )"
  />
</template>
