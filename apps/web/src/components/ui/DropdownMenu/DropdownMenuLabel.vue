<script setup lang="ts">
import type { DropdownMenuLabelProps } from 'reka-ui'

import { DropdownMenuLabel, useForwardProps } from 'reka-ui'
import { computed } from 'vue'

import { cn } from '@/lib/utils'

import { MENU_LABEL_CLASS } from '../styles'

const props = defineProps<DropdownMenuLabelProps & { class?: string, inset?: boolean }>()

const delegatedProps = computed(() => {
  const { class: _, inset: __, ...delegated } = props
  void _
  void __
  return delegated
})

const forwardedProps = useForwardProps(delegatedProps)
</script>

<template>
  <DropdownMenuLabel
    v-bind="forwardedProps"
    :class="cn(MENU_LABEL_CLASS, inset && 'pl-8', props.class)"
  >
    <slot />
  </DropdownMenuLabel>
</template>
