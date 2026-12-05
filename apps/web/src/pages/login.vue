<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import AuthCard from '../components/auth/AuthCard.vue'

import { useLoginFlow } from '../composables/useLoginFlow'

defineOptions({ layout: false })

const { t } = useI18n()
const { accountStore, state, steps, handleLogin, redirectRoot } = useLoginFlow()

const currentStepMeta = computed(() => steps.value.find(s => s.value === state.value.currentStep))
const currentStepIndex = computed(() => steps.value.findIndex(s => s.value === state.value.currentStep))
</script>

<template>
  <AuthCard
    brand
    :title="t('login.telegramLogin')"
    :description="currentStepMeta?.description"
  >
    <!-- Hairline step progress -->
    <div class="mb-10 flex items-center gap-2">
      <div
        v-for="(step, idx) in steps"
        :key="step.value"
        class="h-[2px] flex-1 transition-colors duration-200"
        :class="idx <= currentStepIndex ? 'bg-[var(--fg-primary)]' : 'bg-[var(--border-subtle)]'"
      />
    </div>

    <!-- Step 1: Phone Number -->
    <form v-if="state.currentStep === 'phone'" class="space-y-8" @submit.prevent="handleLogin">
      <div>
        <label for="phoneNumber" class="block text-[12px] text-[var(--fg-tertiary)]">
          {{ t('login.phoneNumber') }}
        </label>
        <input
          id="phoneNumber"
          v-model="state.phoneNumber"
          type="tel"
          :placeholder="t('login.phonePlaceholder')"
          class="mt-2 w-full border-b border-[var(--border-subtle)] bg-transparent pb-2 text-[18px] text-[var(--fg-primary)] tabular-nums outline-none transition-colors focus:border-[var(--fg-primary)] placeholder:text-[var(--fg-quaternary)] disabled:opacity-45"
          required
          :disabled="accountStore.auth.isLoading"
          autofocus
        >
      </div>

      <div class="flex items-center gap-5">
        <button
          type="submit"
          :disabled="accountStore.auth.isLoading"
          class="h-10 inline-flex cursor-pointer items-center justify-center rounded-[8px] bg-[var(--accent-solid)] px-5 text-[14px] text-[var(--accent-fg)] font-medium transition-opacity disabled:pointer-events-none disabled:opacity-40 hover:opacity-90"
        >
          {{ accountStore.auth.isLoading ? t('login.processing') : t('login.continue') }}
        </button>
      </div>
    </form>

    <!-- Step 2: Verification Code -->
    <form v-else-if="state.currentStep === 'code'" class="space-y-8" @submit.prevent="handleLogin">
      <div>
        <label for="verificationCode" class="block text-[12px] text-[var(--fg-tertiary)]">
          {{ t('login.verificationCode') }}
        </label>
        <input
          id="verificationCode"
          v-model="state.verificationCode"
          type="text"
          :placeholder="t('login.enterCodePlaceholder')"
          class="mt-2 w-full border-b border-[var(--border-subtle)] bg-transparent pb-2 text-[20px] text-[var(--fg-primary)] tracking-[0.2em] font-mono outline-none transition-colors focus:border-[var(--fg-primary)] placeholder:text-[15px] placeholder:text-[var(--fg-quaternary)] placeholder:tracking-normal placeholder:font-sans disabled:opacity-45"
          required
          :disabled="accountStore.auth.isLoading"
          autofocus
        >
      </div>

      <div class="flex items-center gap-5">
        <button
          type="submit"
          :disabled="accountStore.auth.isLoading"
          class="h-10 inline-flex cursor-pointer items-center justify-center rounded-[8px] bg-[var(--accent-solid)] px-5 text-[14px] text-[var(--accent-fg)] font-medium transition-opacity disabled:pointer-events-none disabled:opacity-40 hover:opacity-90"
        >
          {{ accountStore.auth.isLoading ? t('login.processing') : t('login.verify') }}
        </button>

        <button
          type="button"
          :disabled="accountStore.auth.isLoading"
          class="cursor-pointer text-[13px] text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)] disabled:opacity-40"
          @click="state.currentStep = 'phone'"
        >
          {{ t('login.changePhone') }}
        </button>
      </div>
    </form>

    <!-- Step 3: 2FA Password -->
    <form v-else-if="state.currentStep === 'password'" class="space-y-8" @submit.prevent="handleLogin">
      <div>
        <label for="twoFactorPassword" class="block text-[12px] text-[var(--fg-tertiary)]">
          {{ t('login.twoFactorPassword') }}
        </label>
        <input
          id="twoFactorPassword"
          v-model="state.twoFactorPassword"
          type="password"
          :placeholder="t('login.passwordPlaceholder')"
          class="mt-2 w-full border-b border-[var(--border-subtle)] bg-transparent pb-2 text-[18px] text-[var(--fg-primary)] outline-none transition-colors focus:border-[var(--fg-primary)] placeholder:text-[var(--fg-quaternary)] disabled:opacity-45"
          required
          :disabled="accountStore.auth.isLoading"
          autofocus
        >
      </div>

      <div class="flex items-center gap-5">
        <button
          type="submit"
          :disabled="accountStore.auth.isLoading"
          class="h-10 inline-flex cursor-pointer items-center justify-center rounded-[8px] bg-[var(--accent-solid)] px-5 text-[14px] text-[var(--accent-fg)] font-medium transition-opacity disabled:pointer-events-none disabled:opacity-40 hover:opacity-90"
        >
          {{ accountStore.auth.isLoading ? t('login.processing') : t('login.login') }}
        </button>
      </div>
    </form>

    <!-- Step 4: Complete -->
    <div v-else-if="state.currentStep === 'complete'" class="space-y-6">
      <div>
        <h2 class="text-[18px] text-[var(--fg-primary)] font-medium">
          {{ t('login.loginSuccess') }}
        </h2>
        <p class="mt-1.5 text-[13px] text-[var(--fg-tertiary)] leading-[20px]">
          {{ t('login.loginSuccessDescription') }}
        </p>
      </div>

      <button
        type="button"
        class="h-10 inline-flex cursor-pointer items-center justify-center rounded-[8px] bg-[var(--accent-solid)] px-5 text-[14px] text-[var(--accent-fg)] font-medium transition-opacity hover:opacity-90"
        @click="redirectRoot"
      >
        {{ t('login.enterHome') }}
      </button>
    </div>
  </AuthCard>
</template>
