<script setup lang="ts">
import type { CoreDialog } from '@tg-search/core'

import type { SegmentedOption } from '../ui/Segmented'

import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { Input } from '../ui/Input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover'
import { Segmented } from '../ui/Segmented'
import { Separator } from '../ui/Separator'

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
const inputRef = ref<InstanceType<typeof Input> | null>(null)
const scopeSearch = ref('')
const isScopeOpen = ref(false)

const modeOptions = computed<SegmentedOption<HomeMode>[]>(() => [
  { value: 'all', label: t('home.modeAll') },
  { value: 'messages', label: t('home.modeMessages') },
  { value: 'photos', label: t('home.modePhotos') },
  { value: 'ask', label: t('home.modeAsk') },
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
  <!-- Left Folio query box: standard shadcn Input + Segmented modes + Popover scope picker -->
  <div class="shrink-0 px-5 transition-all duration-240 ease-out md:pl-[96px] md:pr-[64px]">
    <div class="relative flex items-center">
      <span
        class="pointer-events-none absolute left-3.5 h-4 w-4"
        :class="props.loading
          ? 'i-lucide-loader-2 animate-spin text-[var(--fg-primary)]'
          : 'i-lucide-search text-[var(--fg-tertiary)]'"
      />

      <Input
        ref="inputRef"
        :model-value="props.modelValue"
        type="text"
        size="lg"
        :placeholder="t('home.placeholder')"
        class="h-11 pl-10 pr-10 text-[15px]"
        @update:model-value="v => emit('update:modelValue', String(v))"
        @keydown="handleKeydown"
      />

      <div class="absolute right-1.5 flex items-center gap-1">
        <Button
          v-if="props.modelValue.length > 0 || props.active"
          type="button"
          variant="ghost"
          size="icon"
          icon="i-lucide-x"
          class="h-7 w-7 text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]"
          :title="t('home.clearSession')"
          @click="emit('clear')"
        />
        <kbd
          v-else
          class="mr-2 border border-[var(--border-subtle)] rounded-[5px] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--fg-tertiary)] font-mono hidden md:inline-block"
        >
          /
        </kbd>
      </div>
    </div>

    <!-- Mode Segmented Control + Scope Popover -->
    <div class="mt-3 flex flex-wrap items-center justify-between gap-2.5">
      <Segmented
        :model-value="props.mode"
        :options="modeOptions"
        size="sm"
        @update:model-value="v => emit('update:mode', v)"
      />

      <Popover v-model:open="isScopeOpen">
        <PopoverTrigger as-child>
          <Button
            type="button"
            :variant="props.selectedChatIds.length > 0 ? 'secondary' : 'outline'"
            size="sm"
            class="max-w-[180px] gap-1.5"
          >
            <span class="i-lucide-filter h-3.5 w-3.5 shrink-0 text-[var(--fg-tertiary)]" />
            <span class="truncate">{{ scopeLabel }}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" :side-offset="8" class="w-72 p-0">
          <div class="flex items-center gap-2 p-2.5">
            <Input
              v-model="scopeSearch"
              type="text"
              size="sm"
              variant="filled"
              :placeholder="t('chatSelector.searchPlaceholder')"
              class="min-w-0 flex-1"
            />
            <Button
              v-if="props.selectedChatIds.length > 0"
              type="button"
              variant="ghost"
              size="sm"
              class="shrink-0"
              @click="clearScope"
            >
              {{ t('common.clear') }}
            </Button>
          </div>
          <Separator />
          <div class="max-h-64 overflow-y-auto p-1">
            <label
              v-for="chat in filteredScopeChats"
              :key="chat.id"
              class="w-full flex cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-[var(--surface-subtle)]"
              :class="selectedChatSet.has(chat.id) ? 'bg-[var(--surface-subtle)] text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-secondary)]'"
            >
              <Checkbox
                :model-value="selectedChatSet.has(chat.id)"
                @update:model-value="() => toggleChat(chat.id)"
              />
              <span class="truncate">{{ chat.name }}</span>
            </label>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  </div>
</template>
