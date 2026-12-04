<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'

import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{
  modelValue: string
  placeholder?: string
  disabled?: boolean
  loading?: boolean
  submitOnEnter?: boolean
  submitOnShiftEnter?: boolean
  multiline?: boolean
  class?: string
}>(), {
  placeholder: '',
  submitOnEnter: true,
  submitOnShiftEnter: false,
  multiline: true,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'submit': []
}>()

const textareaRef = ref<HTMLTextAreaElement | null>(null)
const canSubmit = computed(() => props.modelValue.trim().length > 0 && !props.disabled && !props.loading)

function resizeTextarea() {
  const el = textareaRef.value
  if (!el)
    return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`
}

watch(() => props.modelValue, () => {
  void nextTick(resizeTextarea)
})

function handleInput(event: Event) {
  const target = event.target as HTMLTextAreaElement
  emit('update:modelValue', target.value)
}

function handleKeydown(event: KeyboardEvent) {
  if (event.isComposing)
    return

  if (props.submitOnShiftEnter && event.key === 'Enter' && event.shiftKey) {
    event.preventDefault()
    if (canSubmit.value)
      emit('submit')
    return
  }

  if (props.submitOnEnter && event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    if (canSubmit.value)
      emit('submit')
  }
}

defineExpose({
  focus: () => textareaRef.value?.focus(),
})
</script>

<template>
  <div
    :class="cn(
      'flex items-end gap-2 rounded-[14px] border border-[var(--border-default)] bg-[var(--surface-elevated)] p-1.5 pl-3 shadow-[var(--shadow-sm)] transition-all duration-150 focus-within:border-[var(--accent-solid)] focus-within:ring-2 focus-within:ring-[var(--accent-ring)]',
      props.class,
    )"
  >
    <div v-if="$slots.leading" class="flex shrink-0 items-center pb-0.5">
      <slot name="leading" />
    </div>

    <textarea
      ref="textareaRef"
      :value="modelValue"
      :placeholder="placeholder"
      :disabled="disabled"
      rows="1"
      class="max-h-40 min-h-8.5 flex-1 resize-none border-0 bg-transparent py-1.5 text-sm text-[var(--fg-primary)] leading-5.5 outline-none placeholder:text-[var(--fg-quaternary)] focus-visible:outline-none"
      @input="handleInput"
      @keydown="handleKeydown"
    />

    <div class="flex shrink-0 items-center gap-1 pb-0.5">
      <slot name="trailing" />
      <button
        type="button"
        :disabled="!canSubmit"
        :aria-label="placeholder"
        class="h-8 w-8 inline-flex cursor-pointer items-center justify-center rounded-[9px] bg-[var(--accent-solid)] text-[var(--accent-fg)] shadow-[var(--shadow-xs)] transition-all duration-150 active:scale-95 disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] hover:bg-[var(--accent-solid-hover)] disabled:text-[var(--fg-quaternary)] disabled:shadow-none"
        @click="canSubmit && emit('submit')"
      >
        <span v-if="loading" class="i-lucide-loader-2 h-4 w-4 animate-spin" />
        <span v-else class="i-lucide-arrow-up h-4 w-4 stroke-[2.2]" />
      </button>
    </div>
  </div>
</template>
