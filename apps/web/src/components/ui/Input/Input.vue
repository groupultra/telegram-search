<script setup lang="ts">
import type { ControlSize } from '../styles'

import { useVModel } from '@vueuse/core'
import { computed, ref } from 'vue'

import { cn } from '@/lib/utils'

import { CONTROL_HEIGHT, CONTROL_RADIUS } from '../styles'

const props = withDefaults(defineProps<{
  defaultValue?: string | number
  modelValue?: string | number
  size?: ControlSize
  variant?: 'outlined' | 'filled'
  class?: string
}>(), {
  size: 'md',
  variant: 'outlined',
})

const emits = defineEmits<{
  (e: 'update:modelValue', payload: string | number): void
}>()

const modelValue = useVModel(props, 'modelValue', emits, {
  passive: true,
  defaultValue: props.defaultValue,
})

const inputEl = ref<HTMLInputElement | null>(null)

const variantClass = computed(() => {
  if (props.variant === 'filled') {
    return 'border border-transparent bg-[var(--surface-subtle)] hover:bg-[var(--surface-active)] focus-visible:border-[var(--accent-solid)]'
  }
  return 'border border-[var(--border-default)] bg-[var(--surface-subtle)] hover:border-[var(--border-strong)] focus-visible:border-[var(--accent-solid)]'
})

defineExpose({
  focus: () => inputEl.value?.focus(),
  el: inputEl,
})
</script>

<template>
  <input
    ref="inputEl"
    v-model="modelValue"
    :class="cn(
      'flex w-full px-3 text-[var(--fg-primary)] transition-all duration-150 file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-[var(--fg-tertiary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-ring)] disabled:cursor-not-allowed disabled:opacity-45',
      CONTROL_HEIGHT[size],
      CONTROL_RADIUS[size],
      variantClass,
      props.class,
    )"
  >
</template>
