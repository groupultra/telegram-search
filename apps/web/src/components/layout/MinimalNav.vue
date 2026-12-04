<script setup lang="ts">
import { useSyncTaskStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AppearanceControls from '../appearance/AppearanceControls.vue'
import UserDropdown from './UserDropdown.vue'

import { BrandMark } from '../ui/BrandMark'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover'

const props = withDefaults(defineProps<{
  bordered?: boolean
  compact?: boolean
}>(), {
  bordered: false,
  compact: false,
})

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
  <nav
    class="flex shrink-0 items-center justify-between gap-4 bg-transparent"
    :class="[
      props.compact ? 'px-4 py-2.5' : 'px-5 py-3.5 md:px-8',
      props.bordered ? 'border-b border-[var(--border-subtle)]' : '',
    ]"
    aria-label="Primary"
  >
    <!-- Left: Minimal brand mark + typographic navigation -->
    <div class="min-w-0 flex items-center gap-5">
      <button
        type="button"
        class="inline-flex shrink-0 cursor-pointer items-center gap-2 transition-opacity hover:opacity-80"
        title="Telegram Search"
        @click="navigate('/')"
      >
        <BrandMark size="sm" class="h-6 w-6 rounded-[7px]" />
      </button>

      <div class="items-center gap-5 hidden md:flex">
        <button
          v-for="item in navItems"
          :key="item.key"
          type="button"
          class="relative inline-flex cursor-pointer items-center gap-1.5 py-1 text-[13px] transition-colors"
          :class="item.active
            ? 'text-[var(--fg-primary)] font-medium'
            : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
          @click="navigate(item.to)"
        >
          <span>{{ item.label }}</span>
          <span
            v-if="item.pulse"
            class="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--status-success)]"
          />
        </button>
      </div>
    </div>

    <!-- Center: Completely open slot for any page -->
    <div v-if="$slots.center" class="min-w-0 flex flex-1 items-center justify-center">
      <slot name="center" />
    </div>

    <!-- Right: Open page slot + whisper-quiet utilities -->
    <div class="flex shrink-0 items-center gap-2">
      <slot name="right" />

      <Popover>
        <PopoverTrigger as-child>
          <button
            type="button"
            class="h-7 w-7 inline-flex cursor-pointer items-center justify-center rounded-full text-[var(--fg-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
            :title="t('appearance.title')"
          >
            <span class="i-lucide-sun-moon h-3.5 w-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent side="bottom" align="end" :side-offset="8" class="w-[272px] p-3.5">
          <AppearanceControls compact />
        </PopoverContent>
      </Popover>

      <UserDropdown />
    </div>
  </nav>
</template>
