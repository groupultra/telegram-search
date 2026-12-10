<script setup lang="ts">
import type { DropdownMenuSeparatorProps } from 'reka-ui'

import { DropdownMenuSeparator } from 'reka-ui'
import { computed } from 'vue'

import { cn } from '@/lib/utils'

import { MENU_SEPARATOR_CLASS } from '../styles'

const props = defineProps<DropdownMenuSeparatorProps & { class?: string }>()

const delegatedProps = computed(() => {
  const { class: _, ...delegated } = props
  void _
  return delegated
})
</script>

<template>
  <DropdownMenuSeparator
    v-bind="delegatedProps"
    :class="cn(MENU_SEPARATOR_CLASS, props.class)"
  />
</template>
