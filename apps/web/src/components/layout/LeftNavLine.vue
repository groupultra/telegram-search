<script setup lang="ts">
import { useSyncTaskStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AccountSwitcher from './AccountSwitcher.vue'

import { BrandMark } from '../ui/BrandMark'

const props = withDefaults(defineProps<{
  compactAccount?: boolean
}>(), {
  compactAccount: undefined,
})

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const { currentTask, currentTaskProgress } = storeToRefs(useSyncTaskStore())
const isTaskInProgress = computed(() =>
  !!currentTask.value && currentTaskProgress.value >= 0 && currentTaskProgress.value < 100,
)

const isCompactAccount = computed(() => {
  if (props.compactAccount !== undefined)
    return props.compactAccount
  return route.path === '/chats' || route.path.startsWith('/chat/') || route.path === '/settings'
})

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
  <!-- Left-column-only navigation line: logo at x=32, nav from x=96, multi-account switcher right-aligned inside left column -->
  <nav
    class="relative h-16 shrink-0 items-center hidden md:flex"
    :class="isCompactAccount ? 'pr-4' : 'pr-[64px]'"
    aria-label="Primary"
  >
    <button
      type="button"
      class="absolute left-[32px] top-1/2 inline-flex cursor-pointer items-center justify-center transition-opacity -translate-y-1/2 hover:opacity-80"
      title="Telegram Search"
      @click="navigate('/')"
    >
      <BrandMark size="sm" class="h-6 w-6 rounded-[6px] shadow-none" />
    </button>

    <div
      class="flex items-center pl-[96px]"
      :class="isCompactAccount ? 'gap-4' : 'gap-6'"
    >
      <button
        v-for="item in navItems"
        :key="item.key"
        type="button"
        class="inline-flex cursor-pointer items-center gap-1.5 text-[13px] transition-colors"
        :class="item.active
          ? 'text-[var(--fg-primary)] font-medium'
          : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
        @click="navigate(item.to)"
      >
        <span>{{ item.label }}</span>
        <span
          v-if="item.pulse"
          class="h-1.5 w-1.5 rounded-full bg-[var(--accent-solid)]"
        />
      </button>
    </div>

    <div class="ml-auto flex items-center">
      <AccountSwitcher :compact="isCompactAccount" />
    </div>
  </nav>
</template>
