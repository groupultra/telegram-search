<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{ scopes: string[] }>()

const { t } = useI18n()

const scopeKeys: Record<string, string> = {
  'chats:read': 'serverAuth.scopes.chatsRead',
  'messages:read': 'serverAuth.scopes.messagesRead',
  'media:read': 'serverAuth.scopes.mediaRead',
  'database:admin': 'serverAuth.scopes.databaseAdmin',
  'offline_access': 'serverAuth.scopes.offlineAccess',
}

const items = computed(() => props.scopes
  .filter(scope => scope in scopeKeys)
  .map(scope => ({ scope, key: scopeKeys[scope] })))
</script>

<template>
  <ul v-if="items.length > 0" class="border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
    <li
      v-for="item in items"
      :key="item.scope"
      class="py-2.5"
    >
      <p class="text-[14px] text-[var(--fg-primary)] font-medium leading-[20px]">
        {{ t(`${item.key}.title`) }}
      </p>
      <p class="mt-0.5 text-[12px] text-[var(--fg-tertiary)] leading-[18px]">
        {{ t(`${item.key}.description`) }}
      </p>
    </li>
  </ul>
</template>
