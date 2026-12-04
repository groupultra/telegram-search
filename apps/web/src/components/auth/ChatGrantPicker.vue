<script setup lang="ts">
import type { ChatFilterCategory, ConsentChatItem, ConsentChatType } from '../../lib/server-auth'

import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { filterConsentChats } from '../../lib/server-auth'
import { Input } from '../ui/Input'
import { Segmented } from '../ui/Segmented'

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

const modeOptions = computed(() => [
  { value: 'selected' as const, label: t('serverAuth.consent.chatScope.selectedChats'), icon: 'i-lucide-check-square' },
  { value: 'all' as const, label: t('serverAuth.consent.chatScope.allChats'), icon: 'i-lucide-globe' },
])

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

function chatTypeIcon(type: ConsentChatType): string {
  switch (type) {
    case 'group':
    case 'supergroup':
      return 'i-lucide-users'
    case 'channel':
      return 'i-lucide-megaphone'
    case 'bot':
      return 'i-lucide-bot'
    default:
      return 'i-lucide-user'
  }
}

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
  <div class="space-y-3">
    <div class="space-y-0.5">
      <p class="text-[13px] text-[var(--fg-primary)] font-semibold">
        {{ t('serverAuth.consent.chatScope.title') }}
      </p>
      <p class="text-xs text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.description') }}
      </p>
    </div>

    <Segmented
      :model-value="mode"
      :options="modeOptions"
      :disabled="disabled"
      size="md"
      block
      @update:model-value="(v) => emit('update:mode', v)"
    />

    <div
      v-if="mode === 'all'"
      class="flex items-start gap-2 rounded-[9px] bg-[var(--status-warning-soft)] px-3.5 py-2.5 text-xs text-[var(--status-warning-fg)]"
    >
      <span class="i-lucide-shield-alert mt-0.5 h-4 w-4 shrink-0" />
      <span>{{ t('serverAuth.consent.chatScope.allChatsWarning') }}</span>
    </div>

    <div v-else class="space-y-2.5">
      <div class="relative">
        <span class="i-lucide-search pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 text-[var(--fg-tertiary)] -translate-y-1/2" />
        <Input
          v-model="searchQuery"
          type="search"
          size="sm"
          variant="filled"
          :disabled="disabled || loading"
          :placeholder="t('serverAuth.consent.chatScope.searchPlaceholder')"
          class="pl-8"
        />
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1">
          <button
            v-for="cat in categories"
            :key="cat.id"
            type="button"
            :disabled="disabled || loading"
            class="h-6.5 cursor-pointer rounded-[6px] px-2 text-xs font-medium transition-colors"
            :class="activeCategory === cat.id
              ? 'bg-[var(--surface-muted)] text-[var(--fg-primary)]'
              : 'text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'"
            @click="activeCategory = cat.id"
          >
            {{ t(cat.labelKey) }}
          </button>
        </div>

        <div class="flex items-center gap-2 text-xs text-[var(--fg-tertiary)] tabular-nums">
          <span>{{ t('serverAuth.consent.chatScope.selectedCount', { count: selectedIds.length }) }}</span>
          <button
            v-if="selectedIds.length > 0"
            type="button"
            class="cursor-pointer text-[var(--accent-soft-fg)] font-medium hover:underline"
            :disabled="disabled"
            @click="clearSelection"
          >
            {{ t('serverAuth.consent.chatScope.clear') }}
          </button>
        </div>
      </div>

      <div v-if="loading" class="flex items-center justify-center gap-2 py-8 text-xs text-[var(--fg-tertiary)]">
        <span class="i-lucide-loader-2 h-4 w-4 animate-spin" />
        <span>{{ t('serverAuth.consent.chatScope.loading') }}</span>
      </div>

      <div v-else-if="chats.length === 0" class="py-6 text-center text-xs text-[var(--fg-tertiary)]">
        {{ accountConnected ? t('serverAuth.consent.chatScope.noChats') : t('serverAuth.consent.chatScope.notConnected') }}
      </div>

      <div v-else-if="filteredChats.length === 0" class="py-6 text-center text-xs text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.noMatches') }}
      </div>

      <ul v-else class="max-h-56 overflow-y-auto border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]/60">
        <li v-for="chat in filteredChats" :key="chat.id">
          <button
            type="button"
            role="checkbox"
            :aria-checked="selectedSet.has(chat.id)"
            :disabled="disabled"
            class="w-full flex cursor-pointer items-center gap-2.5 px-2 py-2.5 text-left transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-45"
            :class="selectedSet.has(chat.id) ? 'bg-[var(--accent-soft)]/50' : ''"
            @click="toggleChat(chat.id)"
          >
            <span
              class="h-4 w-4 flex shrink-0 items-center justify-center border rounded-[5px] transition-colors"
              :class="selectedSet.has(chat.id)
                ? 'border-[var(--accent-solid)] bg-[var(--accent-solid)] text-[var(--accent-fg)]'
                : 'border-[var(--border-strong)] bg-transparent'"
            >
              <span v-if="selectedSet.has(chat.id)" class="i-lucide-check h-3 w-3 stroke-[2.5]" />
            </span>
            <span :class="chatTypeIcon(chat.type)" class="h-3.5 w-3.5 shrink-0 text-[var(--fg-tertiary)]" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[13px] text-[var(--fg-primary)] font-medium">
                {{ chat.name }}
              </p>
              <p class="truncate text-[11px] text-[var(--fg-tertiary)]">
                <span>{{ chatTypeLabel(chat.type) }}</span>
                <span v-if="chat.username"> · @{{ chat.username }}</span>
              </p>
            </div>
          </button>
        </li>
      </ul>

      <p v-if="!loading && chats.length > 0 && selectedIds.length === 0" class="text-[11.5px] text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.selectAtLeastOne') }}
      </p>
    </div>
  </div>
</template>
