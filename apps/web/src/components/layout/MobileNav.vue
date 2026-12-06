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
  <!-- Mobile: a floating glass capsule above the safe area instead of a docked tab bar -->
  <nav
    class="relative z-30 shrink-0 px-4 pb-[calc(env(safe-area-inset-bottom)+10px)] pt-1.5 md:hidden"
    aria-label="Mobile Navigation"
  >
    <div class="glass-island h-[52px] flex items-center justify-around px-1.5">
      <button
        v-for="item in navItems"
        :key="item.key"
        type="button"
        class="spring-press relative h-10 flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full text-[13px] font-medium"
        :class="item.active
          ? 'bg-[var(--surface-active)] text-[var(--fg-primary)]'
          : 'text-[var(--fg-tertiary)]'"
        @click="navigate(item.to)"
      >
        <span>{{ item.label }}</span>
        <span
          v-if="item.pulse"
          class="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent-solid)]"
        />
      </button>
    </div>
  </nav>
</template>
