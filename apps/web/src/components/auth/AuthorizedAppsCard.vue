<script setup lang="ts">
import type { ActiveChatGrant } from '../../lib/server-auth'

import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'

import { listChatGrants, revokeChatGrant } from '../../lib/server-auth'
import { useServerAuthStore } from '../../stores/server-auth'
import { Button } from '../ui/Button'
import { Tag } from '../ui/Tag'

const { t } = useI18n()
const serverAuth = useServerAuthStore()

const grants = ref<ActiveChatGrant[]>([])
const loading = ref(false)
const loadError = ref(false)
const revokingId = ref<string>()

async function refresh() {
  loading.value = true
  loadError.value = false
  try {
    grants.value = await listChatGrants()
  }
  catch {
    loadError.value = true
  }
  finally {
    loading.value = false
  }
}

async function revoke(grant: ActiveChatGrant) {
  revokingId.value = grant.id
  try {
    await revokeChatGrant(grant.id)
    grants.value = grants.value.filter(item => item.id !== grant.id)
    toast.success(t('serverAuth.grants.revoked'))
  }
  catch {
    toast.error(t('serverAuth.grants.revokeFailed'))
  }
  finally {
    revokingId.value = undefined
  }
}

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
  }
  catch {
    return iso
  }
}

onMounted(async () => {
  const status = await serverAuth.check()
  if (status === 'signed-in')
    await refresh()
})
</script>

<template>
  <section v-if="serverAuth.status === 'signed-in'" class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <div>
        <h2 class="text-[15px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
          {{ t('serverAuth.grants.title') }}
        </h2>
        <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
          {{ t('serverAuth.grants.description') }}
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        icon="i-lucide-refresh-cw"
        :loading="loading"
        @click="refresh"
      >
        {{ t('serverAuth.grants.refresh') }}
      </Button>
    </div>

    <div v-if="loading && grants.length === 0" class="flex items-center gap-2 py-4 text-xs text-[var(--fg-tertiary)]">
      <span class="i-lucide-loader-2 h-4 w-4 animate-spin" />
      <span>{{ t('serverAuth.grants.loading') }}</span>
    </div>

    <p v-else-if="loadError" class="text-xs text-[var(--status-danger-fg)]">
      {{ t('serverAuth.grants.loadFailed') }}
    </p>

    <p v-else-if="grants.length === 0" class="py-3 text-xs text-[var(--fg-tertiary)]">
      {{ t('serverAuth.grants.empty') }}
    </p>

    <ul v-else class="divide-y divide-[var(--border-subtle)]">
      <li
        v-for="grant in grants"
        :key="grant.id"
        class="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-start sm:justify-between first:pt-1 last:pb-0"
      >
        <div class="min-w-0 flex-1 space-y-1.5">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[13.5px] text-[var(--fg-primary)] font-medium">{{ grant.clientName }}</span>
            <span class="text-xs text-[var(--fg-quaternary)] tabular-nums">{{ formatDate(grant.createdAt) }}</span>
          </div>

          <div class="flex flex-wrap items-center gap-1.5 text-xs text-[var(--fg-tertiary)]">
            <Tag v-if="grant.allChats" tone="warning" size="sm" icon="i-lucide-globe">
              {{ t('serverAuth.grants.allChatsBadge') }}
            </Tag>
            <span v-else>
              {{ grant.chats.slice(0, 6).map(chat => chat.name ?? chat.id).join(', ') }}<template v-if="grant.chats.length > 6"> +{{ grant.chats.length - 6 }}</template>
            </span>
          </div>
        </div>

        <Button
          type="button"
          variant="danger"
          size="sm"
          :loading="revokingId === grant.id"
          @click="revoke(grant)"
        >
          {{ t('serverAuth.grants.revoke') }}
        </Button>
      </li>
    </ul>
  </section>
</template>
