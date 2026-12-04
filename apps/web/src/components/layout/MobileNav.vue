<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()

const navItems = computed(() => [
  {
    key: '/chats',
    icon: 'i-lucide-messages-square',
    label: t('nav.chats'),
    active: route.path === '/chats' || route.path.startsWith('/chat/'),
  },
  {
    key: '/sync',
    icon: 'i-lucide-refresh-cw',
    label: t('sync.sync'),
    active: route.path.startsWith('/sync'),
  },
  {
    key: '/ai-chat',
    icon: 'i-lucide-sparkles',
    label: t('aiChat.aiChat'),
    active: route.path.startsWith('/ai-chat'),
  },
  {
    key: '/settings',
    icon: 'i-lucide-settings',
    label: t('settings.settings'),
    active: route.path.startsWith('/settings'),
  },
])

const isChatPage = computed(() => route.path.startsWith('/chat/'))

function handleSelect(path: string) {
  if (route.path !== path) {
    void router.push(path)
  }
}
</script>

<template>
  <nav
    v-if="!isChatPage"
    aria-label="Mobile navigation"
    class="fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border-subtle)] bg-[var(--surface-panel)]/94 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
  >
    <div class="grid grid-cols-4 h-14">
      <button
        v-for="item in navItems"
        :key="item.key"
        type="button"
        :aria-current="item.active ? 'page' : undefined"
        class="relative flex flex-col cursor-pointer items-center justify-center gap-1 transition-colors duration-150"
        :class="item.active ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-tertiary)] active:text-[var(--fg-secondary)]'"
        @click="handleSelect(item.key)"
      >
        <span
          v-if="item.active"
          aria-hidden="true"
          class="absolute top-0 h-[2px] w-8 rounded-b-full bg-[var(--accent-solid)]"
        />
        <span :class="item.icon" class="h-[19px] w-[19px]" />
        <span class="max-w-full truncate px-1 text-[10.5px] font-medium leading-none">
          {{ item.label }}
        </span>
      </button>
    </div>
  </nav>
</template>
