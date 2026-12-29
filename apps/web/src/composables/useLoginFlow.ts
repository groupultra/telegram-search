import { useAccountStore, useAvatarStore, useSessionStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import { isServerAuthRoute, safeRedirectPath } from '../lib/server-auth'

export type LoginStep = 'phone' | 'code' | 'password' | 'complete'

export function useLoginFlow() {
  const { t } = useI18n()
  const router = useRouter()
  const route = useRoute()

  const accountStore = useAccountStore()
  const sessionStore = useSessionStore()
  sessionStore.ensureSessionInvariants()
  const { activeSession } = storeToRefs(sessionStore)
  const avatarStore = useAvatarStore()
  const { isReady, serverRestoring } = storeToRefs(accountStore)

  const startedInteractiveLogin = ref(false)
  const state = ref({
    currentStep: 'phone' as LoginStep,
    phoneNumber: '',
    verificationCode: '',
    twoFactorPassword: '',
  })

  accountStore.auth.needCode = false
  accountStore.auth.needPassword = false
  if (!serverRestoring.value)
    accountStore.auth.isLoading = false

  const {
    login,
    submitCode,
    submitPassword,
    addNewAccount,
  } = accountStore.handleAuth()

  watch(() => accountStore.auth.needCode, (value) => {
    if (value) {
      accountStore.auth.isLoading = false
      state.value.currentStep = 'code'
    }
  })

  watch(() => accountStore.auth.needPassword, (value) => {
    if (value) {
      accountStore.auth.isLoading = false
      state.value.currentStep = 'password'
    }
  })

  watch(isReady, (value) => {
    if (value) {
      accountStore.auth.isLoading = false
      state.value.currentStep = 'complete'

      if (activeSession.value?.me?.id) {
        avatarStore.ensureUserAvatar(activeSession.value.me.id, undefined, true)
      }

      // If the client automatically attached to an existing server Telegram runtime
      // without the user submitting the phone form, continue straight to the target page.
      // `/auth/*` redirects are handled by App.vue.
      if (!startedInteractiveLogin.value && route.path === '/login') {
        const redirect = safeRedirectPath(route.query.redirect, '/')
        if (!isServerAuthRoute(redirect.split('?')[0])) {
          void router.replace(redirect)
        }
      }
    }
  }, { immediate: true })

  const steps = computed(() => [
    { step: 1, value: 'phone', title: t('login.phone'), description: t('login.phoneDescription') },
    { step: 2, value: 'code', title: t('login.code'), description: t('login.codeDescription') },
    { step: 3, value: 'password', title: t('login.password'), description: t('login.passwordDescription') },
    { step: 4, value: 'complete', title: t('login.complete'), description: t('login.completeDescription') },
  ])

  const isRestoringServerSession = computed(() => serverRestoring.value && !isReady.value)

  function redirectRoot() {
    router.push(safeRedirectPath(route.query.redirect, '/sync'))
  }

  function useAnotherAccount() {
    startedInteractiveLogin.value = false
    state.value.currentStep = 'phone'
    addNewAccount()
  }

  async function handleLogin() {
    accountStore.auth.isLoading = true

    try {
      switch (state.value.currentStep) {
        case 'phone':
          startedInteractiveLogin.value = true
          login(state.value.phoneNumber)
          break
        case 'code':
          submitCode(state.value.verificationCode)
          break
        case 'password':
          submitPassword(state.value.twoFactorPassword)
          break
      }
    }
    catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    }
  }

  return {
    accountStore,
    state,
    steps,
    isRestoringServerSession,
    handleLogin,
    redirectRoot,
    useAnotherAccount,
  }
}
