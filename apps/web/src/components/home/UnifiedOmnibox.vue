<script setup lang="ts">
import type { CoreDialog } from '@tg-search/core'

import { usePreferredReducedMotion } from '@vueuse/core'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { Input } from '../ui/Input'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover'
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
const inputRef = ref<HTMLInputElement | null>(null)
const capsuleRef = ref<HTMLElement | null>(null)
const scopeSearch = ref('')
const isScopeOpen = ref(false)

const modeOptions = computed<{ value: HomeMode, label: string, icon: string }[]>(() => [
  { value: 'all', label: t('home.modeAll'), icon: 'i-lucide-layers' },
  { value: 'messages', label: t('home.modeMessages'), icon: 'i-lucide-message-square' },
  { value: 'photos', label: t('home.modePhotos'), icon: 'i-lucide-image' },
  { value: 'ask', label: t('home.modeAsk'), icon: 'i-lucide-sparkles' },
])

const hasText = computed(() => props.modelValue.length > 0)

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

function handleInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLInputElement).value)
}

// The border glow follows the pointer; written straight to CSS variables to avoid re-rendering per mousemove.
function trackPointer(event: MouseEvent) {
  const el = capsuleRef.value
  if (!el)
    return
  const rect = el.getBoundingClientRect()
  el.style.setProperty('--mx', `${event.clientX - rect.left}px`)
  el.style.setProperty('--my', `${event.clientY - rect.top}px`)
}

// Idle placeholder types out example questions so the empty stage still feels alive.
const reducedMotion = usePreferredReducedMotion()
const exampleLines = computed(() => [
  t('home.example1'),
  t('home.example2'),
  t('home.example3'),
  t('home.example4'),
])
const typedText = ref('')
const isTypewriterRunning = computed(() =>
  !props.active && !hasText.value && reducedMotion.value !== 'reduce',
)
const ghostText = computed(() =>
  isTypewriterRunning.value ? typedText.value : t('home.placeholder'),
)

let typewriterTimer: number | undefined
let lineIndex = 0
let charIndex = 0
let direction: 1 | -1 = 1

function stepTypewriter() {
  if (!isTypewriterRunning.value) {
    typewriterTimer = undefined
    return
  }

  const line = exampleLines.value[lineIndex % exampleLines.value.length] ?? ''
  charIndex = Math.max(0, Math.min(line.length, charIndex + direction))
  typedText.value = line.slice(0, charIndex)

  let wait = direction > 0 ? 75 : 28
  if (charIndex === line.length && direction > 0) {
    direction = -1
    wait = 1900
  }
  else if (charIndex === 0 && direction < 0) {
    direction = 1
    lineIndex += 1
    wait = 380
  }

  typewriterTimer = window.setTimeout(stepTypewriter, wait)
}

function startTypewriter() {
  if (typewriterTimer !== undefined || !isTypewriterRunning.value)
    return
  typewriterTimer = window.setTimeout(stepTypewriter, 300)
}

watch(isTypewriterRunning, (running) => {
  if (running)
    startTypewriter()
})
onMounted(startTypewriter)
onBeforeUnmount(() => {
  if (typewriterTimer !== undefined)
    window.clearTimeout(typewriterTimer)
})

function focus() {
  inputRef.value?.focus()
}

defineExpose({ focus })
</script>

<template>
  <!--
    One search capsule for the whole Search page. On desktop it is absolutely positioned and
    morphs between the hero slot and the top-centre dock; the page provides the slot
    coordinates as CSS variables (see `.home` in pages/index.vue).
  -->
  <div
    ref="capsuleRef"
    class="omni"
    :class="{
      'is-docked': props.active,
      'is-ask': props.mode === 'ask',
    }"
    @mousemove="trackPointer"
  >
    <span
      class="omni-glyph"
      :class="props.loading
        ? 'i-lucide-loader-2 animate-spin'
        : props.mode === 'ask' ? 'i-lucide-sparkles' : 'i-lucide-search'"
    />

    <div class="omni-field">
      <div v-if="!hasText" class="omni-ghost" aria-hidden="true">
        <span class="truncate">{{ ghostText }}</span>
        <i v-if="isTypewriterRunning" class="omni-caret" />
      </div>
      <input
        ref="inputRef"
        :value="props.modelValue"
        type="text"
        class="omni-input"
        autocomplete="off"
        spellcheck="false"
        :aria-label="t('home.placeholder')"
        @input="handleInput"
        @keydown="handleKeydown"
      >
    </div>

    <button
      v-if="hasText || props.active"
      type="button"
      class="omni-icon-btn"
      :title="t('home.clearSession')"
      :aria-label="t('home.clearSession')"
      @click="emit('clear')"
    >
      <span class="i-lucide-x h-4 w-4" />
    </button>
    <kbd v-else class="omni-kbd">/</kbd>

    <button
      v-if="props.mode === 'ask' && hasText"
      type="button"
      class="omni-go anim-pop"
      :aria-label="t('home.askAction')"
      @click="emit('submit')"
    >
      <span class="i-lucide-arrow-up h-4 w-4" />
    </button>
  </div>

  <div
    class="omni-modes"
    :class="{ 'is-docked': props.active }"
  >
    <div class="flex shrink-0 items-center gap-1" role="tablist">
      <button
        v-for="option in modeOptions"
        :key="option.value"
        type="button"
        role="tab"
        :aria-selected="props.mode === option.value"
        class="spring-press h-8 inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13px] font-medium"
        :class="props.mode === option.value
          ? [
            'bg-[var(--surface-panel)] shadow-[inset_0_0_0_1px_var(--border-subtle)]',
            option.value === 'ask' ? 'text-[var(--accent-2)]' : 'text-[var(--fg-primary)]',
          ]
          : 'text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'"
        @click="emit('update:mode', option.value)"
      >
        <span :class="option.icon" class="h-3.5 w-3.5 shrink-0" />
        <span>{{ option.label }}</span>
      </button>
    </div>

    <Popover v-model:open="isScopeOpen">
      <PopoverTrigger as-child>
        <button
          type="button"
          class="spring-press h-8 max-w-[180px] inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13px] font-medium"
          :class="props.selectedChatIds.length > 0
            ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
            : 'text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'"
        >
          <span class="i-lucide-filter h-3.5 w-3.5 shrink-0" />
          <span class="truncate">{{ scopeLabel }}</span>
        </button>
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
            class="w-full flex cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-[var(--surface-hover)]"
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
</template>

