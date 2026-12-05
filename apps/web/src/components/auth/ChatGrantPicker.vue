<script setup lang="ts">
import type { ChatFilterCategory, ConsentChatItem, ConsentChatType } from '../../lib/server-auth'

import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { filterConsentChats } from '../../lib/server-auth'

const props = defineProps<{
  mode: 'selected' | 'all'
  selectedIds: string[]
  chats: ConsentChatItem[]
  loading?: boolean
  accountConnected?: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:mode': [value: 'selected' | 'all']
  'update:selectedIds': [value: string[]]
}>()

const { t } = useI18n()

const searchQuery = ref('')
const activeCategory = ref<ChatFilterCategory>('all')

const categories: Array<{ id: ChatFilterCategory, labelKey: string }> = [
  { id: 'all', labelKey: 'serverAuth.consent.chatScope.filterAll' },
  { id: 'groups', labelKey: 'serverAuth.consent.chatScope.filterGroups' },
  { id: 'channels', labelKey: 'serverAuth.consent.chatScope.filterChannels' },
  { id: 'direct', labelKey: 'serverAuth.consent.chatScope.filterDirect' },
]

const selectedSet = computed(() => new Set(props.selectedIds))

const filteredChats = computed(() => filterConsentChats(props.chats, {
  query: searchQuery.value,
  category: activeCategory.value,
}))

function chatTypeLabel(type: ConsentChatType): string {
  switch (type) {
    case 'group':
    case 'supergroup':
      return t('serverAuth.consent.chatScope.typeGroup')
    case 'channel':
      return t('serverAuth.consent.chatScope.typeChannel')
    case 'bot':
      return t('serverAuth.consent.chatScope.typeBot')
    default:
      return t('serverAuth.consent.chatScope.typeDirect')
  }
}

function toggleChat(chatId: string) {
  if (props.disabled)
    return
  const next = new Set(props.selectedIds)
  if (next.has(chatId))
    next.delete(chatId)
  else
    next.add(chatId)
  emit('update:selectedIds', [...next])
}

function clearSelection() {
  if (props.disabled)
    return
  emit('update:selectedIds', [])
}
</script>

<template>
  <div class="space-y-4">
    <div class="space-y-1">
      <p class="text-[14px] text-[var(--fg-primary)] font-medium">
        {{ t('serverAuth.consent.chatScope.title') }}
      </p>
      <p class="text-[12px] text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.description') }}
      </p>
    </div>

    <!-- Plain-text scope mode switch -->
    <div class="flex items-center gap-5 text-[13px]">
      <button
        type="button"
        :disabled="disabled"
        class="cursor-pointer transition-colors disabled:opacity-45"
        :class="mode === 'selected'
          ? 'text-[var(--fg-primary)] font-medium'
          : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
        @click="emit('update:mode', 'selected')"
      >
        {{ t('serverAuth.consent.chatScope.selectedChats') }}
      </button>
      <button
        type="button"
        :disabled="disabled"
        class="cursor-pointer transition-colors disabled:opacity-45"
        :class="mode === 'all'
          ? 'text-[var(--fg-primary)] font-medium'
          : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
        @click="emit('update:mode', 'all')"
      >
        {{ t('serverAuth.consent.chatScope.allChats') }}
      </button>
    </div>

    <p
      v-if="mode === 'all'"
      class="border-l-2 border-[var(--status-warning)] pl-3 text-[12px] text-[var(--status-warning-fg)] leading-[18px]"
    >
      {{ t('serverAuth.consent.chatScope.allChatsWarning') }}
    </p>

    <div v-else class="space-y-3">
      <!-- Borderless underline search -->
      <div class="border-b border-[var(--border-subtle)] pb-1.5 transition-colors focus-within:border-[var(--fg-primary)]">
        <input
          v-model="searchQuery"
          type="search"
          :disabled="disabled || loading"
          :placeholder="t('serverAuth.consent.chatScope.searchPlaceholder')"
          class="w-full bg-transparent text-[13px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)] disabled:opacity-45"
        >
      </div>

      <!-- Plain-text category filter & count -->
      <div class="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <div class="flex flex-wrap items-center gap-4">
          <button
            v-for="cat in categories"
            :key="cat.id"
            type="button"
            :disabled="disabled || loading"
            class="cursor-pointer transition-colors disabled:opacity-45"
            :class="activeCategory === cat.id
              ? 'text-[var(--fg-primary)] font-medium'
              : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
            @click="activeCategory = cat.id"
          >
            {{ t(cat.labelKey) }}
          </button>
        </div>

        <div class="flex items-center gap-3 text-[var(--fg-tertiary)] tabular-nums">
          <span>{{ t('serverAuth.consent.chatScope.selectedCount', { count: selectedIds.length }) }}</span>
          <button
            v-if="selectedIds.length > 0"
            type="button"
            class="cursor-pointer text-[var(--fg-primary)] hover:opacity-75"
            :disabled="disabled"
            @click="clearSelection"
          >
            {{ t('serverAuth.consent.chatScope.clear') }}
          </button>
        </div>
      </div>

      <p v-if="loading" class="py-6 text-[13px] text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.loading') }}
      </p>

      <p v-else-if="chats.length === 0" class="py-6 text-[13px] text-[var(--fg-tertiary)]">
        {{ accountConnected ? t('serverAuth.consent.chatScope.noChats') : t('serverAuth.consent.chatScope.notConnected') }}
      </p>

      <p v-else-if="filteredChats.length === 0" class="py-6 text-[13px] text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.noMatches') }}
      </p>

      <ul v-else class="max-h-44 overflow-y-auto border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
        <li v-for="chat in filteredChats" :key="chat.id">
          <button
            type="button"
            role="checkbox"
            :aria-checked="selectedSet.has(chat.id)"
            :disabled="disabled"
            class="h-12 w-full flex cursor-pointer items-center gap-3 px-2 text-left transition-colors disabled:opacity-45"
            :class="selectedSet.has(chat.id) ? 'bg-[var(--surface-subtle)]' : 'hover:bg-[var(--surface-subtle)]/60'"
            @click="toggleChat(chat.id)"
          >
            <span class="w-4 flex shrink-0 items-center justify-center text-[var(--fg-primary)]">
              <span v-if="selectedSet.has(chat.id)" class="i-lucide-check h-3.5 w-3.5" />
            </span>
            <span class="min-w-0 flex-1 truncate text-[14px] text-[var(--fg-primary)]">
              {{ chat.name }}
            </span>
            <span class="shrink-0 text-[12px] text-[var(--fg-quaternary)]">
              {{ chatTypeLabel(chat.type) }}
            </span>
          </button>
        </li>
      </ul>

      <p v-if="!loading && chats.length > 0 && selectedIds.length === 0" class="text-[12px] text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.selectAtLeastOne') }}
      </p>
    </div>
  </div>
</template>
