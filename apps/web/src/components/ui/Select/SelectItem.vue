<script setup lang="ts">
import type { SelectItemProps } from 'reka-ui'

import { SelectItem, SelectItemIndicator, SelectItemText, useForwardProps } from 'reka-ui'
import { computed } from 'vue'

import { cn } from '@/lib/utils'

import { MENU_ITEM_CLASS } from '../styles'

const props = defineProps<SelectItemProps & { class?: string }>()

const delegatedProps = computed(() => {
  const { class: _, ...delegated } = props
  void _
  return delegated
})

const forwarded = useForwardProps(delegatedProps)
</script>

<template>
  <SelectItem
    v-bind="forwarded"
    :class="cn(MENU_ITEM_CLASS, 'w-full pl-7 pr-2.5', props.class)"
  >
    <span class="absolute left-2 h-3.5 w-3.5 flex items-center justify-center text-[var(--accent-soft-fg)]">
      <SelectItemIndicator>
        <span class="i-lucide-check h-3.5 w-3.5" />
      </SelectItemIndicator>
    </span>

    <SelectItemText>
      <slot />
    </SelectItemText>
  </SelectItem>
</template>
