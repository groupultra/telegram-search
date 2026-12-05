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
    active: route.path === '/' || route.path === '/ai-chat',
    to: '/',
    pulse: false,
  },
  {
    key: '/chats',
    label: t('nav.chats'),
    active: route.path === '/chats' || route.path.startsWith('/chat/'),
    to: '/chats',
    pulse: false,
  },
  {
    key: '/sync',
    label: t('sync.sync'),
    active: route.path === '/sync',
    to: '/sync',
    pulse: isTaskInProgress.value,
  },
  {
    key: '/settings',
    label: t('settings.settings'),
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
  <!-- Mobile 390px: 4 clean words, 49px + safe area, zero icon clutter -->
  <nav
    class="z-30 flex shrink-0 items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 pb-[env(safe-area-inset-bottom)] md:hidden"
    aria-label="Mobile Navigation"
  >
    <button
      v-for="item in navItems"
      :key="item.key"
      type="button"
      class="relative h-[49px] flex flex-1 cursor-pointer items-center justify-center gap-1 text-[13px] transition-colors"
      :class="item.active ? 'text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-tertiary)]'"
      @click="navigate(item.to)"
    >
      <span>{{ item.label }}</span>
      <span
        v-if="item.pulse"
        class="h-1.5 w-1.5 rounded-full bg-[var(--accent-solid)]"
      />
    </button>
  </nav>
</template>
