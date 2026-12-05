<script setup lang="ts">
import type { PublicClient, ServerSessionUser } from '../../lib/server-auth'

import { useAccountStore } from '@tg-search/client'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AuthCard from '../../components/auth/AuthCard.vue'

import { Button } from '../../components/ui/Button'
import {
  continueAccountSelection,
  currentOAuthQuery,
  getPublicClient,
  getPublicClientBeforeSignIn,
  getServerSessionUser,
  hasPromptValue,
  safeRedirectPath,
} from '../../lib/server-auth'
import { useServerAuthStore } from '../../stores/server-auth'

defineOptions({ layout: false })

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const accountStore = useAccountStore()
const serverAuth = useServerAuthStore()

const isAuthorizationRequest = computed(() => typeof route.query.sig === 'string' && typeof route.query.client_id === 'string')
const isSelectAccountPrompt = computed(() => isAuthorizationRequest.value && hasPromptValue(route.query.prompt, 'select_account'))
const signedInUser = ref<ServerSessionUser>()
const client = ref<PublicClient>()
const isLoading = ref(false)
const error = ref('')

const canConfirmCurrentAccount = computed(() => isSelectAccountPrompt.value && signedInUser.value !== undefined)

async function continueSignIn() {
  if (isLoading.value)
    return
  isLoading.value = true
  error.value = ''
  try {
    if (canConfirmCurrentAccount.value) {
      window.location.assign(await continueAccountSelection(currentOAuthQuery()))
      return
    }
    const outcome = await serverAuth.completeSignIn(isAuthorizationRequest.value ? currentOAuthQuery() : undefined)
    if (outcome.kind === 'navigate')
      window.location.assign(outcome.url)
    else
      await router.replace(safeRedirectPath(route.query.redirect))
  }
  catch {
    error.value = t('serverAuth.signIn.failed')
    isLoading.value = false
  }
}

async function logInToTelegram(freshAccount = false) {
  if (freshAccount)
    accountStore.handleAuth().addNewAccount()
  await router.push({ path: '/login', query: { redirect: route.fullPath } })
}

watch(() => accountStore.isReady, (ready) => {
  if (!ready || isLoading.value || isSelectAccountPrompt.value)
    return
  void continueSignIn()
})

onMounted(async () => {
  signedInUser.value = await getServerSessionUser().catch(() => undefined)
  if (isAuthorizationRequest.value) {
    const clientId = route.query.client_id as string
    client.value = signedInUser.value
      ? await getPublicClient(clientId).catch(() => undefined)
      : await getPublicClientBeforeSignIn(clientId, currentOAuthQuery()).catch(() => undefined)
  }
  if (canConfirmCurrentAccount.value)
    return
  if (accountStore.isReady)
    await continueSignIn()
})
</script>

<template>
  <AuthCard
    brand
    :title="t('serverAuth.signIn.title')"
    :description="client ? t('serverAuth.signIn.continueTo', { client: client.name ?? client.clientId }) : t('serverAuth.signIn.description')"
  >
    <div class="space-y-5">
      <p
        v-if="error"
        role="alert"
        class="border-l-2 border-[var(--status-danger)] pl-3 text-[13px] text-[var(--status-danger-fg)]"
      >
        {{ error }}
      </p>

      <div class="space-y-2.5">
        <Button
          type="button"
          variant="primary"
          size="lg"
          block
          :loading="isLoading"
          @click="canConfirmCurrentAccount || accountStore.isReady ? continueSignIn() : logInToTelegram()"
        >
          {{
            isLoading
              ? t('login.processing')
              : canConfirmCurrentAccount
                ? (signedInUser?.name ? t('serverAuth.signIn.continueAs', { name: signedInUser.name }) : t('serverAuth.signIn.continue'))
                : accountStore.isReady
                  ? t('serverAuth.signIn.continue')
                  : t('serverAuth.signIn.withTelegram')
          }}
        </Button>

        <Button
          v-if="canConfirmCurrentAccount"
          type="button"
          variant="outline"
          size="lg"
          block
          :disabled="isLoading"
          @click="logInToTelegram(true)"
        >
          {{ t('serverAuth.signIn.switchAccount') }}
        </Button>
      </div>

      <p class="text-[12px] text-[var(--fg-tertiary)] leading-[18px]">
        {{ t('serverAuth.signIn.notice') }}
      </p>
    </div>
  </AuthCard>
</template>
