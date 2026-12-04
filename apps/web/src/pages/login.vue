<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import AuthCard from '../components/auth/AuthCard.vue'

import { Button } from '../components/ui/Button'
import { FormField } from '../components/ui/FormField'
import { Input } from '../components/ui/Input'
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
    <!-- Step Progress Bar -->
    <div class="mb-6 flex items-center gap-1.5">
      <div
        v-for="(step, idx) in steps"
        :key="step.value"
        class="h-1 flex-1 rounded-full transition-all duration-300"
        :class="idx <= currentStepIndex ? 'bg-[var(--accent-solid)]' : 'bg-[var(--surface-muted)]'"
      />
    </div>

    <!-- Step 1: Phone Number -->
    <form v-if="state.currentStep === 'phone'" class="space-y-4" @submit.prevent="handleLogin">
      <FormField :label="t('login.phoneNumber')" html-for="phoneNumber">
        <div class="relative">
          <span class="i-lucide-phone pointer-events-none absolute left-3 top-1/2 h-4 w-4 text-[var(--fg-tertiary)] -translate-y-1/2" />
          <Input
            id="phoneNumber"
            v-model="state.phoneNumber"
            type="tel"
            size="lg"
            :placeholder="t('login.phonePlaceholder')"
            class="pl-9.5"
            required
            :disabled="accountStore.auth.isLoading"
            autofocus
          />
        </div>
      </FormField>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        block
        :loading="accountStore.auth.isLoading"
      >
        <span>{{ accountStore.auth.isLoading ? t('login.processing') : t('login.continue') }}</span>
        <span v-if="!accountStore.auth.isLoading" class="i-lucide-arrow-right h-4 w-4" />
      </Button>
    </form>

    <!-- Step 2: Verification Code -->
    <form v-else-if="state.currentStep === 'code'" class="space-y-4" @submit.prevent="handleLogin">
      <FormField :label="t('login.verificationCode')" html-for="verificationCode">
        <div class="relative">
          <span class="i-lucide-key-round pointer-events-none absolute left-3 top-1/2 h-4 w-4 text-[var(--fg-tertiary)] -translate-y-1/2" />
          <Input
            id="verificationCode"
            v-model="state.verificationCode"
            type="text"
            size="lg"
            :placeholder="t('login.enterCodePlaceholder')"
            class="pl-9.5 tracking-widest font-mono"
            required
            :disabled="accountStore.auth.isLoading"
            autofocus
          />
        </div>
      </FormField>

      <div class="space-y-2">
        <Button
          type="submit"
          variant="primary"
          size="lg"
          block
          :loading="accountStore.auth.isLoading"
        >
          {{ accountStore.auth.isLoading ? t('login.processing') : t('login.verify') }}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="md"
          icon="i-lucide-arrow-left"
          block
          @click="state.currentStep = 'phone'"
        >
          {{ t('login.changePhone') }}
        </Button>
      </div>
    </form>

    <!-- Step 3: 2FA Password -->
    <form v-else-if="state.currentStep === 'password'" class="space-y-4" @submit.prevent="handleLogin">
      <FormField :label="t('login.twoFactorPassword')" html-for="twoFactorPassword">
        <div class="relative">
          <span class="i-lucide-lock pointer-events-none absolute left-3 top-1/2 h-4 w-4 text-[var(--fg-tertiary)] -translate-y-1/2" />
          <Input
            id="twoFactorPassword"
            v-model="state.twoFactorPassword"
            type="password"
            size="lg"
            :placeholder="t('login.passwordPlaceholder')"
            class="pl-9.5"
            required
            :disabled="accountStore.auth.isLoading"
            autofocus
          />
        </div>
      </FormField>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        block
        :loading="accountStore.auth.isLoading"
      >
        {{ accountStore.auth.isLoading ? t('login.processing') : t('login.login') }}
      </Button>
    </form>

    <!-- Step 4: Complete -->
    <div v-else-if="state.currentStep === 'complete'" class="flex flex-col items-center py-2 text-center space-y-4">
      <div class="h-12 w-12 flex items-center justify-center rounded-full bg-[var(--status-success-soft)] text-[var(--status-success-fg)]">
        <span class="i-lucide-check h-6 w-6" />
      </div>
      <div>
        <h2 class="text-base text-[var(--fg-primary)] font-semibold">
          {{ t('login.loginSuccess') }}
        </h2>
        <p class="mt-1 text-xs text-[var(--fg-tertiary)]">
          {{ t('login.loginSuccessDescription') }}
        </p>
      </div>
      <Button variant="primary" size="lg" block icon="i-lucide-arrow-right" @click="redirectRoot">
        {{ t('login.enterHome') }}
      </Button>
    </div>
  </AuthCard>
</template>
