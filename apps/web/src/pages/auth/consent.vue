<script setup lang="ts">
import type { ConsentChatItem, PublicClient } from '../../lib/server-auth'

import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AuthCard from '../../components/auth/AuthCard.vue'
import ChatGrantPicker from '../../components/auth/ChatGrantPicker.vue'
import ScopeList from '../../components/auth/ScopeList.vue'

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
  if (submitting.value !== undefined)
    return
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
    :title="t('serverAuth.consent.title', { client: client?.name ?? clientId })"
    :description="clientHost ? t('serverAuth.consent.from', { host: clientHost }) : t('serverAuth.consent.description')"
    :wide="needsChatScope"
  >
    <div class="space-y-7">
      <p
        v-if="error"
        role="alert"
        class="border-l-2 border-[var(--status-danger)] pl-3 text-[13px] text-[var(--status-danger-fg)]"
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

        <p class="text-[12px] text-[var(--fg-tertiary)] leading-[18px]">
          {{ t('serverAuth.consent.notice') }}
        </p>

        <div class="flex items-center gap-5">
          <button
            type="button"
            :disabled="!canAllow"
            class="h-10 inline-flex cursor-pointer items-center justify-center rounded-[8px] bg-[var(--accent-solid)] px-5 text-[14px] text-[var(--accent-fg)] font-medium transition-opacity disabled:pointer-events-none disabled:opacity-40 hover:opacity-90"
            @click="decide(true)"
          >
            {{ submitting === 'accept' ? t('login.processing') : t('serverAuth.consent.allow') }}
          </button>

          <button
            type="button"
            :disabled="submitting !== undefined"
            class="cursor-pointer text-[13px] text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)] disabled:opacity-40"
            @click="decide(false)"
          >
            {{ t('serverAuth.consent.deny') }}
          </button>
        </div>
      </template>
    </div>
  </AuthCard>
</template>
