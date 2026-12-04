<script setup lang="ts">
import type { DeviceAuthorization, PublicClient } from '../../lib/server-auth'

import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AuthCard from '../../components/auth/AuthCard.vue'
import ScopeList from '../../components/auth/ScopeList.vue'

import { Button } from '../../components/ui/Button'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import { decideDeviceAuthorization, getDeviceAuthorization, getPublicClient, normalizeUserCode, ServerAuthError, SIGN_IN_PATH } from '../../lib/server-auth'

defineOptions({ layout: false })

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const userCode = ref(typeof route.query.user_code === 'string' ? route.query.user_code : '')
const authorization = ref<DeviceAuthorization>()
const client = ref<PublicClient>()
const isLoading = ref(false)
const decided = ref<'approved' | 'denied'>()
const error = ref('')

async function signInAndReturn() {
  await router.replace({ path: SIGN_IN_PATH, query: { redirect: `/auth/device?${new URLSearchParams({ user_code: normalizeUserCode(userCode.value) })}` } })
}

async function lookUp() {
  if (!normalizeUserCode(userCode.value))
    return
  isLoading.value = true
  error.value = ''
  try {
    authorization.value = await getDeviceAuthorization(userCode.value)
    if (authorization.value.status !== 'pending')
      decided.value = authorization.value.status
    client.value = authorization.value.clientId
      ? await getPublicClient(authorization.value.clientId).catch(() => ({ clientId: authorization.value!.clientId! }))
      : undefined
  }
  catch (cause) {
    if (cause instanceof ServerAuthError && cause.status === 401)
      await signInAndReturn()
    else
      error.value = t('serverAuth.device.invalidCode')
  }
  finally {
    isLoading.value = false
  }
}

async function decide(approve: boolean) {
  if (!authorization.value)
    return
  isLoading.value = true
  error.value = ''
  try {
    await decideDeviceAuthorization(authorization.value.userCode, approve)
    decided.value = approve ? 'approved' : 'denied'
  }
  catch (cause) {
    if (cause instanceof ServerAuthError && cause.status === 401)
      await signInAndReturn()
    else
      error.value = t('serverAuth.device.failed')
  }
  finally {
    isLoading.value = false
  }
}

onMounted(() => {
  if (userCode.value)
    void lookUp()
})
</script>

<template>
  <AuthCard
    icon="i-lucide-terminal"
    :title="t('serverAuth.device.title')"
    :description="decided ? undefined : authorization ? t('serverAuth.device.confirm', { client: client?.name ?? client?.clientId ?? '' }) : t('serverAuth.device.description')"
  >
    <div class="space-y-5">
      <p
        v-if="error"
        role="alert"
        class="border border-[var(--status-danger)]/25 rounded-[10px] bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs text-[var(--status-danger-fg)]"
      >
        {{ error }}
      </p>

      <div v-if="decided" class="flex flex-col items-center py-3 text-center space-y-3">
        <div
          class="h-11 w-11 flex items-center justify-center rounded-full"
          :class="decided === 'approved'
            ? 'bg-[var(--status-success-soft)] text-[var(--status-success-fg)]'
            : 'bg-[var(--surface-subtle)] text-[var(--fg-tertiary)]'"
        >
          <span :class="decided === 'approved' ? 'i-lucide-check' : 'i-lucide-x'" class="h-5 w-5" />
        </div>
        <p class="text-sm text-[var(--fg-primary)]">
          {{ decided === 'approved' ? t('serverAuth.device.approved') : t('serverAuth.device.denied') }}
        </p>
      </div>

      <template v-else-if="authorization">
        <div class="border border-[var(--border-subtle)] rounded-[12px] bg-[var(--surface-subtle)] py-3 text-center text-2xl text-[var(--fg-primary)] font-semibold tracking-[0.25em] font-mono">
          {{ authorization.userCode }}
        </div>
        <ScopeList :scopes="authorization.scopes" />
        <div class="flex flex-col gap-2">
          <Button type="button" variant="primary" size="lg" block :loading="isLoading" @click="decide(true)">
            {{ t('serverAuth.device.approve') }}
          </Button>
          <Button type="button" variant="ghost" size="md" block :disabled="isLoading" @click="decide(false)">
            {{ t('serverAuth.device.deny') }}
          </Button>
        </div>
      </template>

      <form v-else class="space-y-4" @submit.prevent="lookUp">
        <FormField :label="t('serverAuth.device.code')" html-for="userCode">
          <div class="relative">
            <span class="i-lucide-key-round pointer-events-none absolute left-3 top-1/2 h-4 w-4 text-[var(--fg-tertiary)] -translate-y-1/2" />
            <Input
              id="userCode"
              v-model="userCode"
              type="text"
              size="lg"
              autocomplete="one-time-code"
              autocapitalize="characters"
              class="pl-9.5 tracking-widest font-mono uppercase"
              required
              :disabled="isLoading"
            />
          </div>
        </FormField>
        <Button type="submit" variant="primary" size="lg" block :loading="isLoading">
          {{ t('login.continue') }}
        </Button>
      </form>
    </div>
  </AuthCard>
</template>
