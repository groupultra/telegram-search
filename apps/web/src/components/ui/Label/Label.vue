<script setup lang="ts">
import type { LabelProps } from 'reka-ui'

import { Label as RekaLabel } from 'reka-ui'
import { computed } from 'vue'

import { cn } from '@/lib/utils'

const props = defineProps<LabelProps & { class?: string }>()

const delegatedProps = computed(() => {
  const { class: _, ...delegated } = props
  void _
  return delegated
})
</script>

<template>
  <RekaLabel
    v-bind="delegatedProps"
    :class="cn(
      'text-[13px] font-medium leading-none text-[var(--fg-primary)] peer-disabled:cursor-not-allowed peer-disabled:opacity-60',
      props.class,
    )"
  >
    <slot />
  </RekaLabel>
</template>
