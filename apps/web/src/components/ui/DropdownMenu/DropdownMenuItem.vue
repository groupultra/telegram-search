<script setup lang="ts">
import type { DropdownMenuItemProps } from 'reka-ui'

import { DropdownMenuItem, useForwardProps } from 'reka-ui'
import { computed } from 'vue'

import { cn } from '@/lib/utils'

import { MENU_ITEM_CLASS } from '../styles'

const props = defineProps<DropdownMenuItemProps & { class?: string, inset?: boolean }>()

const delegatedProps = computed(() => {
  const { class: _, inset: __, ...delegated } = props
  void _
  void __
  return delegated
})

const forwardedProps = useForwardProps(delegatedProps)
</script>

<template>
  <DropdownMenuItem
    v-bind="forwardedProps"
    :class="cn(MENU_ITEM_CLASS, inset && 'pl-8', props.class)"
  >
    <slot />
  </DropdownMenuItem>
</template>
