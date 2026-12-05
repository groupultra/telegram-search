<script setup lang="ts">
import type { CapabilityMode, CapabilityPolicy, ChatTypeScope } from '@tg-search/core'

import { useAccountStore, useBridge, useChatStore, useSessionStore, useSettingsStore } from '@tg-search/client'
import { CoreEventType, createDefaultCapabilitiesConfig } from '@tg-search/core'
import { abbreviatedSha as gitShortSha } from '~build/git'
import { version as pkgVersion } from '~build/package'
import { storeToRefs } from 'pinia'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import AuthorizedAppsCard from '../components/auth/AuthorizedAppsCard.vue'
import LeftNavLine from '../components/layout/LeftNavLine.vue'

import { Switch } from '../components/ui/Switch'
import { ACCENT_THEMES, useTheme } from '../composables/use-theme'
import { useServerAuthStore } from '../stores/server-auth'
import {
  buildDefaultMessageProcessing,
  createAccountSettingsSavePayload,
  ensureAccountSettingsDefaults,
  isMatchingAccountSettingsResponse,
} from '../utils/account-settings'

const { t, locale } = useI18n()
const router = useRouter()

const bridge = useBridge()
const accountStore = useAccountStore()
const chatStore = useChatStore()
const sessionStore = useSessionStore()
const settingsStore = useSettingsStore()
const serverAuthStore = useServerAuthStore()

const { accountSettings, hasFetchedSettings, isReady } = storeToRefs(accountStore)
const { chats, folders } = storeToRefs(chatStore)
const { activeSession, activeSessionId } = storeToRefs(sessionStore)
const { language } = storeToRefs(settingsStore)
const { status: serverAuthStatus } = storeToRefs(serverAuthStore)

const { colorMode, accentTheme, isDark, setColorMode, setAccentTheme } = useTheme()

type SettingsSection = 'appearance' | 'models' | 'messages' | 'capabilities' | 'apps'
const activeSection = ref<SettingsSection>('appearance')

const isConfigLoaded = ref(false)
const isConfigLoading = ref(false)
const isConfigSaving = ref(false)
const hasConfigLoadFailed = ref(false)
const savedSnapshot = ref<string>('')
const selectedCapabilityKey = ref<string>('link')
const chatSearchQuery = ref('')

const CONFIG_FETCH_ATTEMPTS = 4
const CONFIG_FETCH_TIMEOUT_MS = 2000

const capabilityDefinitions = [
  { key: 'link', cost: 'paid-api' },
  { key: 'photo-embedding', cost: 'paid-api' },
  { key: 'embedding', cost: 'paid-api' },
  { key: 'media', cost: 'network' },
  { key: 'jieba', cost: 'local' },
  { key: 'user', cost: 'network' },
] as const

const capabilityModes: CapabilityMode[] = ['off', 'all', 'allowlist', 'denylist']
const chatTypeOptions: ChatTypeScope[] = ['user', 'group', 'supergroup', 'channel', 'bot']
const embeddingDimensions = [1536, 1024, 768]

const languages = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en', label: 'English' },
  { value: 'ko', label: '한국어' },
]

const themeModes = computed(() => [
  { value: 'light' as const, label: t('appearance.light') },
  { value: 'dark' as const, label: t('appearance.dark') },
  { value: 'auto' as const, label: t('appearance.system') },
])

const sections = computed<{ id: SettingsSection, label: string }[]>(() => {
  const list: { id: SettingsSection, label: string }[] = [
    { id: 'appearance', label: t('nav.settingsNav.appearance') },
    { id: 'models', label: t('nav.settingsNav.models') },
    { id: 'messages', label: t('nav.settingsNav.processing') },
    { id: 'capabilities', label: t('settings.capabilities.title').split('&')[0].trim() },
  ]
  if (serverAuthStatus.value !== 'disabled') {
    list.push({ id: 'apps', label: t('nav.settingsNav.apps') })
  }
  return list
})

function setLanguage(lang: string) {
  language.value = lang
  locale.value = lang
}

function captureSavedSnapshot() {
  if (!accountSettings.value)
    return
  savedSnapshot.value = JSON.stringify(createAccountSettingsSavePayload(accountSettings.value))
}

const isDirty = computed(() => {
  if (!isConfigLoaded.value || !accountSettings.value || !savedSnapshot.value)
    return false
  return JSON.stringify(createAccountSettingsSavePayload(accountSettings.value)) !== savedSnapshot.value
})

