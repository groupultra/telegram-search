<script setup lang="ts">
import type { CoreChatFolder, CoreDialog } from '@tg-search/core/types'

import { VList } from 'virtua/vue'
import { computed, ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'

import EntityAvatar from './avatar/EntityAvatar.vue'

import { Empty } from './ui/Empty'
import { Input } from './ui/Input'
import { Tag } from './ui/Tag'

const props = defineProps<{
  chats: CoreDialog[]
  folders?: CoreChatFolder[]
}>()

const { t, locale } = useI18n()

const selectedChats = defineModel<number[]>('selectedChats', {
  required: true,
})

const visibleChatIds = defineModel<number[]>('visibleChatIds', {
  default: () => [],
})

const activeChatId = defineModel<number | null>('activeChatId', {
  default: null,
})

const filterOptions = computed(() => {
  void locale.value
  const options = [
    { label: t('chatGroups.all'), value: 'all' },
  ]

  if (props.folders) {
    for (const folder of props.folders) {
      options.push({
        label: folder.title,
        value: `folder:${folder.id}`,
      })
    }
  }

  return options
})

const selectedFilter = ref<string>('all')
const searchQuery = ref('')

const selectedChatsSet = computed(() => new Set(selectedChats.value))

const filteredChats = computed(() => {
  let filtered = props.chats

  if (selectedFilter.value !== 'all' && selectedFilter.value.startsWith('folder:')) {
    const folderId = Number(selectedFilter.value.split(':')[1])
    const folder = props.folders?.find(f => f.id === folderId)
    if (folder) {
      filtered = filtered.filter(chat => chat.folderIds?.includes(folderId))
    }
  }

  if (searchQuery.value) {
    const query = searchQuery.value.toLowerCase()
    filtered = filtered.filter(chat =>
      chat.name?.toLowerCase().includes(query)
      || chat.id.toString().includes(query),
    )
  }

  return filtered.map(chat => ({
    id: chat.id,
    title: chat.name || t('chatSelector.chat', { id: chat.id }),
    subtitle: t('chatSelector.id', { id: chat.id }),
    type: chat.type,
    avatarFileId: chat.avatarFileId,
    name: chat.name,
  })).sort((a, b) => {
    const aSelected = selectedChatsSet.value.has(a.id)
    const bSelected = selectedChatsSet.value.has(b.id)
    if (aSelected && !bSelected)
      return -1
    if (!aSelected && bSelected)
      return 1
    return 0
  })
})

watchEffect(() => {
  visibleChatIds.value = filteredChats.value.map(chat => chat.id)
})

function isSelected(id: number): boolean {
  return selectedChatsSet.value.has(id)
}

function toggleSelection(id: number): void {
  const newSelection = [...selectedChats.value]
  const index = newSelection.indexOf(id)

  if (index === -1)
    newSelection.push(id)
  else
    newSelection.splice(index, 1)

  selectedChats.value = newSelection
  activeChatId.value = id
}

function handleChatRowKeydown(event: KeyboardEvent, id: number) {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return
  }

  event.preventDefault()
  toggleSelection(id)
}

function chatTypeLabel(type?: string) {
  switch (type) {
    case 'channel': return t('chatSelector.channel')
    case 'group': return t('chatSelector.group')
    case 'supergroup': return t('chatSelector.supergroup')
    case 'user': return t('chatSelector.private')
    default: return ''
  }
}
</script>

<template>
  <div class="h-full min-h-0 flex flex-col gap-3">
    <!-- Top Filter & Search Bar -->
    <div class="flex shrink-0 flex-col gap-2.5">
      <div class="flex flex-wrap items-center gap-2">
        <div class="relative min-w-[200px] flex-1">
          <span class="i-lucide-search pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 text-[var(--fg-tertiary)] -translate-y-1/2" />
          <Input
            v-model="searchQuery"
            type="text"
            size="md"
            variant="filled"
            :placeholder="t('chatSelector.searchPlaceholder')"
            class="pl-8 pr-7"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="absolute right-2 top-1/2 h-4.5 w-4.5 inline-flex cursor-pointer items-center justify-center rounded-full text-[var(--fg-tertiary)] -translate-y-1/2 hover:bg-[var(--surface-muted)] hover:text-[var(--fg-primary)]"
            @click="searchQuery = ''"
          >
            <span class="i-lucide-x h-3 w-3" />
          </button>
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          <slot name="actions" />
        </div>
      </div>

      <!-- Folder Pills (when folders exist) -->
      <div
        v-if="filterOptions.length > 1"
        class="no-scrollbar flex items-center gap-1 overflow-x-auto"
      >
        <button
          v-for="option in filterOptions"
          :key="option.value"
          type="button"
          class="h-7 inline-flex shrink-0 cursor-pointer items-center rounded-[7px] px-2.5 text-xs font-medium transition-colors"
          :class="selectedFilter === option.value
            ? 'bg-[var(--surface-muted)] text-[var(--fg-primary)]'
            : 'text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'"
          @click="selectedFilter = option.value"
        >
          {{ option.label }}
        </button>
      </div>
    </div>

    <!-- Virtualized List Container -->
    <div class="min-h-0 flex-1 overflow-hidden border border-[var(--border-subtle)] rounded-[12px] bg-[var(--surface-panel)]">
      <Empty
        v-if="filteredChats.length === 0"
        icon="i-lucide-search-x"
        :title="t('chatSelector.noChatsFound')"
        compact
        class="h-full"
      />

      <VList
        v-else
        :data="filteredChats"
        class="no-scrollbar h-full p-1.5"
      >
        <template #default="{ item: chat }">
          <div
            :key="`${chat.id}-${isSelected(chat.id) ? 'checked' : 'unchecked'}`"
            class="group mb-0.5 flex cursor-pointer select-none items-center gap-3 rounded-[9px] px-3 py-2 transition-colors duration-150"
            :class="[
              isSelected(chat.id)
                ? 'bg-[var(--accent-soft)]/70'
                : activeChatId === chat.id
                  ? 'bg-[var(--surface-subtle)]'
                  : 'hover:bg-[var(--surface-hover)]',
            ]"
            role="button"
            tabindex="0"
            @click="toggleSelection(chat.id)"
            @keydown="handleChatRowKeydown($event, chat.id)"
          >
            <EntityAvatar
              :id="chat.id"
              entity="other"
              entity-type="chat"
              :file-id="chat.avatarFileId"
              :name="chat.name"
              size="sm"
              class="shrink-0"
            />

            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <p class="truncate text-[13.5px] text-[var(--fg-primary)] font-medium leading-tight">
                  {{ chat.title }}
                </p>
                <Tag v-if="chatTypeLabel(chat.type)" tone="neutral" size="sm" class="hidden sm:inline-flex">
                  {{ chatTypeLabel(chat.type) }}
                </Tag>
              </div>
              <p class="mt-0.5 truncate text-[11px] text-[var(--fg-tertiary)] leading-none font-mono">
                {{ chat.subtitle }}
              </p>
            </div>

            <span
              class="h-4.5 w-4.5 inline-flex shrink-0 items-center justify-center border rounded-[5px] transition-colors"
              :class="isSelected(chat.id)
                ? 'border-[var(--accent-solid)] bg-[var(--accent-solid)] text-[var(--accent-fg)]'
                : 'border-[var(--border-strong)] bg-[var(--surface-panel)] text-transparent group-hover:border-[var(--fg-tertiary)]'"
            >
              <span class="i-lucide-check h-3 w-3 stroke-[2.5]" />
            </span>
          </div>
        </template>
      </VList>
    </div>
  </div>
</template>
