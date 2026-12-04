<script setup lang="ts">
import { useSyncTaskStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { currentTask, currentTaskProgress } = storeToRefs(useSyncTaskStore())
const isTaskInProgress = computed(() =>
  !!currentTask.value && currentTaskProgress.value >= 0 && currentTaskProgress.value < 100,
)

const navItems = computed(() => [
  {
    key: '/',
    label: t('nav.search'),
    icon: 'i-lucide-search',
    active: route.path === '/' || route.path === '/ai-chat',
    to: '/',
    pulse: false,
  },
  {
    key: '/chats',
    label: t('nav.chats'),
    icon: 'i-lucide-message-square',
    active: route.path === '/chats' || route.path.startsWith('/chat/'),
    to: '/chats',
    pulse: false,
  },
  {
    key: '/sync',
    label: t('sync.sync'),
    icon: 'i-lucide-refresh-cw',
    active: route.path === '/sync',
    to: '/sync',
    pulse: isTaskInProgress.value,
  },
  {
    key: '/settings',
    label: t('settings.settings'),
    icon: 'i-lucide-sliders-horizontal',
    active: route.path === '/settings',
    to: '/settings',
    pulse: false,
  },
])

function navigate(path: string) {
  if (route.path !== path) {
    void router.push(path)
  }
}
</script>

<template>
  <nav
    class="z-30 flex shrink-0 items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--surface-panel)]/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    aria-label="Mobile Navigation"
  >
    <button
      v-for="item in navItems"
      :key="item.key"
      type="button"
      class="relative flex flex-1 flex-col cursor-pointer items-center justify-center gap-1 py-2.5 transition-colors"
      :class="item.active ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-tertiary)]'"
      @click="navigate(item.to)"
    >
      <span class="relative inline-flex">
        <span :class="item.icon" class="h-4.5 w-4.5" />
        <span
          v-if="item.pulse"
          class="absolute h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--status-success)] -right-1 -top-0.5"
        />
      </span>
      <span class="text-[10px] font-medium leading-none">
        {{ item.label }}
      </span>
    </button>
  </nav>
</template>
