<script setup lang="ts">
import type { ActiveChatGrant } from '../../lib/server-auth'

import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'

import { listChatGrants, revokeChatGrant } from '../../lib/server-auth'
import { useServerAuthStore } from '../../stores/server-auth'
import { Button } from '../ui/Button'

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
        <h2 class="text-lg font-semibold tracking-tight">
          {{ t('serverAuth.grants.title') }}
        </h2>
        <p class="text-sm text-muted-foreground">
          {{ t('serverAuth.grants.description') }}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        :disabled="loading"
        @click="refresh"
      >
        <span class="i-lucide-refresh-cw mr-1.5 h-3.5 w-3.5" :class="loading ? 'animate-spin' : ''" />
        {{ t('serverAuth.grants.refresh') }}
      </Button>
    </div>

    <div class="border rounded-xl bg-card p-6 text-card-foreground shadow-sm">
      <div v-if="loading && grants.length === 0" class="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
        <span class="i-lucide-loader-2 h-4 w-4 animate-spin" />
        <span>{{ t('serverAuth.grants.loading') }}</span>
      </div>

      <p v-else-if="loadError" class="text-sm text-destructive">
        {{ t('serverAuth.grants.loadFailed') }}
      </p>

      <p v-else-if="grants.length === 0" class="py-4 text-center text-sm text-muted-foreground">
        {{ t('serverAuth.grants.empty') }}
      </p>

      <ul v-else class="divide-y divide-border">
        <li v-for="grant in grants" :key="grant.id" class="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between first:pt-0 last:pb-0">
          <div class="min-w-0 flex-1 space-y-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-medium">{{ grant.clientName }}</span>
              <span class="text-xs text-muted-foreground">{{ formatDate(grant.createdAt) }}</span>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <span
                v-if="grant.allChats"
                class="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-xs text-amber-700 font-medium dark:text-amber-300"
              >
                <span class="i-lucide-globe h-3 w-3" />
                {{ t('serverAuth.grants.allChatsBadge') }}
              </span>
              <template v-else>
                <span
                  v-for="chat in grant.chats.slice(0, 6)"
                  :key="chat.id"
                  class="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs text-foreground"
                >
                  {{ chat.name ?? chat.id }}
                </span>
                <span
                  v-if="grant.chats.length > 6"
                  class="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                >
                  +{{ grant.chats.length - 6 }}
                </span>
              </template>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            class="shrink-0 text-destructive hover:text-destructive"
            :disabled="revokingId === grant.id"
            @click="revoke(grant)"
          >
            <span v-if="revokingId === grant.id" class="i-lucide-loader-2 mr-1.5 h-3.5 w-3.5 animate-spin" />
            {{ t('serverAuth.grants.revoke') }}
          </Button>
        </li>
      </ul>
    </div>
  </section>
</template>