function discardChanges() {
  if (!savedSnapshot.value || !accountSettings.value)
    return
  try {
    const restored = JSON.parse(savedSnapshot.value)
    Object.assign(accountSettings.value, restored)
    ensureAccountSettingsDefaults(accountSettings.value)
  }
  catch {}
}

function waitForFetchedSettings(timeout = CONFIG_FETCH_TIMEOUT_MS) {
  if (hasFetchedSettings.value && accountSettings.value)
    return Promise.resolve(accountSettings.value)

  return new Promise<NonNullable<typeof accountSettings.value>>((resolve, reject) => {
    const stop = watch(
      () => ({ fetched: hasFetchedSettings.value, settings: accountSettings.value }),
      ({ fetched, settings }) => {
        if (!fetched || !settings)
          return
        cleanup()
        resolve(settings)
      },
      { immediate: true },
    )
    const timer = window.setTimeout(() => {
      cleanup()
      reject(new Error('settings fetch timeout'))
    }, timeout)

    function cleanup() {
      stop()
      window.clearTimeout(timer)
    }
  })
}

function waitForMatchingSavedSettings(timeout: number, expectedSettings: ReturnType<typeof createAccountSettingsSavePayload>) {
  return new Promise<NonNullable<typeof accountSettings.value>>((resolve, reject) => {
    const stop = watch(
      () => accountSettings.value,
      (settings) => {
        if (!settings || !isMatchingAccountSettingsResponse({ accountSettings: settings }, expectedSettings))
          return
        cleanup()
        resolve(settings)
      },
    )
    const timer = window.setTimeout(() => {
      cleanup()
      reject(new Error('settings save timeout'))
    }, timeout)

    function cleanup() {
      stop()
      window.clearTimeout(timer)
    }
  })
}

async function loadAccountSettings() {
  if (!isReady.value || isConfigLoading.value)
    return

  if (hasFetchedSettings.value && accountSettings.value) {
    isConfigLoaded.value = true
    captureSavedSnapshot()
    return
  }

  isConfigLoading.value = true
  hasConfigLoadFailed.value = false

  try {
    let fetchedSettings: NonNullable<typeof accountSettings.value> | null = null
    for (let attempt = 1; attempt <= CONFIG_FETCH_ATTEMPTS; attempt += 1) {
      bridge.sendEvent(CoreEventType.ConfigFetch)
      try {
        fetchedSettings = await waitForFetchedSettings()
        break
      }
      catch {
        if (attempt === CONFIG_FETCH_ATTEMPTS)
          throw new Error('settings fetch timeout')
      }
    }
    if (!fetchedSettings)
      throw new Error('settings fetch timeout')
    isConfigLoaded.value = true
    captureSavedSnapshot()
  }
  catch {
    isConfigLoaded.value = false
    hasConfigLoadFailed.value = true
  }
  finally {
    isConfigLoading.value = false
  }
}

watch(
  () => accountSettings.value,
  (settings) => {
    if (settings)
      ensureAccountSettingsDefaults(settings)
  },
  { immediate: true },
)

watch(
  () => isReady.value,
  (ready) => {
    if (!ready) {
      isConfigLoaded.value = false
      isConfigLoading.value = false
      hasConfigLoadFailed.value = false
      return
    }
    void loadAccountSettings()
  },
  { immediate: true },
)

watch(
  () => hasFetchedSettings.value,
  (fetched) => {
    if (fetched) {
      isConfigLoaded.value = true
      hasConfigLoadFailed.value = false
      if (!savedSnapshot.value)
        captureSavedSnapshot()
    }
  },
  { immediate: true },
)

onMounted(() => {
  void serverAuthStore.check()
})

const messageProcessing = computed(() =>
  accountSettings.value?.messageProcessing ?? buildDefaultMessageProcessing(),
)

function ensureCapabilityPolicy(capabilityKey: string): CapabilityPolicy {
  if (!accountSettings.value) {
    return createDefaultCapabilitiesConfig()[capabilityKey] ?? {
      mode: 'off',
      chatIds: [],
      folderIds: [],
      chatTypes: [],
    }
  }

  accountSettings.value.messageProcessing ??= buildDefaultMessageProcessing()
  accountSettings.value.messageProcessing.capabilities ??= createDefaultCapabilitiesConfig()

  if (!accountSettings.value.messageProcessing.capabilities[capabilityKey]) {
    const fallback = createDefaultCapabilitiesConfig()[capabilityKey] ?? {
      mode: 'off',
      chatIds: [],
      folderIds: [],
      chatTypes: [],
    }
    accountSettings.value.messageProcessing.capabilities[capabilityKey] = {
      mode: fallback.mode,
      chatIds: [...fallback.chatIds],
      folderIds: [...fallback.folderIds],
      chatTypes: [...fallback.chatTypes],
    }
  }

  return accountSettings.value.messageProcessing.capabilities[capabilityKey]
}

