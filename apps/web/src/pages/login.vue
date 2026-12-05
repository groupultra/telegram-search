<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import AuthCard from '../components/auth/AuthCard.vue'

import { Button } from '../components/ui/Button'
import { FormField } from '../components/ui/FormField'
import { Input } from '../components/ui/Input'
import { Progress } from '../components/ui/Progress'
import { useLoginFlow } from '../composables/useLoginFlow'

defineOptions({ layout: false })

const { t } = useI18n()
const { accountStore, state, steps, isRestoringServerSession, handleLogin, redirectRoot, useAnotherAccount } = useLoginFlow()

const currentStepMeta = computed(() => steps.value.find(s => s.value === state.value.currentStep))
const currentStepIndex = computed(() => steps.value.findIndex(s => s.value === state.value.currentStep))
const stepProgress = computed(() =>
  steps.value.length > 0 ? Math.round(((currentStepIndex.value + 1) / steps.value.length) * 100) : 25,
)
</script>

<template>
  <AuthCard
    brand
    :title="t('login.telegramLogin')"
    :description="isRestoringServerSession ? t('login.restoringServerSessionDescription') : currentStepMeta?.description"
  >
    <Progress :model-value="stepProgress" size="xs" class="mb-7" />

    <!-- Server session restoration in progress -->
    <div v-if="isRestoringServerSession && state.currentStep === 'phone'" class="space-y-5">
      <div class="flex items-center gap-3 text-[14px] text-[var(--fg-secondary)]">
        <span class="i-lucide-loader-2 h-4 w-4 shrink-0 animate-spin text-[var(--fg-primary)]" />
        <span>{{ t('login.restoringServerSession') }}</span>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="md"
        block
        @click="useAnotherAccount"
      >
        {{ t('login.useAnotherAccount') }}
      </Button>
    </div>

    <!-- Step 1: Phone Number -->
    <form v-else-if="state.currentStep === 'phone'" class="space-y-5" @submit.prevent="handleLogin">
      <FormField :label="t('login.phoneNumber')" html-for="phoneNumber">
        <Input
          id="phoneNumber"
          v-model="state.phoneNumber"
          type="tel"
          size="lg"
          :placeholder="t('login.phonePlaceholder')"
          class="tabular-nums"
          required
          :disabled="accountStore.auth.isLoading"
          autofocus
        />
      </FormField>

      <Button
        type="submit"
        variant="primary"
        size="lg"
        block
        :loading="accountStore.auth.isLoading"
      >
        {{ accountStore.auth.isLoading ? t('login.processing') : t('login.continue') }}
      </Button>
    </form>

    <!-- Step 2: Verification Code -->
    <form v-else-if="state.currentStep === 'code'" class="space-y-5" @submit.prevent="handleLogin">
      <FormField :label="t('login.verificationCode')" html-for="verificationCode">
        <Input
          id="verificationCode"
          v-model="state.verificationCode"
          type="text"
          size="lg"
          :placeholder="t('login.enterCodePlaceholder')"
          class="tracking-[0.2em] font-mono"
          required
          :disabled="accountStore.auth.isLoading"
          autofocus
        />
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
          block
          :disabled="accountStore.auth.isLoading"
          @click="state.currentStep = 'phone'"
        >
          {{ t('login.changePhone') }}
        </Button>
      </div>
    </form>

    <!-- Step 3: 2FA Password -->
    <form v-else-if="state.currentStep === 'password'" class="space-y-5" @submit.prevent="handleLogin">
      <FormField :label="t('login.twoFactorPassword')" html-for="twoFactorPassword">
        <Input
          id="twoFactorPassword"
          v-model="state.twoFactorPassword"
          type="password"
          size="lg"
          :placeholder="t('login.passwordPlaceholder')"
          required
          :disabled="accountStore.auth.isLoading"
          autofocus
        />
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
    <div v-else-if="state.currentStep === 'complete'" class="space-y-5">
      <div>
        <h2 class="text-[16px] text-[var(--fg-primary)] font-semibold">
          {{ t('login.loginSuccess') }}
        </h2>
        <p class="mt-1 text-[13px] text-[var(--fg-tertiary)] leading-[20px]">
          {{ t('login.loginSuccessDescription') }}
        </p>
      </div>

      <Button
        type="button"
        variant="primary"
        size="lg"
        block
        @click="redirectRoot"
      >
        {{ t('login.enterHome') }}
      </Button>
    </div>
  </AuthCard>
</template>
