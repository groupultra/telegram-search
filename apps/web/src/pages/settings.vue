<script setup lang="ts">
import type { CapabilityMode, CapabilityPolicy, ChatTypeScope, LLMProviderKey } from '@tg-search/core'

import { useAccountStore, useBridge, useChatStore, useSessionStore, useSettingsStore } from '@tg-search/client'
import { CoreEventType, createDefaultCapabilitiesConfig, detectProviderFromApiBase, LLM_PROVIDER_KEYS, LLM_PROVIDERS } from '@tg-search/core'
import { abbreviatedSha as gitShortSha } from '~build/git'
import { version as pkgVersion } from '~build/package'
import { storeToRefs } from 'pinia'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import AuthorizedAppsCard from '../components/auth/AuthorizedAppsCard.vue'

import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Checkbox } from '../components/ui/Checkbox'
import { Input } from '../components/ui/Input'
import { Label } from '../components/ui/Label'
import { Segmented } from '../components/ui/Segmented'
import { Separator } from '../components/ui/Separator'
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

type ProviderChoice = LLMProviderKey | 'custom'
const preferCustomProvider = ref(false)
const selectedProvider = computed<ProviderChoice>(() =>
  preferCustomProvider.value ? 'custom' : detectProviderFromApiBase(accountSettings.value?.llm.apiBase ?? '') ?? 'custom',
)
const selectedPreset = computed(() => selectedProvider.value === 'custom' ? undefined : LLM_PROVIDERS[selectedProvider.value])
const providerOptions = computed(() => [
  ...LLM_PROVIDER_KEYS.map(value => ({ value, label: LLM_PROVIDERS[value].label })),
  { value: 'custom' as const, label: t('settings.customProvider') },
])

function selectProvider(key: ProviderChoice) {
  if (!accountSettings.value || selectedProvider.value === key)
    return
  preferCustomProvider.value = key === 'custom'
  if (key !== 'custom') {
    const preset = LLM_PROVIDERS[key]
    accountSettings.value.llm.apiBase = preset.apiBase
    accountSettings.value.llm.model = preset.defaultModel
  }
}

watch(activeSessionId, () => {
  preferCustomProvider.value = false
})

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

const capabilityModeOptions = computed(() =>
  capabilityModes.map(m => ({
    value: m,
    label: t(`settings.capabilities.mode.${m}`),
  })),
)

