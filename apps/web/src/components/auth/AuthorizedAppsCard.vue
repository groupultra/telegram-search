<script setup lang="ts">
import type { ActiveChatGrant } from '../../lib/server-auth'

import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'

import { listChatGrants, revokeChatGrant } from '../../lib/server-auth'
import { useServerAuthStore } from '../../stores/server-auth'

const { t } = useI18n()
const serverAuth = useServerAuthStore()

const grants = ref<ActiveChatGrant[]>([])
const loading = ref(false)
const loadError = ref(false)
const revokingId = ref<string>()

async function refresh() {
  if (loading.value)
    return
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
  if (revokingId.value === grant.id)
    return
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
    <div class="flex items-baseline justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
      <div>
        <p class="text-[15px] text-[var(--fg-primary)]">
          {{ t('serverAuth.grants.title') }}
        </p>
        <p class="mt-0.5 text-[12px] text-[var(--fg-tertiary)]">
          {{ t('serverAuth.grants.description') }}
        </p>
      </div>
      <button
        type="button"
        :disabled="loading"
        class="shrink-0 cursor-pointer text-[13px] text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)] disabled:opacity-40"
        @click="refresh"
      >
        {{ t('serverAuth.grants.refresh') }}
      </button>
    </div>

    <p v-if="loading && grants.length === 0" class="py-4 text-[13px] text-[var(--fg-tertiary)]">
      {{ t('serverAuth.grants.loading') }}
    </p>

    <p v-else-if="loadError" class="py-2 text-[13px] text-[var(--status-danger-fg)]">
      {{ t('serverAuth.grants.loadFailed') }}
    </p>

    <p v-else-if="grants.length === 0" class="py-4 text-[13px] text-[var(--fg-tertiary)]">
      {{ t('serverAuth.grants.empty') }}
    </p>

    <ul v-else class="divide-y divide-[var(--border-subtle)]">
      <li
        v-for="grant in grants"
        :key="grant.id"
        class="min-h-16 flex items-center justify-between gap-4 py-3.5"
      >
        <div class="min-w-0 flex-1 space-y-1">
          <div class="flex flex-wrap items-baseline gap-2.5">
            <span class="text-[15px] text-[var(--fg-primary)]">{{ grant.clientName }}</span>
            <span class="text-[12px] text-[var(--fg-quaternary)] tabular-nums">{{ formatDate(grant.createdAt) }}</span>
          </div>

          <p
            class="truncate text-[12px]"
            :class="grant.allChats ? 'text-[var(--status-warning-fg)]' : 'text-[var(--fg-tertiary)]'"
          >
            <template v-if="grant.allChats">
              {{ t('serverAuth.grants.allChatsBadge') }}
            </template>
            <template v-else>
              {{ grant.chats.slice(0, 6).map(chat => chat.name ?? chat.id).join(', ') }}<template v-if="grant.chats.length > 6">
                +{{ grant.chats.length - 6 }}
              </template>
            </template>
          </p>
        </div>

        <button
          type="button"
          :disabled="revokingId === grant.id"
          class="shrink-0 cursor-pointer text-[13px] text-[var(--status-danger-fg)] transition-opacity disabled:pointer-events-none disabled:opacity-40 hover:opacity-75"
          @click="revoke(grant)"
        >
          {{ t('serverAuth.grants.revoke') }}
        </button>
      </li>
    </ul>
  </section>
</template>
