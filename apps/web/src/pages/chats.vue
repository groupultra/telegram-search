<script setup lang="ts">
import type { Ref } from 'vue'

import { useSessionStore } from '@tg-search/client'
import { breakpointsTailwind, useBreakpoints } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { computed, inject, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import EntityAvatar from '../components/avatar/EntityAvatar.vue'
import ChatListSection from '../components/layout/ChatListSection.vue'
import OptionsDropdown from '../components/layout/OptionsDropdown.vue'
import UserDropdown from '../components/layout/UserDropdown.vue'

import { ActionIcon } from '../components/ui/ActionIcon'
import { Button } from '../components/ui/Button'
import { Empty } from '../components/ui/Empty'

const { t } = useI18n()
const router = useRouter()
const breakpoints = useBreakpoints(breakpointsTailwind)
const isMobile = breakpoints.smaller('md')

const searchParams = ref('')
const { activeSession } = storeToRefs(useSessionStore())
const username = computed(() => activeSession.value?.me?.name)

const isChatSidebarCollapsed = inject<Ref<boolean>>('isChatSidebarCollapsed', ref(false))
const toggleChatSidebar = inject<() => void>('toggleChatSidebar', () => {})

function openGlobalSearch() {
  window.dispatchEvent(new Event('tg-search:open-global-search'))
}
</script>

<template>
  <!-- Mobile: Full-screen Chats List -->
  <div v-if="isMobile" class="h-full flex flex-col bg-[var(--surface-panel)]">
    <header class="h-13 flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5">
      <div class="min-w-0 flex items-center gap-2.5">
        <UserDropdown>
          <button type="button" class="shrink-0 rounded-full">
            <EntityAvatar
              v-if="activeSession?.me?.id != null"
              :id="activeSession.me.id"
              entity="self"
              entity-type="user"
              :name="username"
              size="sm"
            />
            <div
              v-else
              class="h-8 w-8 flex items-center justify-center border border-[var(--border-default)] rounded-full bg-[var(--surface-subtle)] text-[var(--fg-tertiary)]"
            >
              <span class="i-lucide-user h-4 w-4" />
            </div>
          </button>
        </UserDropdown>
        <h1 class="truncate text-[15px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
          {{ t('nav.chats') }}
        </h1>
      </div>

      <div class="flex items-center gap-0.5">
        <ActionIcon
          icon="i-lucide-search"
          size="sm"
          :title="t('nav.search')"
          @click="openGlobalSearch"
        />
        <OptionsDropdown />
      </div>
    </header>

    <ChatListSection v-model:search-query="searchParams" class="flex-1 overflow-hidden" />
  </div>

  <!-- Desktop: Calm Empty/Welcome State next to the Chat Split Pane -->
  <div v-else class="relative h-full flex flex-col bg-[var(--surface-panel)]">
    <div v-if="isChatSidebarCollapsed" class="h-13 flex items-center border-b border-[var(--border-subtle)] px-4">
      <ActionIcon
        icon="i-lucide-panel-left-open"
        size="sm"
        :title="t('nav.expandSidebar')"
        @click="toggleChatSidebar"
      />
    </div>

    <div class="flex flex-1 items-center justify-center p-6">
      <Empty
        icon="i-lucide-messages-square"
        :title="t('nav.emptyChatTitle')"
        :description="t('nav.emptyChatDescription')"
      >
        <Button size="md" variant="primary" icon="i-lucide-search" @click="openGlobalSearch">
          {{ t('nav.openSearch') }}
          <kbd class="ml-1 rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-mono opacity-80">⌘K</kbd>
        </Button>
        <Button size="md" variant="outline" icon="i-lucide-refresh-cw" @click="router.push('/sync')">
          {{ t('nav.goToSync') }}
        </Button>
      </Empty>
    </div>
  </div>
</template>
