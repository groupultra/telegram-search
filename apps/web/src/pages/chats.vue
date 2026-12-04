<script setup lang="ts">
import type { CoreDialog } from '@tg-search/core/types'

import { formatMessageTimestamp, useChatStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { VList } from 'virtua/vue'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import EntityAvatar from '../components/avatar/EntityAvatar.vue'
import MinimalNav from '../components/layout/MinimalNav.vue'

import { Badge } from '../components/ui/Badge'
import { Empty } from '../components/ui/Empty'

const { t } = useI18n()
const router = useRouter()
const chatStore = useChatStore()
const { chats, folders } = storeToRefs(chatStore)

const searchQuery = ref('')
const selectedFolder = ref<string>('all')

const filterOptions = computed(() => {
  const options = [{ value: 'all', label: t('home.modeAll') }]
  for (const folder of folders.value) {
    options.push({
      value: `folder:${folder.id}`,
      label: folder.emoticon ? `${folder.emoticon} ${folder.title}` : folder.title,
    })
  }
  return options
})

const filteredChats = computed<CoreDialog[]>(() => {
  const q = searchQuery.value.trim().toLowerCase()
  const activeFolderId = selectedFolder.value.startsWith('folder:')
    ? Number(selectedFolder.value.slice('folder:'.length))
    : null

  return chats.value.filter((chat) => {
    if (activeFolderId != null && !chat.folderIds?.includes(activeFolderId)) {
      return false
    }

    if (!q)
      return true
    return chat.name.toLowerCase().includes(q)
      || (chat.lastMessage?.toLowerCase().includes(q) ?? false)
      || String(chat.id).includes(q)
  })
})

function formatChatTime(date?: Date | string | number) {
  if (!date)
    return ''
  const ms = date instanceof Date ? date.getTime() : new Date(date).getTime()
  if (!Number.isFinite(ms))
    return ''
  return formatMessageTimestamp(Math.floor(ms / 1000))
}

function openChat(chatId: number) {
  void router.push(`/chat/${chatId}`)
}

function askAboutChat(chatId: number) {
  void router.push({
    path: '/',
    query: { mode: 'ask', chatIds: String(chatId) },
  })
}
</script>

<template>
  <div class="h-full flex flex-col overflow-hidden bg-[var(--surface-panel)]">
    <MinimalNav />

    <!-- Centered Editorial Chat Index (zero wasted empty right panel) -->
    <div class="min-h-0 flex flex-1 flex-col overflow-hidden">
      <div class="mx-auto max-w-3xl min-h-0 w-full flex flex-1 flex-col px-5 md:px-8">
        <!-- Editorial Masthead -->
        <div class="flex items-baseline justify-between gap-4 pb-4 pt-3">
          <div class="flex items-baseline gap-2.5">
            <h1 class="text-[26px] text-[var(--fg-primary)] font-medium leading-tight tracking-[-0.025em]">
              {{ t('nav.chats') }}
            </h1>
            <span class="text-xs text-[var(--fg-quaternary)] tabular-nums">
              {{ chats.length }}
            </span>
          </div>
        </div>

        <!-- Minimal Search + Folder Strip -->
        <div class="shrink-0 border-b border-[var(--border-subtle)] pb-3 space-y-2.5">
          <div class="relative">
            <span class="i-lucide-search pointer-events-none absolute left-0 top-1/2 h-3.5 w-3.5 text-[var(--fg-tertiary)] -translate-y-1/2" />
            <input
              v-model="searchQuery"
              type="text"
              :placeholder="t('chatSelector.searchPlaceholder')"
              class="h-8 w-full bg-transparent pl-6 pr-6 text-[13.5px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)]"
            >
            <button
              v-if="searchQuery"
              type="button"
              class="absolute right-0 top-1/2 h-5 w-5 inline-flex cursor-pointer items-center justify-center rounded-full text-[var(--fg-tertiary)] -translate-y-1/2 hover:text-[var(--fg-primary)]"
              @click="searchQuery = ''"
            >
              <span class="i-lucide-x h-3 w-3" />
            </button>
          </div>

          <div v-if="filterOptions.length > 1" class="no-scrollbar flex items-center gap-4 overflow-x-auto">
            <button
              v-for="option in filterOptions"
              :key="option.value"
              type="button"
              class="shrink-0 cursor-pointer text-xs transition-colors"
              :class="selectedFolder === option.value
                ? 'text-[var(--fg-primary)] font-medium'
                : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
              @click="selectedFolder = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>

        <!-- Virtualized Hairline Chat List -->
        <div class="min-h-0 flex-1 overflow-hidden">
          <Empty
            v-if="filteredChats.length === 0"
            icon="i-lucide-message-square-dashed"
            :title="t('chatSelector.noChatsFound')"
            compact
            class="h-full"
          />

          <VList v-else :data="filteredChats" class="no-scrollbar h-full py-1">
            <template #default="{ item: chat }">
              <div
                :key="chat.id"
                class="group flex cursor-pointer items-center gap-3.5 border-b border-[var(--border-subtle)]/60 rounded-[8px] px-3 py-3 transition-colors -mx-3 hover:bg-[var(--surface-hover)]/70"
                role="button"
                tabindex="0"
                @click="openChat(chat.id)"
                @keydown.enter.prevent="openChat(chat.id)"
              >
                <EntityAvatar
                  :id="chat.id"
                  entity="other"
                  entity-type="chat"
                  :file-id="chat.avatarFileId"
                  :name="chat.name"
                  size="md"
                  class="shrink-0"
                />

                <div class="min-w-0 flex-1">
                  <div class="flex items-baseline justify-between gap-2">
                    <div class="min-w-0 flex items-center gap-1.5">
                      <span class="truncate text-[14px] text-[var(--fg-primary)] font-medium">
                        {{ chat.name }}
                      </span>
                      <span
                        v-if="chat.pinned"
                        class="i-lucide-pin h-3 w-3 shrink-0 text-[var(--fg-quaternary)]"
                      />
                    </div>
                    <span class="shrink-0 text-[11px] text-[var(--fg-quaternary)] tabular-nums">
                      {{ formatChatTime(chat.lastMessageDate) }}
                    </span>
                  </div>

                  <div class="mt-0.5 flex items-center justify-between gap-2">
                    <p class="truncate text-[12.5px] text-[var(--fg-tertiary)]">
                      <span v-if="chat.lastMessageFromName" class="text-[var(--fg-secondary)]">{{ chat.lastMessageFromName }}: </span>
                      <span>{{ chat.lastMessage || '' }}</span>
                    </p>

                    <div class="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        class="cursor-pointer rounded-[6px] px-1.5 py-0.5 text-[11px] text-[var(--fg-tertiary)] opacity-0 transition-all hover:bg-[var(--surface-muted)] hover:text-[var(--fg-primary)] group-hover:opacity-100"
                        :title="t('home.askAction')"
                        @click.stop="askAboutChat(chat.id)"
                      >
                        <span class="i-lucide-sparkles h-3 w-3" />
                      </button>

                      <Badge v-if="chat.unreadCount && chat.unreadCount > 0">
                        {{ chat.unreadCount > 99 ? '99+' : chat.unreadCount }}
                      </Badge>
                    </div>
                  </div>
                </div>
              </div>
            </template>
          </VList>
        </div>
      </div>
    </div>
  </div>
</template>
