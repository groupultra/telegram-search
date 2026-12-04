<script setup lang="ts">
import type { ChatFilterCategory, ConsentChatItem, ConsentChatType } from '../../lib/server-auth'

import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { filterConsentChats } from '../../lib/server-auth'
import { Input } from '../ui/Input'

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
    <div class="space-y-1">
      <p class="text-sm font-medium">
        {{ t('serverAuth.consent.chatScope.title') }}
      </p>
      <p class="text-xs text-muted-foreground">
        {{ t('serverAuth.consent.chatScope.description') }}
      </p>
    </div>

    <div class="grid grid-cols-2 gap-2" role="radiogroup" :aria-label="t('serverAuth.consent.chatScope.title')">
      <button
        type="button"
        role="radio"
        :aria-checked="mode === 'selected'"
        :disabled="disabled"
        class="flex flex-col items-start gap-1 border rounded-xl px-3.5 py-2.5 text-left transition-colors disabled:opacity-50"
        :class="mode === 'selected'
          ? 'border-primary bg-primary/10 text-foreground'
          : 'border-border/60 bg-muted/30 text-muted-foreground hover:bg-muted/60'"
        @click="emit('update:mode', 'selected')"
      >
        <span class="flex items-center gap-1.5 text-sm font-medium">
          <span class="i-lucide-check-square h-4 w-4 text-primary" />
          {{ t('serverAuth.consent.chatScope.selectedChats') }}
        </span>
        <span class="text-xs text-muted-foreground">
          {{ t('serverAuth.consent.chatScope.selectedChatsHint') }}
        </span>
      </button>

      <button
        type="button"
        role="radio"
        :aria-checked="mode === 'all'"
        :disabled="disabled"
        class="flex flex-col items-start gap-1 border rounded-xl px-3.5 py-2.5 text-left transition-colors disabled:opacity-50"
        :class="mode === 'all'
          ? 'border-primary bg-primary/10 text-foreground'
          : 'border-border/60 bg-muted/30 text-muted-foreground hover:bg-muted/60'"
        @click="emit('update:mode', 'all')"
      >
        <span class="flex items-center gap-1.5 text-sm font-medium">
          <span class="i-lucide-globe h-4 w-4 text-primary" />
          {{ t('serverAuth.consent.chatScope.allChats') }}
        </span>
        <span class="text-xs text-muted-foreground">
          {{ t('serverAuth.consent.chatScope.allChatsHint') }}
        </span>
      </button>
    </div>

    <div v-if="mode === 'all'" class="flex items-start gap-2 border border-amber-500/30 rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300">
      <span class="i-lucide-shield-alert mt-0.5 h-4 w-4 shrink-0" />
      <span>{{ t('serverAuth.consent.chatScope.allChatsWarning') }}</span>
    </div>

    <div v-else class="border border-border/60 rounded-xl bg-muted/20 p-3 space-y-2.5">
      <div class="relative">
        <span class="i-lucide-search pointer-events-none absolute left-3 top-1/2 h-4 w-4 text-muted-foreground -translate-y-1/2" />
        <Input
          v-model="searchQuery"
          type="search"
          :disabled="disabled || loading"
          :placeholder="t('serverAuth.consent.chatScope.searchPlaceholder')"
          class="h-9 rounded-lg pl-9 text-sm"
        />
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1">
          <button
            v-for="cat in categories"
            :key="cat.id"
            type="button"
            :disabled="disabled || loading"
            class="rounded-lg px-2.5 py-1 text-xs font-medium transition-colors"
            :class="activeCategory === cat.id
              ? 'bg-primary text-primary-foreground'
              : 'bg-muted/60 text-muted-foreground hover:bg-muted'"
            @click="activeCategory = cat.id"
          >
            {{ t(cat.labelKey) }}
          </button>
        </div>

        <div class="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{{ t('serverAuth.consent.chatScope.selectedCount', { count: selectedIds.length }) }}</span>
          <button
            v-if="selectedIds.length > 0"
            type="button"
            class="text-primary hover:underline"
            :disabled="disabled"
            @click="clearSelection"
          >
            {{ t('serverAuth.consent.chatScope.clear') }}
          </button>
        </div>
      </div>

      <div v-if="loading" class="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
        <span class="i-lucide-loader-2 h-4 w-4 animate-spin" />
        <span>{{ t('serverAuth.consent.chatScope.loading') }}</span>
      </div>

      <div v-else-if="chats.length === 0" class="rounded-lg bg-muted/40 px-3 py-6 text-center text-xs text-muted-foreground space-y-1">
        <p>{{ accountConnected ? t('serverAuth.consent.chatScope.noChats') : t('serverAuth.consent.chatScope.notConnected') }}</p>
      </div>

      <div v-else-if="filteredChats.length === 0" class="rounded-lg bg-muted/40 px-3 py-6 text-center text-xs text-muted-foreground">
        {{ t('serverAuth.consent.chatScope.noMatches') }}
      </div>

      <ul v-else class="max-h-56 overflow-y-auto pr-0.5 space-y-1">
        <li v-for="chat in filteredChats" :key="chat.id">
          <button
            type="button"
            role="checkbox"
            :aria-checked="selectedSet.has(chat.id)"
            :disabled="disabled"
            class="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-muted/70 disabled:opacity-50"
            :class="selectedSet.has(chat.id) ? 'bg-primary/10' : ''"
            @click="toggleChat(chat.id)"
          >
            <span
              class="h-4 w-4 flex shrink-0 items-center justify-center border rounded-sm transition-colors"
              :class="selectedSet.has(chat.id)
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-muted-foreground/50 bg-background'"
            >
              <span v-if="selectedSet.has(chat.id)" class="i-lucide-check h-3 w-3" />
            </span>
            <span :class="chatTypeIcon(chat.type)" class="h-4 w-4 shrink-0 text-muted-foreground" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium">
                {{ chat.name }}
              </p>
              <p class="truncate text-xs text-muted-foreground">
                <span>{{ chatTypeLabel(chat.type) }}</span>
                <span v-if="chat.username"> · @{{ chat.username }}</span>
              </p>
            </div>
          </button>
        </li>
      </ul>

      <p v-if="!loading && chats.length > 0 && selectedIds.length === 0" class="text-xs text-muted-foreground">
        {{ t('serverAuth.consent.chatScope.selectAtLeastOne') }}
      </p>
    </div>
  </div>
</template>
