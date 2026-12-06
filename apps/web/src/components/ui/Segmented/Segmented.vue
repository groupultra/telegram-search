<script setup lang="ts" generic="T extends string | number">
import { cn } from '@/lib/utils'

export interface SegmentedOption<V extends string | number = string> {
  value: V
  label: string
  icon?: string
  disabled?: boolean
}

const props = withDefaults(defineProps<{
  modelValue: T
  options: readonly SegmentedOption<T>[]
  size?: 'sm' | 'md' | 'lg'
  block?: boolean
  disabled?: boolean
  class?: string
}>(), {
  size: 'md',
})

const emit = defineEmits<{
  'update:modelValue': [value: T]
  'select': [value: T, event: MouseEvent]
}>()

const itemHeightClass = {
  sm: 'h-7 px-3 text-xs gap-1 rounded-full',
  md: 'h-8 px-3.5 text-[13px] gap-1.5 rounded-full',
  lg: 'h-9 px-4 text-sm gap-1.5 rounded-full',
}

function handleClick(option: SegmentedOption<T>, event: MouseEvent) {
  if (props.disabled || option.disabled) {
    return
  }
  emit('update:modelValue', option.value)
  emit('select', option.value, event)
}
</script>

<template>
  <div
    role="tablist"
    :class="cn(
      'inline-flex items-center gap-0.5 rounded-full bg-[var(--surface-subtle)] p-[3px]',
      block && 'flex w-full',
      props.class,
    )"
  >
    <button
      v-for="option in options"
      :key="String(option.value)"
      type="button"
      role="tab"
      :aria-selected="modelValue === option.value"
      :disabled="disabled || option.disabled"
      :class="cn(
        'spring-press inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap font-medium disabled:pointer-events-none disabled:opacity-45',
        itemHeightClass[size],
        block && 'flex-1',
        modelValue === option.value
          ? 'bg-[var(--surface-elevated)] text-[var(--fg-primary)] shadow-[var(--shadow-sm)]'
          : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]',
      )"
      @click="handleClick(option, $event)"
    >
      <span v-if="option.icon" :class="cn(option.icon, 'h-3.5 w-3.5 shrink-0')" />
      <span>{{ option.label }}</span>
    </button>
  </div>
</template>