const embeddingDimensionOptions = embeddingDimensions.map(dim => ({
  value: dim,
  label: String(dim),
}))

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
  <!-- Three regions on the open canvas: section index, one glass settings sheet, contextual side column -->
  <div class="h-full w-full overflow-hidden">
    <div class="grid grid-cols-1 mx-auto h-full max-w-[1680px] overflow-hidden md:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_320px] md:gap-5 md:px-5 md:pb-5">
      <!-- LEFT: section index + account & version anchored at the bottom -->
      <aside class="flex flex-col overflow-hidden">
        <!-- Section index (horizontal on mobile, clean shadcn sidebar nav on desktop) -->
        <div class="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto px-4 py-2.5 md:flex-1 md:flex-col md:items-stretch md:gap-1 md:px-0 md:pt-1">
          <Button
            v-for="item in sections"
            :key="item.id"
            type="button"
            :variant="activeSection === item.id ? 'secondary' : 'ghost'"
            size="sm"
            class="h-9 shrink-0 justify-start px-4 text-[13.5px]"
            @click="activeSection = item.id"
          >
            {{ item.label }}
          </Button>
        </div>

        <!-- Account & Build Version quietly anchored at bottom of Left 360 (desktop) -->
        <div class="mt-auto shrink-0 px-4 pb-2 pt-4 hidden md:block space-y-3">
          <Separator />
          <div class="pt-1 space-y-2">
            <p class="truncate text-[13px] text-[var(--fg-primary)] font-medium">
              {{ activeSession?.me?.name || t('common.unknown') }}
            </p>
            <div v-if="allAccounts.length > 1" class="flex flex-wrap gap-1.5">
              <Button
                v-for="acc in allAccounts"
                :key="acc.uuid"
                type="button"
                :variant="acc.uuid === activeSessionId ? 'secondary' : 'ghost'"
                size="sm"
                class="h-6.5 px-2 text-[11.5px]"
                @click="switchAccount(acc.uuid)"
              >
                {{ acc.me?.name || acc.uuid.slice(0, 6) }}
              </Button>
            </div>
            <div class="flex items-center gap-1.5 -ml-2">
              <Button type="button" variant="ghost" size="sm" class="h-7 px-2 text-[12px]" @click="addAccount">
                {{ t('settings.addAccount') }}
              </Button>
              <Button type="button" variant="ghost" size="sm" class="h-7 px-2 text-[12px] hover:text-[var(--status-danger-fg)]" @click="logout">
                {{ t('settings.logout') }}
              </Button>
            </div>
          </div>

          <p class="text-[11px] text-[var(--fg-quaternary)] font-mono">
            v{{ pkgVersion }} · {{ gitShortSha }}
          </p>
        </div>
      </aside>

      <!-- CENTER: hairline-divided setting rows on one glass sheet -->
      <section class="sheet-md no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-20 pt-4 md:px-10 md:pt-8">
        <div class="mx-auto max-w-[640px]">
          <!-- SECTION 1: Appearance -->
          <div v-if="activeSection === 'appearance'" class="divide-y divide-[var(--border-subtle)]">
            <div class="min-h-16 flex flex-wrap items-center justify-between gap-4 py-4">
              <div>
                <p class="text-[14.5px] text-[var(--fg-primary)] font-medium">
                  {{ t('appearance.mode') }}
                </p>
                <p class="mt-0.5 text-[12.5px] text-[var(--fg-tertiary)]">
                  {{ t('appearance.localOnly') }}
                </p>
              </div>
              <Segmented
                :model-value="colorMode"
                :options="themeModes"
                size="sm"
                @select="(val, evt) => setColorMode(val, evt)"
              />
            </div>

            <div class="min-h-16 flex flex-wrap items-center justify-between gap-4 py-4">
              <div>
                <p class="text-[14.5px] text-[var(--fg-primary)] font-medium">
                  {{ t('appearance.accent') }}
                </p>
                <p class="mt-0.5 text-[12.5px] text-[var(--fg-tertiary)]">
                  {{ t(`appearance.accents.${accentTheme}`) }}
                </p>
              </div>
              <div class="flex items-center gap-2.5">
                <button
                  v-for="accent in ACCENT_THEMES"
                  :key="accent.id"
                  type="button"
                  class="h-6 w-6 inline-flex cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-110"
                  :class="accentTheme === accent.id ? 'ring-2 ring-offset-2 ring-[var(--fg-primary)] ring-offset-[var(--surface-canvas)]' : ''"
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
              <p class="text-[14.5px] text-[var(--fg-primary)] font-medium">
                {{ t('settings.language') }}
              </p>
              <Segmented
                :model-value="language"
                :options="languages"
                size="sm"
                @update:model-value="v => setLanguage(String(v))"
              />
            </div>
          </div>

          <!-- SECTION 2: Models -->
          <div v-else-if="activeSection === 'models'">
            <p v-if="isConfigLoading && !isConfigLoaded" class="py-8 text-[13px] text-[var(--fg-tertiary)]">
              {{ t('settings.loadingSettings') }}
            </p>
            <div v-else-if="accountSettings" class="space-y-10">
              <!-- Embedding -->
              <div class="divide-y divide-[var(--border-subtle)]">
                <p class="pb-3 text-[12px] text-[var(--fg-tertiary)] font-medium">
                  {{ t('settings.embedding') }}
                </p>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label class="text-[14px] font-normal">{{ t('settings.model') }}</Label>
                  <Input v-model="accountSettings.embedding.model" type="text" size="sm" placeholder="text-embedding-3-small" class="w-64" />
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label class="text-[14px] font-normal">{{ t('settings.dimension') }}</Label>
                  <Segmented
                    :model-value="accountSettings.embedding.dimension"
                    :options="embeddingDimensionOptions"
                    size="sm"
                    @update:model-value="v => accountSettings!.embedding.dimension = Number(v)"
                  />
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label class="text-[14px] font-normal">{{ t('settings.apiBaseUrl') }}</Label>
                  <Input v-model="accountSettings.embedding.apiBase" type="text" size="sm" placeholder="https://api.openai.com/v1" class="w-72" />
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label class="text-[14px] font-normal">{{ t('settings.apiKey') }}</Label>
                  <Input v-model="accountSettings.embedding.apiKey" type="password" size="sm" placeholder="sk-..." class="w-64" />
                </div>
              </div>

              <!-- LLM -->
              <div class="divide-y divide-[var(--border-subtle)]">
                <p class="pb-3 text-[12px] text-[var(--fg-tertiary)] font-medium">
                  {{ t('settings.llm') }}
                </p>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label class="text-[14px] font-normal">{{ t('settings.llmProvider') }}</Label>
                  <Segmented :model-value="selectedProvider" :options="providerOptions" size="sm" @update:model-value="selectProvider" />
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label for="llm-model" class="text-[14px] font-normal">{{ t('settings.llmModel') }}</Label>
                  <Input id="llm-model" v-model="accountSettings.llm.model" list="llm-model-options" type="text" size="sm" :placeholder="selectedPreset?.defaultModel" class="w-64" />
                  <datalist id="llm-model-options">
                    <option v-for="model in selectedPreset?.models" :key="model" :value="model" />
                  </datalist>
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label class="text-[14px] font-normal">{{ t('settings.apiBaseUrl') }}</Label>
                  <Input v-model="accountSettings.llm.apiBase" type="text" size="sm" :placeholder="selectedPreset?.apiBase" class="w-72" />
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label class="text-[14px] font-normal">{{ t('settings.apiKey') }}</Label>
                  <Input v-model="accountSettings.llm.apiKey" type="password" size="sm" placeholder="sk-..." class="w-64" />
                </div>
              </div>

              <!-- Vision LLM & Firecrawl -->
              <div class="divide-y divide-[var(--border-subtle)]">
                <p class="pb-3 text-[12px] text-[var(--fg-tertiary)] font-medium">
                  {{ t('settings.visionLLM') }} · {{ t('settings.firecrawl') }}
                </p>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label class="text-[14px] font-normal">{{ t('settings.model') }}</Label>
                  <Input v-model="accountSettings.visionLLM.model" type="text" size="sm" placeholder="qwen-vl-max" class="w-64" />
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label class="text-[14px] font-normal">{{ t('settings.visionLLM') }} {{ t('settings.apiKey') }}</Label>
                  <Input v-model="accountSettings.visionLLM.apiKey" type="password" size="sm" placeholder="sk-..." class="w-64" />
                </div>
                <div class="h-16 flex items-center justify-between gap-6">
                  <Label class="text-[14px] font-normal">{{ t('settings.firecrawl') }} {{ t('settings.apiKey') }}</Label>
                  <Input v-model="accountSettings.firecrawl.apiKey" type="password" size="sm" placeholder="fc-..." class="w-64" />
                </div>
              </div>
            </div>
          </div>

          <!-- SECTION 3: Messages -->
          <div v-else-if="activeSection === 'messages' && accountSettings" class="divide-y divide-[var(--border-subtle)]">
            <div class="min-h-16 flex items-center justify-between gap-6 py-4">
              <div>
                <p class="text-[14.5px] text-[var(--fg-primary)] font-medium">
                  {{ t('settings.receiveAll') }}
                </p>
                <p class="mt-0.5 text-[12.5px] text-[var(--fg-tertiary)]">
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
                <p class="text-[14.5px] text-[var(--fg-primary)] font-medium">
                  {{ t('settings.receiveMessagesDownloadMedia') }}
                </p>
                <p class="mt-0.5 text-[12.5px] text-[var(--fg-tertiary)]">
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
                <p class="text-[14.5px] text-[var(--fg-primary)] font-medium">
                  {{ t('sync.syncMedia') }}
                </p>
                <p class="mt-0.5 text-[12.5px] text-[var(--fg-tertiary)]">
                  {{ t('sync.syncMediaDescription') }}
                </p>
              </div>
              <Switch v-model:checked="messageProcessing.defaults.syncMedia" />
            </div>

            <div v-if="messageProcessing.defaults.syncMedia" class="h-16 flex items-center justify-between gap-6">
              <Label class="text-[14px] font-normal">{{ t('sync.maxMediaSize') }}</Label>
              <div class="flex items-center gap-2">
                <Input
                  v-model.number="messageProcessing.defaults.maxMediaSize"
                  type="number"
                  size="sm"
                  min="0"
                  class="w-24 text-right tabular-nums"
                />
                <span class="text-[13px] text-[var(--fg-tertiary)]">MB</span>
              </div>
            </div>
          </div>

          <!-- SECTION 4: Capabilities (zero inline expansion! Scope editor lives in Right 360 Margin) -->
          <div v-else-if="activeSection === 'capabilities' && accountSettings" class="divide-y divide-[var(--border-subtle)]">
            <div
              v-for="cap in capabilityDefinitions"
              :key="cap.key"
              class="flex flex-col cursor-pointer gap-3 rounded-[8px] px-4 py-4 transition-colors -mx-4 sm:flex-row sm:items-center sm:justify-between"
              :class="selectedCapabilityKey === cap.key ? 'bg-[var(--surface-subtle)]' : 'hover:bg-[var(--surface-hover)]'"
              @click="selectedCapabilityKey = cap.key"
            >
              <div class="min-w-0 flex-1">
                <p class="text-[14.5px] text-[var(--fg-primary)] font-medium">
                  {{ t(`settings.resolvers.${cap.key}`) }}
                </p>
                <p class="mt-0.5 text-[12.5px] text-[var(--fg-tertiary)] leading-[19px]">
                  {{ t(`settings.resolvers.${cap.key}Description`) }}
                </p>
                <p
                  v-if="getPolicySummary(cap.key)"
                  class="mt-1 text-[12px] text-[var(--fg-secondary)]"
                >
                  {{ getPolicySummary(cap.key) }}
                </p>
              </div>

              <!-- Standard shadcn Segmented control -->
              <div class="shrink-0" @click.stop>
                <Segmented
                  :model-value="getCapabilityPolicy(cap.key).mode"
                  :options="capabilityModeOptions"
                  size="sm"
                  @update:model-value="v => setCapabilityMode(cap.key, v as CapabilityMode)"
                />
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
            <div v-if="allAccounts.length > 1" class="flex flex-wrap gap-1.5">
              <Button
                v-for="acc in allAccounts"
                :key="acc.uuid"
                type="button"
                :variant="acc.uuid === activeSessionId ? 'secondary' : 'outline'"
                size="sm"
                @click="switchAccount(acc.uuid)"
              >
                {{ acc.me?.name || acc.uuid.slice(0, 6) }}
              </Button>
            </div>
            <div class="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" @click="addAccount">
                {{ t('settings.addAccount') }}
              </Button>
              <Button type="button" variant="ghost" size="sm" class="text-[var(--status-danger-fg)]" @click="logout">
                {{ t('settings.logout') }}
              </Button>
            </div>
            <p class="text-[11px] text-[var(--fg-quaternary)] font-mono">
              v{{ pkgVersion }} · {{ gitShortSha }}
            </p>
          </div>
        </div>
      </section>

      <!-- RIGHT 360: Warm linen Margin Column (Contextual Save + shadcn Capability Scope Editor) -->
      <aside class="no-scrollbar min-h-0 flex-col overflow-y-auto px-5 pb-12 pt-4 xl:flex xl:px-1.5 xl:pt-1.5">
        <!-- Contextual Save / Discard (ONLY shown when dirty!) -->
        <div
          v-if="isDirty"
          class="mb-8 flex items-center gap-2.5"
        >
          <span class="mr-auto text-[13px] text-[var(--fg-secondary)]">
            {{ t('home.unsavedChanges') }}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            :disabled="isConfigSaving"
            @click="discardChanges"
          >
            {{ t('home.discard') }}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            :loading="isConfigSaving"
            @click="updateConfig"
          >
            {{ t('settings.save') }}
          </Button>
        </div>

        <!-- Capability Scope Margin Editor (shadcn Checkbox + Badge + Input) -->
        <div v-if="showScopeMarginEditor" class="space-y-6" :class="isDirty ? '' : 'xl:pt-[50px]'">
          <div>
            <p class="text-[15px] text-[var(--fg-primary)] font-medium">
              {{ t(`settings.resolvers.${selectedCapabilityKey}`) }}
            </p>
            <p class="mt-0.5 text-[12px] text-[var(--fg-tertiary)]">
              {{ t(`settings.capabilities.mode.${activeCapabilityPolicy.mode}`) }}
            </p>
          </div>

          <Separator />

          <!-- Chat Types (shadcn Checkbox) -->
          <div class="space-y-2.5">
            <p class="text-[12px] text-[var(--fg-tertiary)] font-medium">
              {{ t('settings.capabilities.chatTypes') }}
            </p>
            <div class="grid grid-cols-2 gap-2.5">
              <label
                v-for="chatType in chatTypeOptions"
                :key="chatType"
                class="flex cursor-pointer items-center gap-2 text-[13px] text-[var(--fg-primary)]"
              >
                <Checkbox
                  :model-value="activeCapabilityPolicy.chatTypes.includes(chatType)"
                  @update:model-value="() => toggleCapabilityChatType(chatType)"
                />
                <span>{{ chatType }}</span>
              </label>
            </div>
          </div>

          <!-- Folders (shadcn Checkbox) -->
          <div v-if="folders.length > 0" class="space-y-2.5">
            <p class="text-[12px] text-[var(--fg-tertiary)] font-medium">
              {{ t('settings.capabilities.folders') }}
            </p>
            <div class="flex flex-col gap-2">
              <label
                v-for="folder in folders"
                :key="folder.id"
                class="flex cursor-pointer items-center gap-2 text-[13px] text-[var(--fg-primary)]"
              >
                <Checkbox
                  :model-value="activeCapabilityPolicy.folderIds.includes(folder.id)"
                  @update:model-value="() => toggleCapabilityFolder(folder.id)"
                />
                <span class="truncate">{{ folder.title }}</span>
              </label>
            </div>
          </div>

          <!-- Specific Chats (shadcn Badge chips + shadcn Input) -->
          <div class="space-y-2.5">
            <p class="text-[12px] text-[var(--fg-tertiary)] font-medium">
              {{ t('settings.capabilities.chats') }}
            </p>

            <div v-if="activeCapabilityPolicy.chatIds.length > 0" class="flex flex-wrap gap-1.5">
              <Badge
                v-for="cid in activeCapabilityPolicy.chatIds"
                :key="cid"
                variant="secondary"
                class="h-6 max-w-full gap-1 pl-2 pr-1 text-[12px]"
              >
                <span class="truncate">{{ getChatLabel(cid) }}</span>
                <button
                  type="button"
                  class="h-4 w-4 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[4px] text-[var(--fg-tertiary)] hover:bg-[var(--surface-muted)] hover:text-[var(--fg-primary)]"
                  @click="removeCapabilityChatId(cid)"
                >
                  <span class="i-lucide-x h-3 w-3" />
                </button>
              </Badge>
            </div>

            <Input
              v-model="chatSearchQuery"
              type="text"
              size="sm"
              :placeholder="t('settings.capabilities.chatSearchPlaceholder')"
              @keydown.enter.prevent="addCapabilityChatId(chatSearchQuery)"
            />

            <div v-if="filteredScopeChats.length > 0" class="pt-1 space-y-0.5">
              <Button
                v-for="chat in filteredScopeChats"
                :key="chat.id"
                type="button"
                variant="ghost"
                size="sm"
                class="w-full justify-start truncate"
                @click="addCapabilityChatId(String(chat.id))"
              >
                {{ chat.name }}
              </Button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  </div>
</template>