function getCapabilityPolicy(capabilityKey: string): CapabilityPolicy {
  return messageProcessing.value.capabilities?.[capabilityKey] ?? createDefaultCapabilitiesConfig()[capabilityKey] ?? {
    mode: 'off',
    chatIds: [],
    folderIds: [],
    chatTypes: [],
  }
}

function setCapabilityMode(capabilityKey: string, mode: CapabilityMode) {
  const policy = ensureCapabilityPolicy(capabilityKey)
  policy.mode = mode
  selectedCapabilityKey.value = capabilityKey
}

function getPolicySummary(capabilityKey: string): string {
  const policy = getCapabilityPolicy(capabilityKey)
  if (policy.mode !== 'allowlist' && policy.mode !== 'denylist')
    return ''

  const parts: string[] = []
  for (const ct of policy.chatTypes)
    parts.push(ct)
  for (const fId of policy.folderIds) {
    const folder = folders.value.find(f => f.id === fId)
    if (folder)
      parts.push(folder.title)
  }
  for (const cId of policy.chatIds) {
    const chat = chats.value.find(c => String(c.id) === cId)
    parts.push(chat ? chat.name : cId)
  }

  const modeLabel = t(`settings.capabilities.mode.${policy.mode}`)
  return parts.length > 0 ? `${modeLabel} · ${parts.slice(0, 3).join(', ')}${parts.length > 3 ? ` +${parts.length - 3}` : ''}` : modeLabel
}

const activeCapabilityPolicy = computed(() =>
  getCapabilityPolicy(selectedCapabilityKey.value),
)

const showScopeMarginEditor = computed(() =>
  activeSection.value === 'capabilities'
  && (activeCapabilityPolicy.value.mode === 'allowlist' || activeCapabilityPolicy.value.mode === 'denylist'),
)

function toggleCapabilityChatType(chatType: ChatTypeScope) {
  const policy = ensureCapabilityPolicy(selectedCapabilityKey.value)
  const idx = policy.chatTypes.indexOf(chatType)
  if (idx >= 0)
    policy.chatTypes.splice(idx, 1)
  else
    policy.chatTypes.push(chatType)
}

function toggleCapabilityFolder(folderId: number) {
  const policy = ensureCapabilityPolicy(selectedCapabilityKey.value)
  const idx = policy.folderIds.indexOf(folderId)
  if (idx >= 0)
    policy.folderIds.splice(idx, 1)
  else
    policy.folderIds.push(folderId)
}

function addCapabilityChatId(chatId: string) {
  const trimmed = chatId.trim()
  if (!trimmed)
    return
  const policy = ensureCapabilityPolicy(selectedCapabilityKey.value)
  if (!policy.chatIds.includes(trimmed))
    policy.chatIds.push(trimmed)
  chatSearchQuery.value = ''
}

function removeCapabilityChatId(chatId: string) {
  const policy = ensureCapabilityPolicy(selectedCapabilityKey.value)
  const idx = policy.chatIds.indexOf(chatId)
  if (idx >= 0)
    policy.chatIds.splice(idx, 1)
}

function getChatLabel(chatId: string): string {
  const chat = chats.value.find(c => String(c.id) === chatId)
  return chat ? chat.name : chatId
}

const filteredScopeChats = computed(() => {
  const q = chatSearchQuery.value.trim().toLowerCase()
  if (!q)
    return []
  const selected = new Set(activeCapabilityPolicy.value.chatIds)
  return chats.value
    .filter(chat => !selected.has(String(chat.id)))
    .filter(chat => chat.name.toLowerCase().includes(q) || String(chat.id).includes(q))
    .slice(0, 5)
})

async function updateConfig() {
  if (!accountSettings.value || isConfigSaving.value)
    return

  isConfigSaving.value = true
  const toastId = toast.loading(t('settings.savingSettings'))
  const payload = createAccountSettingsSavePayload(accountSettings.value)

  try {
    const pendingSave = waitForMatchingSavedSettings(5000, payload)
    bridge.sendEvent(CoreEventType.ConfigUpdate, { accountSettings: payload })
    await pendingSave
    captureSavedSnapshot()
    toast.success(t('settings.settingsSavedSuccessfully'), { id: toastId })
  }
  catch {
    toast.error(t('settings.settingsSaveFailed'), { id: toastId })
  }
  finally {
    isConfigSaving.value = false
  }
}

