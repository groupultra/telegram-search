<script setup lang="ts">
import type { ActiveChatGrant } from '../../lib/server-auth'

import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'

import { listChatGrants, revokeChatGrant } from '../../lib/server-auth'
import { useServerAuthStore } from '../../stores/server-auth'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Separator } from '../ui/Separator'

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
    <div class="flex items-center justify-between gap-4">
      <div>
        <p class="text-[15px] text-[var(--fg-primary)] font-medium">
          {{ t('serverAuth.grants.title') }}
        </p>
        <p class="mt-0.5 text-[12.5px] text-[var(--fg-tertiary)]">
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

    <Separator />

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
        <div class="min-w-0 flex-1 space-y-1.5">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-[14.5px] text-[var(--fg-primary)] font-medium">{{ grant.clientName }}</span>
            <span class="text-[12px] text-[var(--fg-quaternary)] tabular-nums">{{ formatDate(grant.createdAt) }}</span>
          </div>

          <div class="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--fg-tertiary)]">
            <Badge v-if="grant.allChats" tone="warning">
              {{ t('serverAuth.grants.allChatsBadge') }}
            </Badge>
            <span v-else class="truncate">
              {{ grant.chats.slice(0, 6).map(chat => chat.name ?? chat.id).join(', ') }}
              <template v-if="grant.chats.length > 6">
                +{{ grant.chats.length - 6 }}
              </template>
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
