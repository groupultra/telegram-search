<script setup lang="ts">
import type { DialogContentEmits, DialogContentProps } from 'reka-ui'

import { DialogContent, useForwardPropsEmits } from 'reka-ui'
import { computed } from 'vue'

import { cn } from '@/lib/utils'

import DialogClose from './DialogClose.vue'
import DialogOverlay from './DialogOverlay.vue'
import DialogPortal from './DialogPortal.vue'

const props = withDefaults(defineProps<DialogContentProps & { class?: string, showCloseButton?: boolean }>(), {
  showCloseButton: true,
})
const emits = defineEmits<DialogContentEmits>()

const delegatedProps = computed(() => {
  const { class: _, showCloseButton: __, ...delegated } = props
  void _
  void __
  return delegated
})

const forwarded = useForwardPropsEmits(delegatedProps, emits)
</script>

<template>
  <DialogPortal>
    <DialogOverlay />
    <DialogContent
      v-bind="forwarded"
      :class="cn(
        'fixed left-[50%] top-[50%] z-50 grid w-[calc(100%-2rem)] max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 rounded-[24px] border border-[var(--border-default)] bg-[var(--surface-elevated)] p-6 backdrop-blur-2xl backdrop-saturate-150 text-[var(--fg-primary)] shadow-[var(--shadow-overlay)] outline-none duration-180 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-96 data-[state=open]:zoom-in-96',
        props.class,
      )"
    >
      <slot />
      <DialogClose v-if="props.showCloseButton" />
    </DialogContent>
  </DialogPortal>
</template>
