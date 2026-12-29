import { useLogger } from '@guiiai/logg'
import { CoreEventType, generateDefaultAccountSettings } from '@tg-search/core'
import { acceptHMRUpdate, defineStore } from 'pinia'
import { onScopeDispose, ref, watch } from 'vue'

import { useBridge } from '../composables/useBridge'
import { useChatStore } from './useChat'
import { useMessageStore } from './useMessage'
import { useSessionStore } from './useSession'

export const useAccountStore = defineStore('account', () => {
  const logger = useLogger('AccountStore')
  const bridge = useBridge()
  const sessionStore = useSessionStore()

  // --- Auth State ---
  const authStatus = ref({
    needCode: false,
    needPassword: false,
    isLoading: false,
  })

  let attemptCounter = 0
  let reconnectTimer: number | undefined
  let configTimer: number | undefined
  let recoveryAllowed = true
  let restoringSession = false

  function cancelRetry() {
    window.clearTimeout(reconnectTimer)
    reconnectTimer = undefined
  }

  // --- Account State ---
  const accountSettings = ref(generateDefaultAccountSettings())
  const hasFetchedSettings = ref(false)

  const isReady = ref(false)
  const serverRestoring = ref(false)

  const syncStatus = ref<'idle' | 'syncing' | 'error'>('idle')

  // --- Actions: Auth ---

  /**
   * Best-effort auto-login using stored Telegram session string.
   */
  const attemptLogin = async () => {
    if (!recoveryAllowed || authStatus.value.isLoading || serverRestoring.value)
      return

    if (!sessionStore.activeSession?.session) {
      logger.verbose('No session, skipping login')
      return
    }

    if (isReady.value) {
      logger.verbose('Account is ready, fetching dialogs')
      useChatStore().fetchStorageDialogs()
      useChatStore().fetchDialogs()
      useChatStore().fetchFolders()
      return
    }

    resetReady()
    authStatus.value.isLoading = true
    restoringSession = true
    logger.log('Attempting login')
    bridge.sendEvent(CoreEventType.AuthLogin, { session: sessionStore.activeSession?.session })
  }

  function handleAuth() {
    function login(phoneNumber: string) {
      cancelRetry()
      recoveryAllowed = true
      restoringSession = false
      serverRestoring.value = false
      // NOTICE: session cloud be undefined, we determine it login with phone number as new login
      const session = sessionStore.activeSession?.session
      authStatus.value.isLoading = true
      bridge.sendEvent(CoreEventType.AuthLogin, {
        phoneNumber,
        session,
      })
    }

    function submitCode(code: string) {
      bridge.sendEvent(CoreEventType.AuthCode, { code })
    }

    function submitPassword(password: string) {
      bridge.sendEvent(CoreEventType.AuthPassword, { password })
    }

    function logout() {
      stopRecovery()
      try {
        bridge.sendEvent(CoreEventType.AuthLogout, undefined)
      }
      finally {
        sessionStore.removeCurrentAccount()
      }
    }

    function switchAccount(sessionId: string) {
      // When switching accounts, clear message window/state so that chats
      // from the previous account do not bleed into the new one.
      useMessageStore().reset()
      sessionStore.switchAccount(sessionId)
      resetReady()
    }

    function addNewAccount() {
      sessionStore.addNewAccount()
      resetReady()
    }

    function getAllAccounts() {
      return Object.values(sessionStore.sessions)
    }

    return { login, submitCode, submitPassword, logout, switchAccount, addNewAccount, getAllAccounts }
  }

  // --- Actions: Account Lifecycle ---

  function markReady() {
    cancelRetry()
    attemptCounter = 0
    restoringSession = false
    serverRestoring.value = false
    if (isReady.value)
      return

    logger.verbose('Marking account as ready')
    // NOTICE: the short delay lets a fresh reconnect finish binding its
    // notification listeners before config:data comes back; view layers also
    // issue an explicit fetch when needed.
    configTimer = window.setTimeout(() => {
      configTimer = undefined
      logger.verbose('Fetching config for new session')
      bridge.sendEvent(CoreEventType.ConfigFetch)
    }, 150)

    isReady.value = true
    authStatus.value.isLoading = false
    useChatStore().init()
  }

  function markServerRestoring() {
    cancelRetry()
    restoringSession = false
    window.clearTimeout(configTimer)
    configTimer = undefined
    isReady.value = false
    serverRestoring.value = true
    authStatus.value.isLoading = true
    syncStatus.value = 'idle'
    hasFetchedSettings.value = false
  }

  function resetReady() {
    cancelRetry()
    restoringSession = false
    serverRestoring.value = false
    window.clearTimeout(configTimer)
    configTimer = undefined
    isReady.value = false
    authStatus.value.isLoading = false
    syncStatus.value = 'idle'
    hasFetchedSettings.value = false
  }

  function retryLogin() {
    authStatus.value.isLoading = false
    serverRestoring.value = false
    if (!restoringSession || !recoveryAllowed || isReady.value || !sessionStore.activeSession?.session || reconnectTimer !== undefined)
      return

    const delayMs = Math.min(2000 * (2 ** Math.min(attemptCounter++, 4)), 30000)
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = undefined
      void attemptLogin()
    }, delayMs)
  }

  function stopRecovery() {
    recoveryAllowed = false
    resetReady()
  }

  watch(() => sessionStore.activeSessionId, () => {
    resetReady()
    attemptCounter = 0
    recoveryAllowed = true
  }, { flush: 'sync' })

  onScopeDispose(() => {
    cancelRetry()
    window.clearTimeout(configTimer)
  })

  function init() {
    logger.verbose('Initializing account')
    // Try to restore connection using stored session for the active slot.
    void attemptLogin()
  }

  return {
    // State
    auth: authStatus,
    accountSettings,
    hasFetchedSettings,
    isReady,
    serverRestoring,
    syncStatus,

    // Actions
    init,
    handleAuth,
    markReady,
    markServerRestoring,
    resetReady,
    retryLogin,
    stopRecovery,
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useAccountStore, import.meta.hot))
}
