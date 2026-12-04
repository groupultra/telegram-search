<script setup lang="ts">
import type { CoreDialog } from '@tg-search/core'

import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import EntityAvatar from '../avatar/EntityAvatar.vue'

import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover'

export type HomeMode = 'all' | 'messages' | 'photos' | 'ask'

const props = withDefaults(defineProps<{
  modelValue: string
  mode: HomeMode
  selectedChatIds: number[]
  chats: CoreDialog[]
  docked?: boolean
  loading?: boolean
}>(), {
  docked: false,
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
    return selectedChatObjects.value[0]?.name || `ID ${props.selectedChatIds[0]}`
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
  <div
    class="w-full transition-all duration-200"
    :class="props.docked ? 'border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] px-5 py-3 md:px-8' : 'max-w-[660px]'"
  >
    <div :class="props.docked ? 'mx-auto max-w-3xl' : ''">
      <!-- Pure minimal query line -->
      <div
        class="flex items-center gap-3 transition-colors"
        :class="props.docked
          ? 'py-1'
          : 'border-b border-[var(--border-strong)] pb-3 focus-within:border-[var(--fg-primary)]'"
      >
        <span
          class="h-4.5 w-4.5 shrink-0 transition-colors"
          :class="[
            props.loading
              ? 'i-lucide-loader-2 animate-spin text-[var(--fg-primary)]'
              : props.mode === 'ask'
                ? 'i-lucide-sparkles text-[var(--accent-soft-fg)]'
                : 'i-lucide-search text-[var(--fg-tertiary)]',
          ]"
        />

        <input
          ref="inputRef"
          :value="props.modelValue"
          type="text"
          :placeholder="props.mode === 'ask' ? t('home.askPlaceholder') : t('home.placeholder')"
          class="min-w-0 flex-1 bg-transparent text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)]"
          :class="props.docked ? 'text-[15px]' : 'text-[18px] tracking-[-0.015em]'"
          @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
          @keydown="handleKeydown"
        >

        <button
          v-if="props.modelValue.length > 0"
          type="button"
          class="h-6 w-6 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--fg-quaternary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
          :title="t('home.clearSession')"
          @click="emit('clear')"
        >
          <span class="i-lucide-x h-3.5 w-3.5" />
        </button>

        <button
          v-if="props.mode === 'ask' || props.modelValue.trim().length > 0"
          type="button"
          :disabled="!props.modelValue.trim() || props.loading"
          class="h-7 w-7 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--accent-solid)] text-[var(--accent-fg)] transition-opacity disabled:cursor-not-allowed disabled:opacity-25 hover:opacity-90"
          @click="emit('submit')"
        >
          <span class="i-lucide-arrow-up h-3.5 w-3.5" />
        </button>
      </div>

      <!-- Quiet inline mode + scope controls -->
      <div
        class="flex flex-wrap items-center justify-between gap-2"
        :class="props.docked ? 'mt-2' : 'mt-3'"
      >
        <!-- Mode switcher (pure typography, no box chrome) -->
        <div class="flex items-center gap-4">
          <button
            v-for="item in modes"
            :key="item.id"
            type="button"
            class="inline-flex cursor-pointer items-center gap-1 text-[12.5px] transition-colors"
            :class="props.mode === item.id
              ? 'text-[var(--fg-primary)] font-medium'
              : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
            @click="emit('update:mode', item.id)"
          >
            <span v-if="item.id === 'ask'" class="i-lucide-sparkles h-3 w-3" />
            <span>{{ item.label }}</span>
          </button>
        </div>

        <!-- Inline Chat Scope Popover -->
        <div class="flex items-center gap-2">
          <Popover v-model:open="isScopeOpen">
            <PopoverTrigger as-child>
              <button
                type="button"
                class="max-w-[200px] inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2 py-0.5 text-xs transition-colors"
                :class="props.selectedChatIds.length > 0
                  ? 'bg-[var(--surface-muted)] text-[var(--fg-primary)] font-medium'
                  : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
              >
                <span class="i-lucide-at-sign h-3 w-3 shrink-0 opacity-70" />
                <span class="truncate">{{ scopeLabel }}</span>
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" :side-offset="6" class="w-72 p-0">
              <div class="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
                <span class="i-lucide-search h-3.5 w-3.5 text-[var(--fg-tertiary)]" />
                <input
                  v-model="scopeSearch"
                  type="text"
                  :placeholder="t('chatSelector.searchPlaceholder')"
                  class="min-w-0 flex-1 bg-transparent text-xs text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)]"
                >
                <button
                  v-if="props.selectedChatIds.length > 0"
                  type="button"
                  class="cursor-pointer text-[11px] text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]"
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
                  class="w-full flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-left text-xs transition-colors hover:bg-[var(--surface-hover)]"
                  @click="toggleChat(chat.id)"
                >
                  <EntityAvatar
                    :id="chat.id"
                    entity="other"
                    entity-type="chat"
                    :file-id="chat.avatarFileId"
                    :name="chat.name"
                    size="xs"
                    class="shrink-0"
                  />
                  <span class="min-w-0 flex-1 truncate text-[var(--fg-primary)]">{{ chat.name }}</span>
                  <span
                    v-if="selectedChatSet.has(chat.id)"
                    class="i-lucide-check h-3.5 w-3.5 shrink-0 text-[var(--fg-primary)]"
                  />
                </button>
              </div>
            </PopoverContent>
          </Popover>

          <button
            v-if="props.selectedChatIds.length > 0"
            type="button"
            class="h-4.5 w-4.5 inline-flex cursor-pointer items-center justify-center rounded-full text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
            :title="t('common.clear')"
            @click="clearScope"
          >
            <span class="i-lucide-x h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
