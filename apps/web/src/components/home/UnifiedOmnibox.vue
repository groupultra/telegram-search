<script setup lang="ts">
import type { CoreDialog } from '@tg-search/core'

import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover'

export type HomeMode = 'all' | 'messages' | 'photos' | 'ask'

const props = withDefaults(defineProps<{
  modelValue: string
  mode: HomeMode
  selectedChatIds: number[]
  chats: CoreDialog[]
  active?: boolean
  loading?: boolean
}>(), {
  active: false,
  loading: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'update:mode': [value: HomeMode]
  'update:selectedChatIds': [value: number[]]
  'submit': []
  'clear': []
}>()

const { t } = useI18n()
const inputRef = ref<HTMLInputElement | null>(null)
const scopeSearch = ref('')
const isScopeOpen = ref(false)

const modes = computed<{ id: HomeMode, label: string }[]>(() => [
  { id: 'all', label: t('home.modeAll') },
  { id: 'messages', label: t('home.modeMessages') },
  { id: 'photos', label: t('home.modePhotos') },
  { id: 'ask', label: t('home.modeAsk') },
])

const selectedChatSet = computed(() => new Set(props.selectedChatIds))
const selectedChatObjects = computed(() =>
  props.chats.filter(c => selectedChatSet.value.has(c.id)),
)

const scopeLabel = computed(() => {
  if (props.selectedChatIds.length === 0)
    return t('home.scopeAll')
  if (props.selectedChatIds.length === 1)
    return selectedChatObjects.value[0]?.name || `Chat ${props.selectedChatIds[0]}`
  return t('home.scopeCount', { count: props.selectedChatIds.length })
})

const filteredScopeChats = computed(() => {
  const q = scopeSearch.value.trim().toLowerCase()
  if (!q)
    return props.chats.slice(0, 40)
  return props.chats
    .filter(c => c.name.toLowerCase().includes(q) || String(c.id).includes(q))
    .slice(0, 40)
})

function toggleChat(chatId: number) {
  const next = new Set(props.selectedChatIds)
  if (next.has(chatId))
    next.delete(chatId)
  else
    next.add(chatId)
  emit('update:selectedChatIds', Array.from(next))
}

function clearScope() {
  emit('update:selectedChatIds', [])
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault()
    if (event.metaKey || event.ctrlKey) {
      emit('update:mode', 'ask')
      void nextTick(() => emit('submit'))
      return
    }
    emit('submit')
  }
}

function focus() {
  inputRef.value?.focus()
}

defineExpose({ focus })
</script>

<template>
  <!-- Left Folio query line: hanging search icon at x=60, text & underline strictly x=96..656 -->
  <div class="relative shrink-0 px-5 transition-all duration-240 ease-out md:pl-[96px] md:pr-[64px]">
    <!-- Hanging icon in x=60 gutter (desktop only) -->
    <span
      class="pointer-events-none absolute top-[11px] h-4.5 w-4.5 hidden md:left-[60px] md:inline-block"
      :class="[
        props.loading
          ? 'i-lucide-loader-2 animate-spin text-[var(--fg-primary)]'
          : 'i-lucide-search text-[var(--fg-tertiary)]',
      ]"
    />

    <!-- 22px underline input -->
    <div class="flex items-center gap-3 border-b border-[var(--border-default)] pb-2.5 transition-colors focus-within:border-[var(--fg-primary)]">
      <input
        ref="inputRef"
        :value="props.modelValue"
        type="text"
        :placeholder="t('home.placeholder')"
        class="min-w-0 flex-1 bg-transparent text-[19px] text-[var(--fg-primary)] font-normal leading-[30px] tracking-[-0.015em] outline-none md:text-[22px] placeholder:text-[var(--fg-quaternary)]"
        @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
        @keydown="handleKeydown"
      >

      <button
        v-if="props.modelValue.length > 0 || props.active"
        type="button"
        class="h-6 w-6 inline-flex shrink-0 cursor-pointer items-center justify-center text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)]"
        :title="t('home.clearSession')"
        @click="emit('clear')"
      >
        <span class="i-lucide-x h-4 w-4" />
      </button>
    </div>

    <!-- Mode words (left x=96) + Scope selector (right aligned x=656) -->
    <div class="mt-3 flex items-center justify-between gap-4">
      <div class="flex items-center gap-5">
        <button
          v-for="item in modes"
          :key="item.id"
          type="button"
          class="cursor-pointer text-[13px] transition-colors"
          :class="props.mode === item.id
            ? 'text-[var(--fg-primary)] font-medium'
            : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
          @click="emit('update:mode', item.id)"
        >
          {{ item.label }}
        </button>
      </div>

      <Popover v-model:open="isScopeOpen">
        <PopoverTrigger as-child>
          <button
            type="button"
            class="max-w-[180px] cursor-pointer truncate text-[13px] transition-colors"
            :class="props.selectedChatIds.length > 0
              ? 'text-[var(--fg-primary)] font-medium'
              : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
          >
            {{ scopeLabel }}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" :side-offset="8" class="w-68 p-0">
          <div class="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2.5">
            <input
              v-model="scopeSearch"
              type="text"
              :placeholder="t('chatSelector.searchPlaceholder')"
              class="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)]"
            >
            <button
              v-if="props.selectedChatIds.length > 0"
              type="button"
              class="cursor-pointer text-[12px] text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]"
              @click="clearScope"
            >
              {{ t('common.clear') }}
            </button>
          </div>
          <div class="max-h-64 overflow-y-auto py-1">
            <button
              v-for="chat in filteredScopeChats"
              :key="chat.id"
              type="button"
              class="w-full flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-[13px] transition-colors hover:bg-[var(--surface-subtle)]"
              :class="selectedChatSet.has(chat.id) ? 'bg-[var(--surface-subtle)] text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-secondary)]'"
              @click="toggleChat(chat.id)"
            >
              <span class="truncate">{{ chat.name }}</span>
              <span
                v-if="selectedChatSet.has(chat.id)"
                class="i-lucide-check h-3.5 w-3.5 shrink-0 text-[var(--fg-primary)]"
              />
            </button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  </div>
</template>
