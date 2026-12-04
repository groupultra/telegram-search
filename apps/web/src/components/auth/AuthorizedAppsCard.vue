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
  <section v-if="serverAuth.status === 'signed-in'" class="space-y-3">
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
        variant="outline"
        size="sm"
        icon="i-lucide-refresh-cw"
        :loading="loading"
        @click="refresh"
      >
        {{ t('serverAuth.grants.refresh') }}
      </Button>
    </div>

    <div class="border border-[var(--border-subtle)] rounded-[14px] bg-[var(--surface-panel)] p-5 shadow-[var(--shadow-xs)]">
      <div v-if="loading && grants.length === 0" class="flex items-center justify-center gap-2 py-6 text-xs text-[var(--fg-tertiary)]">
        <span class="i-lucide-loader-2 h-4 w-4 animate-spin" />
        <span>{{ t('serverAuth.grants.loading') }}</span>
      </div>

      <p v-else-if="loadError" class="text-xs text-[var(--status-danger-fg)]">
        {{ t('serverAuth.grants.loadFailed') }}
      </p>

      <p v-else-if="grants.length === 0" class="py-4 text-center text-xs text-[var(--fg-tertiary)]">
        {{ t('serverAuth.grants.empty') }}
      </p>

      <ul v-else class="divide-y divide-[var(--border-subtle)]">
        <li
          v-for="grant in grants"
          :key="grant.id"
          class="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-start sm:justify-between first:pt-0 last:pb-0"
        >
          <div class="min-w-0 flex-1 space-y-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-[13.5px] text-[var(--fg-primary)] font-semibold">{{ grant.clientName }}</span>
              <span class="text-xs text-[var(--fg-quaternary)] tabular-nums">{{ formatDate(grant.createdAt) }}</span>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <Tag v-if="grant.allChats" tone="warning" size="sm" icon="i-lucide-globe">
                {{ t('serverAuth.grants.allChatsBadge') }}
              </Tag>
              <template v-else>
                <Tag
                  v-for="chat in grant.chats.slice(0, 6)"
                  :key="chat.id"
                  tone="neutral"
                  size="sm"
                >
                  {{ chat.name ?? chat.id }}
                </Tag>
                <Tag v-if="grant.chats.length > 6" tone="neutral" size="sm">
                  +{{ grant.chats.length - 6 }}
                </Tag>
              </template>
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
    </div>
  </section>
</template>
