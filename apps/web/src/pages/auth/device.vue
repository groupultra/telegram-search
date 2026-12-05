<script setup lang="ts">
import type { DeviceAuthorization, PublicClient } from '../../lib/server-auth'

import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import AuthCard from '../../components/auth/AuthCard.vue'
import ScopeList from '../../components/auth/ScopeList.vue'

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
  if (isLoading.value || !normalizeUserCode(userCode.value))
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
  if (isLoading.value || !authorization.value)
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
    :title="t('serverAuth.device.title')"
    :description="decided ? undefined : authorization ? t('serverAuth.device.confirm', { client: client?.name ?? client?.clientId ?? '' }) : t('serverAuth.device.description')"
  >
    <div class="space-y-7">
      <p
        v-if="error"
        role="alert"
        class="border-l-2 border-[var(--status-danger)] pl-3 text-[13px] text-[var(--status-danger-fg)]"
      >
        {{ error }}
      </p>

      <div v-if="decided" class="border-t border-[var(--border-subtle)] pt-6">
        <p
          class="text-[15px]"
          :class="decided === 'approved' ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-tertiary)]'"
        >
          {{ decided === 'approved' ? t('serverAuth.device.approved') : t('serverAuth.device.denied') }}
        </p>
      </div>

      <template v-else-if="authorization">
        <p class="py-1 text-[34px] text-[var(--fg-primary)] font-normal leading-none tracking-[0.22em] font-mono tabular-nums">
          {{ authorization.userCode }}
        </p>

        <ScopeList :scopes="authorization.scopes" />

        <div class="flex items-center gap-5">
          <button
            type="button"
            :disabled="isLoading"
            class="h-10 inline-flex cursor-pointer items-center justify-center rounded-[8px] bg-[var(--accent-solid)] px-5 text-[14px] text-[var(--accent-fg)] font-medium transition-opacity disabled:pointer-events-none disabled:opacity-40 hover:opacity-90"
            @click="decide(true)"
          >
            {{ isLoading ? t('login.processing') : t('serverAuth.device.approve') }}
          </button>

          <button
            type="button"
            :disabled="isLoading"
            class="cursor-pointer text-[13px] text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)] disabled:opacity-40"
            @click="decide(false)"
          >
            {{ t('serverAuth.device.deny') }}
          </button>
        </div>
      </template>

      <form v-else class="space-y-8" @submit.prevent="lookUp">
        <div>
          <label for="userCode" class="block text-[12px] text-[var(--fg-tertiary)]">
            {{ t('serverAuth.device.code') }}
          </label>
          <input
            id="userCode"
            v-model="userCode"
            type="text"
            autocomplete="one-time-code"
            autocapitalize="characters"
            placeholder="XXXX-XXXX"
            class="mt-2 w-full border-b border-[var(--border-subtle)] bg-transparent pb-2 text-[22px] text-[var(--fg-primary)] tracking-[0.22em] font-mono uppercase outline-none transition-colors focus:border-[var(--fg-primary)] placeholder:text-[var(--fg-quaternary)] disabled:opacity-45"
            required
            :disabled="isLoading"
            autofocus
          >
        </div>

        <button
          type="submit"
          :disabled="isLoading"
          class="h-10 inline-flex cursor-pointer items-center justify-center rounded-[8px] bg-[var(--accent-solid)] px-5 text-[14px] text-[var(--accent-fg)] font-medium transition-opacity disabled:pointer-events-none disabled:opacity-40 hover:opacity-90"
        >
          {{ isLoading ? t('login.processing') : t('login.continue') }}
        </button>
      </form>
    </div>
  </AuthCard>
</template>
