<script setup lang="ts">
import { useVModel } from '@vueuse/core'
import { ref } from 'vue'

import { cn } from '@/lib/utils'

const props = defineProps<{
  class?: string
  defaultValue?: string | number
  modelValue?: string | number
}>()

const emits = defineEmits<{
  (e: 'update:modelValue', payload: string | number): void
}>()

const modelValue = useVModel(props, 'modelValue', emits, {
  passive: true,
  defaultValue: props.defaultValue,
})

const textareaEl = ref<HTMLTextAreaElement | null>(null)

defineExpose({
  focus: () => textareaEl.value?.focus(),
  el: textareaEl,
})
</script>

<template>
  <textarea
    ref="textareaEl"
    v-model="modelValue"
    :class="cn(
      'flex min-h-[72px] w-full rounded-[14px] border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-quaternary)] transition-all duration-150 focus-visible:border-[var(--accent-solid)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:cursor-not-allowed disabled:opacity-45',
      props.class,
    )"
  />
</template>
