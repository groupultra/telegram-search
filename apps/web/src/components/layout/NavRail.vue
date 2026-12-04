<script setup lang="ts">
import { useSessionStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AppearanceControls from '../appearance/AppearanceControls.vue'
import EntityAvatar from '../avatar/EntityAvatar.vue'
import UserDropdown from './UserDropdown.vue'

import { BrandMark } from '../ui/BrandMark'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/Tooltip'

const props = defineProps<{
  lastChatPath?: string
}>()

const emit = defineEmits<{
  openSearch: []
}>()

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { activeSession } = storeToRefs(useSessionStore())

const navItems = computed(() => [
  {
    id: 'chats',
    icon: 'i-lucide-messages-square',
    label: t('nav.chats'),
    active: route.path === '/chats' || route.path.startsWith('/chat/'),
    to: props.lastChatPath || '/chats',
  },
  {
    id: 'sync',
    icon: 'i-lucide-refresh-cw',
    label: t('sync.sync'),
    active: route.path.startsWith('/sync'),
    to: '/sync',
  },
  {
    id: 'ai-chat',
    icon: 'i-lucide-sparkles',
    label: t('aiChat.aiChat'),
    active: route.path.startsWith('/ai-chat'),
    to: '/ai-chat',
  },
  {
    id: 'settings',
    icon: 'i-lucide-settings',
    label: t('settings.settings'),
    active: route.path.startsWith('/settings'),
    to: '/settings',
  },
])

function navigate(to: string) {
  if (route.fullPath === to) {
    return
  }
  void router.push(to)
}
</script>

<template>
  <aside
    aria-label="Primary navigation"
    class="h-full w-15 flex shrink-0 flex-col select-none items-center justify-between bg-[var(--surface-canvas)] py-3"
  >
    <!-- Top group: Brand + Search + Workspaces -->
    <div class="w-full flex flex-col items-center gap-1.5">
      <button
        type="button"
        class="mb-2 cursor-pointer rounded-[10px] transition-transform duration-150 active:scale-95"
        :title="t('home.home')"
        @click="navigate(props.lastChatPath || '/chats')"
      >
        <BrandMark size="md" />
      </button>

      <!-- Global Search Trigger -->
      <Tooltip>
        <TooltipTrigger as-child>
          <button
            type="button"
            class="mb-1 h-9.5 w-9.5 inline-flex cursor-pointer items-center justify-center border border-[var(--border-subtle)] rounded-[10px] bg-[var(--surface-panel)] text-[var(--fg-secondary)] shadow-[var(--shadow-xs)] transition-all duration-150 active:scale-95 hover:border-[var(--border-default)] hover:text-[var(--fg-primary)]"
            :aria-label="t('nav.search')"
            @click="emit('openSearch')"
          >
            <span class="i-lucide-search h-4 w-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">
          <span>{{ t('nav.search') }}</span>
          <kbd class="ml-1 border border-[var(--border-default)] rounded bg-[var(--surface-subtle)] px-1 py-0.5 text-[10px] text-[var(--fg-tertiary)] font-mono">⌘K</kbd>
        </TooltipContent>
      </Tooltip>

      <div class="my-1 h-px w-6 bg-[var(--border-subtle)]" />

      <!-- Workspace Destinations -->
      <nav class="w-full flex flex-col items-center gap-1">
        <Tooltip v-for="item in navItems" :key="item.id">
          <TooltipTrigger as-child>
            <button
              type="button"
              :aria-label="item.label"
              :aria-current="item.active ? 'page' : undefined"
              class="group relative h-9.5 w-9.5 inline-flex cursor-pointer items-center justify-center rounded-[10px] transition-all duration-150 active:scale-95"
              :class="item.active
                ? 'bg-[var(--surface-panel)] text-[var(--fg-primary)] shadow-[var(--shadow-xs)] ring-1 ring-[var(--border-subtle)]'
                : 'text-[var(--fg-tertiary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'"
              @click="navigate(item.to)"
            >
              <span
                v-if="item.active"
                aria-hidden="true"
                class="absolute top-1/2 h-4 w-[3px] rounded-r-full bg-[var(--accent-solid)] -left-2.5 -translate-y-1/2"
              />
              <span :class="item.icon" class="h-[18px] w-[18px]" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">
            {{ item.label }}
          </TooltipContent>
        </Tooltip>
      </nav>
    </div>

    <!-- Bottom group: Appearance + Account -->
    <div class="flex flex-col items-center gap-2">
      <Popover>
        <Tooltip>
          <TooltipTrigger as-child>
            <PopoverTrigger as-child>
              <button
                type="button"
                :aria-label="t('appearance.title')"
                class="h-9 w-9 inline-flex cursor-pointer items-center justify-center rounded-[10px] text-[var(--fg-tertiary)] transition-all duration-150 active:scale-95 hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
              >
                <span class="i-lucide-palette h-[18px] w-[18px]" />
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">
            {{ t('appearance.title') }}
          </TooltipContent>
        </Tooltip>
        <PopoverContent side="right" align="end" :side-offset="12" class="w-76 p-4">
          <AppearanceControls compact />
        </PopoverContent>
      </Popover>

      <UserDropdown>
        <button
          type="button"
          class="relative cursor-pointer rounded-full p-0.5 transition-transform duration-150 active:scale-95 hover:ring-2 hover:ring-[var(--border-default)]"
          :title="activeSession?.me?.name || t('settings.notLoggedIn')"
        >
          <EntityAvatar
            v-if="activeSession?.me?.id != null"
            :id="activeSession.me.id"
            entity="self"
            entity-type="user"
            :name="activeSession.me.name"
            size="sm"
          />
          <div
            v-else
            class="h-8 w-8 flex items-center justify-center border border-[var(--border-default)] rounded-full bg-[var(--surface-panel)] text-[var(--fg-tertiary)]"
          >
            <span class="i-lucide-user h-4 w-4" />
          </div>
        </button>
      </UserDropdown>
    </div>
  </aside>
</template>
