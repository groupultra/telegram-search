<script setup lang="ts">
import type { ChatFilterCategory, ConsentChatItem, ConsentChatType } from '../../lib/server-auth'

import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { filterConsentChats } from '../../lib/server-auth'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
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
  { value: 'selected' as const, label: t('serverAuth.consent.chatScope.selectedChats') },
  { value: 'all' as const, label: t('serverAuth.consent.chatScope.allChats') },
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
  <div class="space-y-3.5">
    <div class="space-y-0.5">
      <p class="text-[14px] text-[var(--fg-primary)] font-medium">
        {{ t('serverAuth.consent.chatScope.title') }}
      </p>
      <p class="text-[12px] text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.description') }}
      </p>
    </div>

    <Segmented
      :model-value="mode"
      :options="modeOptions"
      :disabled="disabled"
      size="sm"
      block
      @update:model-value="v => emit('update:mode', v)"
    />

    <p
      v-if="mode === 'all'"
      class="border-l-2 border-[var(--status-warning)] pl-3 text-[12px] text-[var(--status-warning-fg)] leading-[18px]"
    >
      {{ t('serverAuth.consent.chatScope.allChatsWarning') }}
    </p>

    <div v-else class="space-y-2.5">
      <div class="relative flex items-center">
        <span class="i-lucide-search pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--fg-tertiary)]" />
        <Input
          v-model="searchQuery"
          type="search"
          size="sm"
          variant="filled"
          :disabled="disabled || loading"
          :placeholder="t('serverAuth.consent.chatScope.searchPlaceholder')"
          class="pl-8.5"
        />
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1">
          <Button
            v-for="cat in categories"
            :key="cat.id"
            type="button"
            :variant="activeCategory === cat.id ? 'secondary' : 'ghost'"
            size="sm"
            :disabled="disabled || loading"
            class="h-7 px-2.5 text-[12px]"
            @click="activeCategory = cat.id"
          >
            {{ t(cat.labelKey) }}
          </Button>
        </div>

        <div class="flex items-center gap-2 text-[12px] text-[var(--fg-tertiary)] tabular-nums">
          <span>{{ t('serverAuth.consent.chatScope.selectedCount', { count: selectedIds.length }) }}</span>
          <Button
            v-if="selectedIds.length > 0"
            type="button"
            variant="ghost"
            size="sm"
            class="h-6 px-2 text-[12px]"
            :disabled="disabled"
            @click="clearSelection"
          >
            {{ t('serverAuth.consent.chatScope.clear') }}
          </Button>
        </div>
      </div>

      <p v-if="loading" class="py-5 text-[13px] text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.loading') }}
      </p>

      <p v-else-if="chats.length === 0" class="py-5 text-[13px] text-[var(--fg-tertiary)]">
        {{ accountConnected ? t('serverAuth.consent.chatScope.noChats') : t('serverAuth.consent.chatScope.notConnected') }}
      </p>

      <p v-else-if="filteredChats.length === 0" class="py-5 text-[13px] text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.noMatches') }}
      </p>

      <ul v-else class="max-h-40 overflow-y-auto border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
        <li v-for="chat in filteredChats" :key="chat.id">
          <label
            class="h-11 w-full flex cursor-pointer items-center gap-3 px-2 text-left transition-colors"
            :class="[
              selectedSet.has(chat.id) ? 'bg-[var(--surface-subtle)]' : 'hover:bg-[var(--surface-subtle)]/60',
              disabled ? 'pointer-events-none opacity-45' : '',
            ]"
          >
            <Checkbox
              :model-value="selectedSet.has(chat.id)"
              :disabled="disabled"
              class="shrink-0"
              @update:model-value="() => toggleChat(chat.id)"
            />
            <span class="min-w-0 flex-1 truncate text-[13.5px] text-[var(--fg-primary)]">
              {{ chat.name }}
            </span>
            <Badge variant="outline">
              {{ chatTypeLabel(chat.type) }}
            </Badge>
          </label>
        </li>
      </ul>

      <p v-if="!loading && chats.length > 0 && selectedIds.length === 0" class="text-[12px] text-[var(--fg-tertiary)]">
        {{ t('serverAuth.consent.chatScope.selectAtLeastOne') }}
      </p>
    </div>
  </div>
</template>
