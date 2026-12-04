<script setup lang="ts">
import type { ConsentChatItem, PublicClient } from '../../lib/server-auth'

import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AuthCard from '../../components/auth/AuthCard.vue'
import ChatGrantPicker from '../../components/auth/ChatGrantPicker.vue'
import ScopeList from '../../components/auth/ScopeList.vue'

import { Button } from '../../components/ui/Button'
import {
  currentOAuthQuery,
  getConsentChats,
  getPublicClient,
  hasChatScopedScopes,
  saveChatGrant,
  ServerAuthError,
  SIGN_IN_PATH,
  submitConsent,
} from '../../lib/server-auth'

defineOptions({ layout: false })

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const clientId = computed(() => typeof route.query.client_id === 'string' ? route.query.client_id : '')
const scopes = computed(() => typeof route.query.scope === 'string' ? route.query.scope.split(' ').filter(Boolean) : [])
const needsChatScope = computed(() => hasChatScopedScopes(scopes.value))
const client = ref<PublicClient>()
const clientHost = computed(() => {
  try {
    return client.value?.uri ? new URL(client.value.uri).host : undefined
  }
  catch {
    return undefined
  }
})

const chatsLoading = ref(false)
const accountConnected = ref(true)
const chats = ref<ConsentChatItem[]>([])
const chatMode = ref<'selected' | 'all'>('selected')
const selectedChatIds = ref<string[]>([])

const submitting = ref<'accept' | 'deny'>()
const error = ref('')

const canAllow = computed(() => {
  if (submitting.value !== undefined)
    return false
  if (!needsChatScope.value)
    return true
  if (chatsLoading.value)
    return false
  return chatMode.value === 'all' || selectedChatIds.value.length > 0
})

onMounted(async () => {
  if (!clientId.value) {
    error.value = t('serverAuth.consent.invalidRequest')
    return
  }
  try {
    const clientPromise = getPublicClient(clientId.value)
    if (needsChatScope.value) {
      chatsLoading.value = true
      const [loadedClient, loadedChats] = await Promise.all([clientPromise, getConsentChats()])
      client.value = loadedClient
      accountConnected.value = loadedChats.accountConnected
      chats.value = loadedChats.chats
      chatMode.value = loadedChats.chats.length > 0 ? 'selected' : 'all'
    }
    else {
      client.value = await clientPromise
    }
  }
  catch (cause) {
    if (cause instanceof ServerAuthError && cause.status === 401)
      await router.replace({ path: SIGN_IN_PATH, query: { redirect: route.fullPath } })
    else
      error.value = t('serverAuth.consent.invalidRequest')
  }
  finally {
    chatsLoading.value = false
  }
})

async function decide(accept: boolean) {
  submitting.value = accept ? 'accept' : 'deny'
  error.value = ''
  try {
    const oauthQuery = currentOAuthQuery()
    if (accept && needsChatScope.value) {
      await saveChatGrant({
        oauthQuery,
        allChats: chatMode.value === 'all',
        chatIds: chatMode.value === 'all' ? undefined : selectedChatIds.value,
      })
    }
    window.location.assign(await submitConsent({ accept, oauthQuery }))
  }
  catch (cause) {
    if (cause instanceof ServerAuthError && cause.status === 401) {
      await router.replace({ path: SIGN_IN_PATH, query: { redirect: route.fullPath } })
      return
    }
    error.value = t('serverAuth.consent.failed')
    submitting.value = undefined
  }
}
</script>

<template>
  <AuthCard
    icon="i-lucide-shield-check"
    :title="t('serverAuth.consent.title', { client: client?.name ?? clientId })"
    :description="clientHost ? t('serverAuth.consent.from', { host: clientHost }) : t('serverAuth.consent.description')"
    :wide="needsChatScope"
  >
    <div class="space-y-5">
      <p
        v-if="error"
        role="alert"
        class="border border-[var(--status-danger)]/25 rounded-[10px] bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs text-[var(--status-danger-fg)]"
      >
        {{ error }}
      </p>

      <template v-if="client">
        <ScopeList :scopes="scopes" />
        <ChatGrantPicker
          v-if="needsChatScope"
          v-model:mode="chatMode"
          v-model:selected-ids="selectedChatIds"
          :chats="chats"
          :loading="chatsLoading"
          :account-connected="accountConnected"
          :disabled="submitting !== undefined"
        />
        <p class="text-xs text-[var(--fg-tertiary)] leading-relaxed">
          {{ t('serverAuth.consent.notice') }}
        </p>
        <div class="flex flex-col gap-2">
          <Button
            type="button"
            variant="primary"
            size="lg"
            block
            :loading="submitting === 'accept'"
            :disabled="!canAllow"
            @click="decide(true)"
          >
            {{ t('serverAuth.consent.allow') }}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="md"
            block
            :disabled="submitting !== undefined"
            @click="decide(false)"
          >
            {{ t('serverAuth.consent.deny') }}
          </Button>
        </div>
      </template>
    </div>
  </AuthCard>
</template>