<style scoped>
.omni {
  position: relative;
  z-index: 40;
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
  height: 52px;
  margin: 4px 16px 0;
  padding: 0 8px 0 18px;
  border: 1px solid var(--border-subtle);
  border-radius: 9999px;
  background: var(--surface-elevated);
  box-shadow: var(--shadow-overlay);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
}

/* Pointer-following gradient border */
.omni::before {
  position: absolute;
  inset: -1px;
  padding: 1.5px;
  border-radius: inherit;
  background: radial-gradient(220px circle at var(--mx, 50%) var(--my, -40px), var(--accent-solid), var(--accent-2) 45%, transparent 75%);
  content: '';
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.35s;
  -webkit-mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask:
    linear-gradient(#000 0 0) content-box exclude,
    linear-gradient(#000 0 0);
}

.omni:hover::before,
.omni:focus-within::before {
  opacity: 1;
}

.omni-glyph {
  flex: none;
  width: 18px;
  height: 18px;
  color: var(--fg-tertiary);
  transition:
    color 0.3s,
    transform 0.5s var(--spring);
}

.omni:focus-within .omni-glyph {
  color: var(--accent-solid);
  transform: scale(1.08);
}

.omni.is-ask .omni-glyph {
  color: var(--accent-2);
}

.omni-field {
  position: relative;
  flex: 1;
  min-width: 0;
  height: 100%;
}

.omni-input,
.omni-ghost {
  position: absolute;
  inset: 0;
  width: 100%;
  font-size: 16px;
  letter-spacing: -0.01em;
  transition: font-size 0.6s var(--spring);
}

.omni-input {
  border: 0;
  outline: 0;
  background: none;
  color: var(--fg-primary);
}

.omni-ghost {
  display: flex;
  align-items: center;
  color: var(--fg-tertiary);
  pointer-events: none;
  white-space: nowrap;
}

.omni-caret {
  flex: none;
  width: 1.5px;
  height: 1.1em;
  margin-left: 2px;
  background: var(--accent-solid);
  animation: omni-blink 1s steps(2) infinite;
}

.omni-kbd {
  display: none;
  flex: none;
  place-items: center;
  min-width: 26px;
  height: 26px;
  margin-right: 8px;
  padding: 0 8px;
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
  background: var(--surface-subtle);
  color: var(--fg-tertiary);
  font-family: var(--font-mono);
  font-size: 12px;
}

.omni-icon-btn {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 9999px;
  color: var(--fg-tertiary);
  cursor: pointer;
  transition:
    background-color 0.2s,
    color 0.2s,
    transform 0.45s var(--spring);
}

.omni-icon-btn:hover {
  background: var(--surface-hover);
  color: var(--fg-primary);
}

.omni-icon-btn:active,
.omni-go:active {
  transform: scale(0.9);
}

.omni-go {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 9999px;
  background: var(--accent-gradient);
  color: #fff;
  cursor: pointer;
  transition: transform 0.45s var(--spring);
}

.omni-modes {
  z-index: 20;
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding: 10px 16px 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.omni-modes::-webkit-scrollbar {
  display: none;
}

@keyframes omni-blink {
  50% {
    opacity: 0;
  }
}

/* Desktop: the capsule leaves the flow and morphs between two slots. */
@media (min-width: 768px) {
  .omni {
    position: absolute;
    top: var(--omni-top);
    left: 50%;
    width: min(680px, calc(100vw - 48px));
    height: 64px;
    margin: 0;
    padding: 0 12px 0 24px;
    transform: translateX(-50%);
    transition:
      top 0.7s var(--spring),
      width 0.7s var(--spring),
      height 0.7s var(--spring),
      padding 0.7s var(--spring),
      box-shadow 0.4s;
  }

  .omni-input,
  .omni-ghost {
    font-size: 19px;
  }

  .omni-kbd {
    display: grid;
  }

  .omni-go {
    width: 44px;
    height: 44px;
  }

  .omni.is-docked {
    top: var(--dock-top);
    width: var(--dock-width);
    height: 44px;
    padding: 0 6px 0 16px;
    box-shadow: var(--shadow-md);
  }

  .omni.is-docked .omni-input,
  .omni.is-docked .omni-ghost {
    font-size: 14.5px;
  }

  .omni.is-docked .omni-go {
    width: 32px;
    height: 32px;
  }

  .omni-modes {
    position: absolute;
    top: calc(var(--omni-top) + 82px);
    left: 50%;
    padding: 0;
    overflow: visible;
    transform: translateX(-50%);
    transition:
      top 0.7s var(--spring),
      left 0.7s var(--spring),
      transform 0.7s var(--spring);
  }

  .omni-modes.is-docked {
    top: calc(var(--active-top) + 4px);
    left: 24px;
    transform: translateX(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .omni,
  .omni-modes,
  .omni-input,
  .omni-ghost {
    transition: none;
  }
}
</style>
