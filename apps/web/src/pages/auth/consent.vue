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
import { LOGIN_DESKTOP_PRIMARY_BUTTON_CLASS } from '../login/styles'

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
      // Default to specific-chat selection when chats exist to minimize data exposure;
      // fall back to all chats when the account has no synced or live chats yet.
      chatMode.value = loadedChats.chats.length > 0 ? 'selected' : 'all'
    }
    else {
      client.value = await clientPromise
    }
  }
  catch (cause) {
    // The session expired between sign-in and consent; sign in again and return here.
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
    <div class="space-y-6">
      <p v-if="error" role="alert" class="border border-destructive/30 rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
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
        <p class="text-xs text-muted-foreground">
          {{ t('serverAuth.consent.notice') }}
        </p>
        <div class="flex flex-col gap-3">
          <Button
            as="button"
            type="button"
            size="lg"
            :class="LOGIN_DESKTOP_PRIMARY_BUTTON_CLASS"
            :disabled="!canAllow"
            @click="decide(true)"
          >
            <span v-if="submitting === 'accept'" class="i-lucide-loader-2 mr-2 animate-spin" />
            {{ t('serverAuth.consent.allow') }}
          </Button>
          <Button
            as="button"
            type="button"
            variant="ghost"
            size="lg"
            class="w-full rounded-xl"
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
