<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{ scopes: string[] }>()

const { t } = useI18n()

const scopeKeys: Record<string, { key: string, icon: string }> = {
  'chats:read': { key: 'serverAuth.scopes.chatsRead', icon: 'i-lucide-messages-square' },
  'messages:read': { key: 'serverAuth.scopes.messagesRead', icon: 'i-lucide-message-square-text' },
  'media:read': { key: 'serverAuth.scopes.mediaRead', icon: 'i-lucide-image' },
  'database:admin': { key: 'serverAuth.scopes.databaseAdmin', icon: 'i-lucide-database' },
  'offline_access': { key: 'serverAuth.scopes.offlineAccess', icon: 'i-lucide-refresh-cw' },
}

const items = computed(() => props.scopes
  .filter(scope => scope in scopeKeys)
  .map(scope => ({ scope, ...scopeKeys[scope] })))
</script>

<template>
  <ul class="space-y-2">
    <li
      v-for="item in items"
      :key="item.scope"
      class="flex items-start gap-3 border border-[var(--border-subtle)] rounded-[10px] bg-[var(--surface-subtle)]/50 px-3.5 py-2.5"
    >
      <span :class="item.icon" class="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-soft-fg)]" />
      <div class="min-w-0">
        <p class="text-[13px] text-[var(--fg-primary)] font-medium">
          {{ t(`${item.key}.title`) }}
        </p>
        <p class="mt-0.5 text-xs text-[var(--fg-tertiary)] leading-relaxed">
          {{ t(`${item.key}.description`) }}
        </p>
      </div>
    </li>
  </ul>
</template>