const allAccounts = computed(() => accountStore.handleAuth().getAllAccounts())

function switchAccount(sessionId: string) {
  accountStore.handleAuth().switchAccount(sessionId)
}

function addAccount() {
  accountStore.handleAuth().addNewAccount()
  void router.push('/login')
}

function logout() {
  accountStore.handleAuth().logout()
  void router.push('/login')
}
</script>

<template>
  <!-- TRIPTYCH GEOMETRY (360 | 720 | 360 at 1440px, single hairline between Left & Center only) -->
  <div class="h-full w-full overflow-hidden bg-[var(--surface-panel)]">
    <div class="grid grid-cols-1 mx-auto h-full max-w-[1680px] overflow-hidden md:grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)_360px]">
      <!-- LEFT 360: Nav line (x=32/96) + 5 clean section words + Account & Version anchored at bottom -->
      <aside class="flex flex-col overflow-hidden md:border-r md:border-[var(--border-subtle)]">
        <LeftNavLine />

        <!-- Section index (horizontal on mobile, vertical text list from x=96 on desktop) -->
        <div class="no-scrollbar flex shrink-0 items-center gap-5 overflow-x-auto border-b border-[var(--border-subtle)] px-5 py-3 md:flex-1 md:flex-col md:items-start md:gap-4 md:border-b-0 md:pl-[96px] md:pr-6 md:pt-8">
          <button
            v-for="item in sections"
            :key="item.id"
            type="button"
            class="shrink-0 cursor-pointer text-[15px] transition-colors"
            :class="activeSection === item.id
              ? 'text-[var(--fg-primary)] font-medium'
              : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
            @click="activeSection = item.id"
          >
            {{ item.label }}
          </button>
        </div>

        <!-- Account & Build Version quietly anchored at bottom of Left 360 (desktop) -->
        <div class="mt-auto shrink-0 pb-6 pl-[96px] pr-6 pt-4 hidden md:block space-y-3">
          <div class="space-y-1.5">
            <p class="truncate text-[13px] text-[var(--fg-primary)] font-medium">
              {{ activeSession?.me?.name || t('common.unknown') }}
            </p>
            <div v-if="allAccounts.length > 1" class="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
              <button
                v-for="acc in allAccounts"
                :key="acc.uuid"
                type="button"
                class="cursor-pointer transition-colors"
                :class="acc.uuid === activeSessionId ? 'text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
                @click="switchAccount(acc.uuid)"
              >
                {{ acc.me?.name || acc.uuid.slice(0, 6) }}
              </button>
            </div>
            <div class="flex items-center gap-4 text-[12px] text-[var(--fg-tertiary)]">
              <button type="button" class="cursor-pointer hover:text-[var(--fg-primary)]" @click="addAccount">
                {{ t('settings.addAccount') }}
              </button>
              <button type="button" class="cursor-pointer hover:text-[var(--status-danger-fg)]" @click="logout">
                {{ t('settings.logout') }}
              </button>
            </div>
          </div>

          <p class="text-[11px] text-[var(--fg-quaternary)] font-mono">
            v{{ pkgVersion }} · {{ gitShortSha }}
          </p>
        </div>
      </aside>

      <!-- CENTER 720: Clean 64px hairline-divided setting rows (x=400..1040, NO big page title) -->
      <section class="min-h-0 flex-1 overflow-y-auto px-5 pb-20 pt-4 md:px-[40px] md:pt-[72px]">
        <div class="mx-auto max-w-[640px]">
          <!-- SECTION 1: Appearance -->
          <div v-if="activeSection === 'appearance'" class="divide-y divide-[var(--border-subtle)]">
            <div class="min-h-16 flex flex-wrap items-center justify-between gap-4 py-4">
              <div>
                <p class="text-[15px] text-[var(--fg-primary)]">
                  {{ t('appearance.mode') }}
                </p>
                <p class="mt-0.5 text-[13px] text-[var(--fg-tertiary)]">
                  {{ t('appearance.localOnly') }}
                </p>
              </div>
              <div class="flex items-center gap-5 text-[13px]">
                <button
                  v-for="m in themeModes"
                  :key="m.value"
                  type="button"
                  class="cursor-pointer transition-colors"
                  :class="colorMode === m.value ? 'text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
                  @click="setColorMode(m.value, $event)"
                >
                  {{ m.label }}
                </button>
              </div>
            </div>

            <div class="min-h-16 flex flex-wrap items-center justify-between gap-4 py-4">
              <div>
                <p class="text-[15px] text-[var(--fg-primary)]">
                  {{ t('appearance.accent') }}
                </p>
                <p class="mt-0.5 text-[13px] text-[var(--fg-tertiary)]">
                  {{ t(`appearance.accents.${accentTheme}`) }}
                </p>
              </div>
              <div class="flex items-center gap-2.5">
                <button
                  v-for="accent in ACCENT_THEMES"
                  :key="accent.id"
                  type="button"
                  class="h-6 w-6 inline-flex cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-110"
                  :class="accentTheme === accent.id ? 'ring-2 ring-offset-2 ring-[var(--fg-primary)] ring-offset-[var(--surface-panel)]' : ''"
                  :style="{ backgroundColor: isDark ? accent.swatchDark : accent.swatchLight }"
                  :title="t(`appearance.accents.${accent.id}`)"
                  @click="setAccentTheme(accent.id)"
                >
                  <span
                    v-if="accentTheme === accent.id"
                    class="i-lucide-check h-3 w-3 stroke-[2.5]"
                    :class="isDark && accent.id === 'mono' ? 'text-black' : 'text-white'"
                  />
                </button>
              </div>
            </div>

            <div class="min-h-16 flex flex-wrap items-center justify-between gap-4 py-4">
              <p class="text-[15px] text-[var(--fg-primary)]">
                {{ t('settings.language') }}
              </p>
              <div class="flex items-center gap-5 text-[13px]">
                <button
                  v-for="lang in languages"
                  :key="lang.value"
                  type="button"
                  class="cursor-pointer transition-colors"
                  :class="language === lang.value ? 'text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
                  @click="setLanguage(lang.value)"
                >
                  {{ lang.label }}
                </button>
              </div>
            </div>
          </div>

          <!-- SECTION 2: Models -->
          <div v-else-if="activeSection === 'models'">
            <p v-if="isConfigLoading && !isConfigLoaded" class="py-8 text-[13px] text-[var(--fg-tertiary)]">
              {{ t('settings.loadingSettings') }}
            </p>
            <div v-else-if="accountSettings" class="space-y-12">
              <!-- Embedding -->
              <div class="divide-y divide-[var(--border-subtle)]">
                <p class="pb-3 text-[12px] text-[var(--fg-tertiary)]">
                  {{ t('settings.embedding') }}
                </p>
                <div class="h-16 flex items-center justify-between gap-6">
                  <span class="text-[15px] text-[var(--fg-primary)]">{{ t('settings.model') }}</span>
                  <input v-model="accountSettings.embedding.model" type="text" placeholder="text-embedding-3-small" class="w-64 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[14px] text-[var(--fg-primary)] outline-none focus:border-[var(--fg-primary)]">
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <span class="text-[15px] text-[var(--fg-primary)]">{{ t('settings.dimension') }}</span>
                  <div class="flex items-center gap-4 text-[13px] tabular-nums">
                    <button
                      v-for="dim in embeddingDimensions"
                      :key="dim"
                      type="button"
                      class="cursor-pointer transition-colors"
                      :class="accountSettings.embedding.dimension === dim ? 'text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
                      @click="accountSettings.embedding.dimension = dim"
                    >
                      {{ dim }}
                    </button>
                  </div>
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <span class="text-[15px] text-[var(--fg-primary)]">{{ t('settings.apiBaseUrl') }}</span>
                  <input v-model="accountSettings.embedding.apiBase" type="text" placeholder="https://api.openai.com/v1" class="w-72 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[14px] text-[var(--fg-primary)] outline-none focus:border-[var(--fg-primary)]">
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <span class="text-[15px] text-[var(--fg-primary)]">{{ t('settings.apiKey') }}</span>
                  <input v-model="accountSettings.embedding.apiKey" type="password" placeholder="sk-..." class="w-64 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[14px] text-[var(--fg-primary)] outline-none focus:border-[var(--fg-primary)]">
                </div>
              </div>

              <!-- LLM -->
              <div class="divide-y divide-[var(--border-subtle)]">
                <p class="pb-3 text-[12px] text-[var(--fg-tertiary)]">
                  {{ t('settings.llm') }}
                </p>
                <div class="h-16 flex items-center justify-between gap-6">
                  <span class="text-[15px] text-[var(--fg-primary)]">{{ t('settings.llmModel') }}</span>
                  <input v-model="accountSettings.llm.model" type="text" placeholder="gpt-4o-mini" class="w-64 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[14px] text-[var(--fg-primary)] outline-none focus:border-[var(--fg-primary)]">
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <span class="text-[15px] text-[var(--fg-primary)]">{{ t('settings.apiBaseUrl') }}</span>
                  <input v-model="accountSettings.llm.apiBase" type="text" placeholder="https://api.openai.com/v1" class="w-72 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[14px] text-[var(--fg-primary)] outline-none focus:border-[var(--fg-primary)]">
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <span class="text-[15px] text-[var(--fg-primary)]">{{ t('settings.apiKey') }}</span>
                  <input v-model="accountSettings.llm.apiKey" type="password" placeholder="sk-..." class="w-64 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[14px] text-[var(--fg-primary)] outline-none focus:border-[var(--fg-primary)]">
                </div>
              </div>

              <!-- Vision LLM & Firecrawl -->
              <div class="divide-y divide-[var(--border-subtle)]">
                <p class="pb-3 text-[12px] text-[var(--fg-tertiary)]">
                  {{ t('settings.visionLLM') }} · {{ t('settings.firecrawl') }}
                </p>
                <div class="h-16 flex items-center justify-between gap-6">
                  <span class="text-[15px] text-[var(--fg-primary)]">{{ t('settings.model') }}</span>
                  <input v-model="accountSettings.visionLLM.model" type="text" placeholder="qwen-vl-max" class="w-64 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[14px] text-[var(--fg-primary)] outline-none focus:border-[var(--fg-primary)]">
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <span class="text-[15px] text-[var(--fg-primary)]">{{ t('settings.visionLLM') }} {{ t('settings.apiKey') }}</span>
                  <input v-model="accountSettings.visionLLM.apiKey" type="password" placeholder="sk-..." class="w-64 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[14px] text-[var(--fg-primary)] outline-none focus:border-[var(--fg-primary)]">
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <span class="text-[15px] text-[var(--fg-primary)]">{{ t('settings.firecrawl') }} {{ t('settings.apiKey') }}</span>
                  <input v-model="accountSettings.firecrawl.apiKey" type="password" placeholder="fc-..." class="w-64 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[14px] text-[var(--fg-primary)] outline-none focus:border-[var(--fg-primary)]">
                </div>
              </div>
            </div>
          </div>

          <!-- SECTION 3: Messages (separated from Capabilities to halve visual density) -->
          <div v-else-if="activeSection === 'messages' && accountSettings" class="divide-y divide-[var(--border-subtle)]">
            <div class="min-h-16 flex items-center justify-between gap-6 py-4">
              <div>
                <p class="text-[15px] text-[var(--fg-primary)]">
                  {{ t('settings.receiveAll') }}
                </p>
                <p class="mt-0.5 text-[13px] text-[var(--fg-tertiary)]">
                  {{ t('settings.receiveMessagesDescription') }}
                </p>
              </div>
              <Switch
                :checked="messageProcessing.receiveMessages.receiveAll"
                @update:checked="messageProcessing.receiveMessages.receiveAll = $event"
              />
            </div>

            <div class="min-h-16 flex items-center justify-between gap-6 py-4">
              <div>
                <p class="text-[15px] text-[var(--fg-primary)]">
                  {{ t('settings.receiveMessagesDownloadMedia') }}
                </p>
                <p class="mt-0.5 text-[13px] text-[var(--fg-tertiary)]">
                  Automatically download incoming media files
                </p>
              </div>
              <Switch
                :checked="messageProcessing.receiveMessages.downloadMedia"
                @update:checked="messageProcessing.receiveMessages.downloadMedia = $event"
              />
            </div>

            <div class="min-h-16 flex items-center justify-between gap-6 py-4">
              <div>
                <p class="text-[15px] text-[var(--fg-primary)]">
                  {{ t('sync.syncMedia') }}
                </p>
                <p class="mt-0.5 text-[13px] text-[var(--fg-tertiary)]">
                  {{ t('sync.syncMediaDescription') }}
                </p>
              </div>
              <Switch v-model:checked="messageProcessing.defaults.syncMedia" />
            </div>

            <div v-if="messageProcessing.defaults.syncMedia" class="h-16 flex items-center justify-between gap-6">
              <span class="text-[15px] text-[var(--fg-primary)]">{{ t('sync.maxMediaSize') }}</span>
              <div class="flex items-center gap-2">
                <input
                  v-model.number="messageProcessing.defaults.maxMediaSize"
                  type="number"
                  min="0"
                  class="w-20 border-b border-[var(--border-subtle)] bg-transparent pb-0.5 text-right text-[15px] text-[var(--fg-primary)] tabular-nums outline-none focus:border-[var(--fg-primary)]"
                >
                <span class="text-[13px] text-[var(--fg-tertiary)]">MB</span>
              </div>
            </div>
          </div>

          <!-- SECTION 4: Capabilities (zero inline expansion! Scope editor lives in Right 360 Margin) -->
          <div v-else-if="activeSection === 'capabilities' && accountSettings" class="divide-y divide-[var(--border-subtle)]">
            <div
              v-for="cap in capabilityDefinitions"
              :key="cap.key"
              class="flex flex-col cursor-pointer gap-3 px-4 py-4 transition-colors -mx-4 sm:flex-row sm:items-center sm:justify-between"
              :class="selectedCapabilityKey === cap.key ? 'bg-[var(--surface-subtle)]' : 'hover:bg-[var(--surface-subtle)]/50'"
              @click="selectedCapabilityKey = cap.key"
            >
              <div class="min-w-0 flex-1">
                <p class="text-[15px] text-[var(--fg-primary)]">
                  {{ t(`settings.resolvers.${cap.key}`) }}
                </p>
                <p class="mt-0.5 text-[13px] text-[var(--fg-tertiary)] leading-[19px]">
                  {{ t(`settings.resolvers.${cap.key}Description`) }}
                </p>
                <p
                  v-if="getPolicySummary(cap.key)"
                  class="mt-1 text-[12px] text-[var(--fg-secondary)]"
                >
                  {{ getPolicySummary(cap.key) }}
                </p>
              </div>

              <!-- 4 plain text mode words (zero boxed Segmented chrome) -->
              <div class="flex shrink-0 items-center gap-4 text-[13px]" @click.stop>
                <button
                  v-for="m in capabilityModes"
                  :key="m"
                  type="button"
                  class="cursor-pointer transition-colors"
                  :class="getCapabilityPolicy(cap.key).mode === m
                    ? 'text-[var(--fg-primary)] font-medium'
                    : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
                  @click="setCapabilityMode(cap.key, m)"
                >
                  {{ t(`settings.capabilities.mode.${m}`) }}
                </button>
              </div>
            </div>
          </div>

          <!-- SECTION 5: Authorized Apps -->
          <div v-else-if="activeSection === 'apps'">
            <AuthorizedAppsCard />
          </div>

          <!-- Mobile-only Account, Switch Account, Logout & Build Version -->
          <div class="mt-12 border-t border-[var(--border-subtle)] pt-6 space-y-3 md:hidden">
            <p class="truncate text-[14px] text-[var(--fg-primary)] font-medium">
              {{ activeSession?.me?.name || t('common.unknown') }}
            </p>
            <div v-if="allAccounts.length > 1" class="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
              <button
                v-for="acc in allAccounts"
                :key="acc.uuid"
                type="button"
                class="cursor-pointer transition-colors"
                :class="acc.uuid === activeSessionId ? 'text-[var(--fg-primary)] font-medium' : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
                @click="switchAccount(acc.uuid)"
              >
                {{ acc.me?.name || acc.uuid.slice(0, 6) }}
              </button>
            </div>
            <div class="flex items-center gap-5 text-[13px] text-[var(--fg-tertiary)]">
              <button type="button" class="cursor-pointer hover:text-[var(--fg-primary)]" @click="addAccount">
                {{ t('settings.addAccount') }}
              </button>
              <button type="button" class="cursor-pointer hover:text-[var(--status-danger-fg)]" @click="logout">
                {{ t('settings.logout') }}
              </button>
            </div>
            <p class="text-[11px] text-[var(--fg-quaternary)] font-mono">
              v{{ pkgVersion }} · {{ gitShortSha }}
            </p>
          </div>
        </div>
      </section>

      <!-- RIGHT 360: Margin Column (NO border, text from x=1120: Contextual Save + Capability Scope Editor) -->
      <aside class="min-h-0 flex-col overflow-y-auto px-5 pb-12 pt-4 xl:flex xl:pl-[40px] xl:pr-8 xl:pt-[22px]">
        <!-- Contextual Save / Discard (ONLY shown when dirty!) -->
        <div
          v-if="isDirty"
          class="mb-10 flex items-center gap-4"
        >
          <span class="text-[13px] text-[var(--fg-secondary)]">
            {{ t('home.unsavedChanges') }}
          </span>
          <button
            type="button"
            :disabled="isConfigSaving"
            class="h-8 cursor-pointer rounded-[8px] bg-[var(--accent-solid)] px-3.5 text-[13px] text-[var(--accent-fg)] font-medium transition-opacity disabled:opacity-40 hover:opacity-90"
            @click="updateConfig"
          >
            {{ t('settings.save') }}
          </button>
          <button
            type="button"
            class="cursor-pointer text-[13px] text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)]"
            @click="discardChanges"
          >
            {{ t('home.discard') }}
          </button>
        </div>

        <!-- Capability Scope Margin Editor (plain clickable words, no capsules, Enter adds chat) -->
        <div v-if="showScopeMarginEditor" class="space-y-7" :class="isDirty ? '' : 'xl:pt-[50px]'">
          <div>
            <p class="text-[15px] text-[var(--fg-primary)] font-medium">
              {{ t(`settings.resolvers.${selectedCapabilityKey}`) }}
            </p>
            <p class="mt-0.5 text-[12px] text-[var(--fg-tertiary)]">
              {{ t(`settings.capabilities.mode.${activeCapabilityPolicy.mode}`) }}
            </p>
          </div>

          <!-- Chat Types (plain text toggles) -->
          <div class="space-y-2">
            <p class="text-[12px] text-[var(--fg-tertiary)]">
              {{ t('settings.capabilities.chatTypes') }}
            </p>
            <div class="flex flex-wrap gap-x-4 gap-y-2 text-[13px]">
              <button
                v-for="chatType in chatTypeOptions"
                :key="chatType"
                type="button"
                class="cursor-pointer transition-colors"
                :class="activeCapabilityPolicy.chatTypes.includes(chatType)
                  ? 'text-[var(--fg-primary)] font-medium'
                  : 'text-[var(--fg-quaternary)] hover:text-[var(--fg-secondary)]'"
                @click="toggleCapabilityChatType(chatType)"
              >
                {{ chatType }}
              </button>
            </div>
          </div>

          <!-- Folders (plain text toggles) -->
          <div v-if="folders.length > 0" class="space-y-2">
            <p class="text-[12px] text-[var(--fg-tertiary)]">
              {{ t('settings.capabilities.folders') }}
            </p>
            <div class="flex flex-wrap gap-x-4 gap-y-2 text-[13px]">
              <button
                v-for="folder in folders"
                :key="folder.id"
                type="button"
                class="cursor-pointer transition-colors"
                :class="activeCapabilityPolicy.folderIds.includes(folder.id)
                  ? 'text-[var(--fg-primary)] font-medium'
                  : 'text-[var(--fg-quaternary)] hover:text-[var(--fg-secondary)]'"
                @click="toggleCapabilityFolder(folder.id)"
              >
                {{ folder.title }}
              </button>
            </div>
          </div>

          <!-- Specific Chats (plain text list + underline input, Enter adds directly) -->
          <div class="space-y-2.5">
            <p class="text-[12px] text-[var(--fg-tertiary)]">
              {{ t('settings.capabilities.chats') }}
            </p>

            <div v-if="activeCapabilityPolicy.chatIds.length > 0" class="space-y-1.5">
              <div
                v-for="cid in activeCapabilityPolicy.chatIds"
                :key="cid"
                class="group flex items-center justify-between gap-2 text-[13px] text-[var(--fg-primary)]"
              >
                <span class="truncate">{{ getChatLabel(cid) }}</span>
                <button
                  type="button"
                  class="cursor-pointer text-[var(--fg-quaternary)] opacity-60 transition-opacity hover:text-[var(--status-danger-fg)] group-hover:opacity-100"
                  @click="removeCapabilityChatId(cid)"
                >
                  ×
                </button>
              </div>
            </div>

            <input
              v-model="chatSearchQuery"
              type="text"
              :placeholder="t('settings.capabilities.chatSearchPlaceholder')"
              class="w-full border-b border-[var(--border-subtle)] bg-transparent pb-1.5 text-[13px] text-[var(--fg-primary)] outline-none focus:border-[var(--fg-primary)] placeholder:text-[var(--fg-quaternary)]"
              @keydown.enter.prevent="addCapabilityChatId(chatSearchQuery)"
            >

            <div v-if="filteredScopeChats.length > 0" class="pt-1 space-y-1">
              <button
                v-for="chat in filteredScopeChats"
                :key="chat.id"
                type="button"
                class="block w-full cursor-pointer truncate py-1 text-left text-[13px] text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
                @click="addCapabilityChatId(String(chat.id))"
              >
                {{ chat.name }}
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
