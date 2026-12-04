<script setup lang="ts">
import type { CapabilityMode, CapabilityPolicy, ChatTypeScope } from '@tg-search/core'

import { useAccountStore, useBridge, useChatStore } from '@tg-search/client'
import { CoreEventType, createDefaultCapabilitiesConfig } from '@tg-search/core'
import { abbreviatedSha as gitShortSha } from '~build/git'
import { version as pkgVersion } from '~build/package'
import { storeToRefs } from 'pinia'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'

import AppearanceControls from '../components/appearance/AppearanceControls.vue'
import AuthorizedAppsCard from '../components/auth/AuthorizedAppsCard.vue'
import MinimalNav from '../components/layout/MinimalNav.vue'

import { Button } from '../components/ui/Button'
import { Empty } from '../components/ui/Empty'
import { FormField } from '../components/ui/FormField'
import { Input } from '../components/ui/Input'
import { Segmented } from '../components/ui/Segmented'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/Select'
import { Switch } from '../components/ui/Switch'
import { useServerAuthStore } from '../stores/server-auth'
import {
  buildDefaultMessageProcessing,
  createAccountSettingsSavePayload,
  ensureAccountSettingsDefaults,
  isMatchingAccountSettingsResponse,
} from '../utils/account-settings'

const { t } = useI18n()

const bridge = useBridge()
const accountStore = useAccountStore()
const chatStore = useChatStore()
const serverAuthStore = useServerAuthStore()
const { accountSettings, hasFetchedSettings, isReady } = storeToRefs(accountStore)
const { chats, folders } = storeToRefs(chatStore)
const { status: serverAuthStatus } = storeToRefs(serverAuthStore)

const isConfigLoaded = ref(false)
const isConfigLoading = ref(false)
const isConfigSaving = ref(false)
const hasConfigLoadFailed = ref(false)

type SettingsTabId = 'appearance' | 'models' | 'processing' | 'apps'
const activeTab = ref<SettingsTabId>('appearance')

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

const capabilityModeOptions = computed<{ value: CapabilityMode, label: string }[]>(() => [
  { value: 'off', label: t('settings.capabilities.mode.off') },
  { value: 'all', label: t('settings.capabilities.mode.all') },
  { value: 'allowlist', label: t('settings.capabilities.mode.allowlist') },
  { value: 'denylist', label: t('settings.capabilities.mode.denylist') },
])

const chatTypeOptions: ChatTypeScope[] = ['user', 'group', 'supergroup', 'channel', 'bot']
const chatSearchQueries = ref<Record<string, string>>({})

const embeddingDimensionOptions = [
  { value: '1536', label: '1536' },
  { value: '1024', label: '1024' },
  { value: '768', label: '768' },
]

const tabs = computed<{ id: SettingsTabId, label: string }[]>(() => {
  const list: { id: SettingsTabId, label: string }[] = [
    { id: 'appearance', label: t('nav.settingsNav.appearance') },
    { id: 'models', label: t('nav.settingsNav.models') },
    { id: 'processing', label: t('nav.settingsNav.processing') },
  ]
  if (serverAuthStatus.value !== 'disabled') {
    list.push({ id: 'apps', label: t('nav.settingsNav.apps') })
  }
  return list
})

function waitForFetchedSettings(timeout = CONFIG_FETCH_TIMEOUT_MS) {
  if (hasFetchedSettings.value && accountSettings.value) {
    return Promise.resolve(accountSettings.value)
  }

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
  }
  catch {
    isConfigLoaded.value = false
    hasConfigLoadFailed.value = true
    toast.error(t('settings.loadingSettingsFailed'))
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

const embeddingDimensionString = computed({
  get: () => String(accountSettings.value?.embedding?.dimension ?? 1536),
  set: (v: string) => {
    if (accountSettings.value?.embedding) {
      accountSettings.value.embedding.dimension = Number(v)
    }
  },
})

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
}

function toggleCapabilityChatType(capabilityKey: string, chatType: ChatTypeScope) {
  const policy = ensureCapabilityPolicy(capabilityKey)
  const idx = policy.chatTypes.indexOf(chatType)
  if (idx >= 0)
    policy.chatTypes.splice(idx, 1)
  else
    policy.chatTypes.push(chatType)
}

function toggleCapabilityFolder(capabilityKey: string, folderId: number) {
  const policy = ensureCapabilityPolicy(capabilityKey)
  const idx = policy.folderIds.indexOf(folderId)
  if (idx >= 0)
    policy.folderIds.splice(idx, 1)
  else
    policy.folderIds.push(folderId)
}

function addCapabilityChatId(capabilityKey: string, chatId: string) {
  const trimmed = chatId.trim()
  if (!trimmed)
    return

  const policy = ensureCapabilityPolicy(capabilityKey)
  if (!policy.chatIds.includes(trimmed))
    policy.chatIds.push(trimmed)
  chatSearchQueries.value[capabilityKey] = ''
}

function removeCapabilityChatId(capabilityKey: string, chatId: string) {
  const policy = ensureCapabilityPolicy(capabilityKey)
  const idx = policy.chatIds.indexOf(chatId)
  if (idx >= 0)
    policy.chatIds.splice(idx, 1)
}

function getChatLabel(chatId: string): string {
  const chat = chats.value.find(c => String(c.id) === chatId)
  return chat ? `${chat.name} (${chatId})` : chatId
}

function getFilteredChats(capabilityKey: string) {
  const query = (chatSearchQueries.value[capabilityKey] ?? '').trim().toLowerCase()
  const selected = new Set(getCapabilityPolicy(capabilityKey).chatIds)
  return chats.value
    .filter(chat => !selected.has(String(chat.id)))
    .filter((chat) => {
      if (!query)
        return true
      return chat.name.toLowerCase().includes(query)
        || String(chat.id).includes(query)
        || (chat.username?.toLowerCase().includes(query) ?? false)
    })
    .slice(0, 6)
}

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
    toast.success(t('settings.settingsSavedSuccessfully'), { id: toastId })
  }
  catch {
    toast.error(t('settings.settingsSaveFailed'), { id: toastId })
  }
  finally {
    isConfigSaving.value = false
  }
}
</script>

<template>
  <div class="h-full flex flex-col overflow-hidden bg-[var(--surface-panel)]">
    <!-- Whisper-quiet top navigation (no rigid header wall) -->
    <MinimalNav />

    <!-- Single-Column Editorial Preferences Document -->
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto max-w-2xl px-5 pb-20 pt-3 md:px-8">
        <!-- Editorial Masthead -->
        <div class="flex items-end justify-between gap-4 pb-5">
          <div>
            <h1 class="text-[26px] text-[var(--fg-primary)] font-medium leading-tight tracking-[-0.025em]">
              {{ t('settings.settings') }}
            </h1>
            <p class="mt-1 text-xs text-[var(--fg-quaternary)] font-mono">
              v{{ pkgVersion }} · {{ gitShortSha }}
            </p>
          </div>

          <Button
            v-if="activeTab === 'models' || activeTab === 'processing'"
            variant="primary"
            size="sm"
            icon="i-lucide-save"
            :loading="isConfigSaving"
            :disabled="!isConfigLoaded || isConfigLoading || isConfigSaving"
            @click="updateConfig"
          >
            {{ t('settings.save') }}
          </Button>
        </div>

        <!-- Inline Typographic Section Tabs -->
        <div class="no-scrollbar mb-8 flex items-center gap-6 overflow-x-auto border-b border-[var(--border-subtle)]">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            type="button"
            class="relative shrink-0 cursor-pointer pb-2.5 text-[13px] transition-colors"
            :class="activeTab === tab.id
              ? 'text-[var(--fg-primary)] font-medium'
              : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
            @click="activeTab = tab.id"
          >
            <span>{{ tab.label }}</span>
            <span
              v-if="activeTab === tab.id"
              class="absolute inset-x-0 h-[1.5px] bg-[var(--fg-primary)] -bottom-[1px]"
            />
          </button>
        </div>

        <!-- TAB 1: Appearance -->
        <section v-if="activeTab === 'appearance'">
          <AppearanceControls />
        </section>

        <!-- TAB 2: AI & Models -->
        <section v-else-if="activeTab === 'models'">
          <div v-if="isConfigLoading && !isConfigLoaded" class="py-12 text-center text-xs text-[var(--fg-tertiary)]">
            <span class="i-lucide-loader-2 mr-1.5 inline-block h-3.5 w-3.5 animate-spin align-middle" />
            {{ t('settings.loadingSettings') }}
          </div>

          <Empty
            v-else-if="hasConfigLoadFailed"
            icon="i-lucide-alert-circle"
            :title="t('settings.loadingSettingsFailed')"
            compact
          >
            <Button size="sm" variant="secondary" @click="loadAccountSettings">
              {{ t('common.retry') }}
            </Button>
          </Empty>

          <div v-else-if="accountSettings" class="divide-y divide-[var(--border-subtle)]">
            <!-- Embedding Model -->
            <div class="pb-8 space-y-4">
              <div>
                <h2 class="text-sm text-[var(--fg-primary)] font-medium">
                  {{ t('settings.embedding') }}
                </h2>
                <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                  Vector indexing for semantic message search
                </p>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <FormField :label="t('settings.model')">
                  <Input v-model="accountSettings.embedding.model" placeholder="text-embedding-3-small" />
                </FormField>
                <FormField :label="t('settings.dimension')">
                  <Select v-model="embeddingDimensionString">
                    <SelectTrigger>
                      <SelectValue :placeholder="t('settings.selectDimension')" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem
                        v-for="opt in embeddingDimensionOptions"
                        :key="opt.value"
                        :value="opt.value"
                      >
                        {{ opt.label }}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField :label="t('settings.batchSize')">
                  <Input v-model.number="accountSettings.embedding.batchSize" type="number" min="1" />
                </FormField>
                <FormField :label="t('settings.apiBaseUrl')">
                  <Input v-model="accountSettings.embedding.apiBase" placeholder="https://api.openai.com/v1" />
                </FormField>
              </div>

              <FormField :label="t('settings.apiKey')">
                <Input v-model="accountSettings.embedding.apiKey" type="password" placeholder="sk-..." />
              </FormField>
            </div>

            <!-- LLM -->
            <div class="py-8 space-y-4">
              <div>
                <h2 class="text-sm text-[var(--fg-primary)] font-medium">
                  {{ t('settings.llm') }}
                </h2>
                <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                  Powers Ask AI answers and conversation summaries
                </p>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <FormField :label="t('settings.llmModel')">
                  <Input v-model="accountSettings.llm.model" placeholder="gpt-4o-mini" />
                </FormField>
                <FormField :label="t('settings.apiBaseUrl')">
                  <Input v-model="accountSettings.llm.apiBase" placeholder="https://api.openai.com/v1" />
                </FormField>
                <FormField :label="t('settings.temperature')">
                  <Input v-model.number="accountSettings.llm.temperature" type="number" step="0.1" min="0" max="2" />
                </FormField>
                <FormField :label="t('settings.maxTokens')">
                  <Input v-model.number="accountSettings.llm.maxTokens" type="number" step="100" min="100" max="32000" />
                </FormField>
              </div>

              <FormField :label="t('settings.apiKey')">
                <Input v-model="accountSettings.llm.apiKey" type="password" placeholder="sk-..." />
              </FormField>
            </div>

            <!-- Vision LLM -->
            <div class="py-8 space-y-4">
              <div>
                <h2 class="text-sm text-[var(--fg-primary)] font-medium">
                  {{ t('settings.visionLLM') }}
                </h2>
                <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                  {{ t('settings.visionLLMDescription') }}
                </p>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <FormField :label="t('settings.visionLLMModel')">
                  <Input v-model="accountSettings.visionLLM.model" placeholder="gpt-4o-mini" />
                </FormField>
                <FormField :label="t('settings.apiBaseUrl')">
                  <Input v-model="accountSettings.visionLLM.apiBase" placeholder="https://api.openai.com/v1" />
                </FormField>
              </div>

              <FormField :label="t('settings.apiKey')">
                <Input v-model="accountSettings.visionLLM.apiKey" type="password" placeholder="sk-..." />
              </FormField>
            </div>

            <!-- Firecrawl -->
            <div class="pt-8 space-y-4">
              <div>
                <h2 class="text-sm text-[var(--fg-primary)] font-medium">
                  {{ t('settings.firecrawl') }}
                </h2>
                <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                  {{ t('settings.firecrawlDescription') }}
                </p>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <FormField :label="t('settings.apiBaseUrl')">
                  <Input v-model="accountSettings.firecrawl.apiBase" placeholder="https://api.firecrawl.dev" />
                </FormField>
                <FormField :label="t('settings.apiKey')">
                  <Input v-model="accountSettings.firecrawl.apiKey" type="password" placeholder="fc-..." />
                </FormField>
              </div>
            </div>
          </div>
        </section>

        <!-- TAB 3: Message Processing & Capability Policies (#728) -->
        <section v-else-if="activeTab === 'processing'">
          <div v-if="isConfigLoading && !isConfigLoaded" class="py-12 text-center text-xs text-[var(--fg-tertiary)]">
            <span class="i-lucide-loader-2 mr-1.5 inline-block h-3.5 w-3.5 animate-spin align-middle" />
            {{ t('settings.loadingSettings') }}
          </div>

          <div v-else-if="accountSettings" class="space-y-10">
            <!-- General Processing Toggles -->
            <div class="divide-y divide-[var(--border-subtle)]">
              <div class="flex items-center justify-between gap-4 pb-4">
                <div class="space-y-0.5">
                  <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
                    {{ t('settings.receiveAll') }}
                  </p>
                  <p class="text-xs text-[var(--fg-tertiary)]">
                    {{ t('settings.receiveMessagesDescription') }}
                  </p>
                </div>
                <Switch
                  :checked="messageProcessing.receiveMessages.receiveAll"
                  @update:checked="messageProcessing.receiveMessages.receiveAll = $event"
                />
              </div>

              <div class="flex items-center justify-between gap-4 py-4">
                <div class="space-y-0.5">
                  <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
                    {{ t('settings.receiveMessagesDownloadMedia') }}
                  </p>
                  <p class="text-xs text-[var(--fg-tertiary)]">
                    Automatically download incoming media files
                  </p>
                </div>
                <Switch
                  :checked="messageProcessing.receiveMessages.downloadMedia"
                  @update:checked="messageProcessing.receiveMessages.downloadMedia = $event"
                />
              </div>

              <div class="py-4 space-y-3">
                <div class="flex items-center justify-between gap-4">
                  <div class="space-y-0.5">
                    <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
                      {{ t('sync.syncMedia') }}
                    </p>
                    <p class="text-xs text-[var(--fg-tertiary)]">
                      {{ t('sync.syncMediaDescription') }}
                    </p>
                  </div>
                  <Switch v-model:checked="messageProcessing.defaults.syncMedia" />
                </div>

                <div v-if="messageProcessing.defaults.syncMedia" class="flex items-center justify-between gap-4 pt-1">
                  <span class="text-xs text-[var(--fg-tertiary)]">
                    {{ t('sync.maxMediaSize') }} (MB)
                  </span>
                  <Input
                    v-model.number="messageProcessing.defaults.maxMediaSize"
                    type="number"
                    min="0"
                    class="w-24 text-right tabular-nums"
                  />
                </div>
              </div>
            </div>

            <!-- Unified Capability Policies (flat hairline rows, zero nested cards) -->
            <div class="space-y-4">
              <div>
                <h2 class="text-sm text-[var(--fg-primary)] font-medium">
                  {{ t('settings.capabilities.title') }}
                </h2>
                <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                  {{ t('settings.capabilities.description') }}
                </p>
              </div>

              <div class="divide-y divide-[var(--border-subtle)]">
                <div
                  v-for="cap in capabilityDefinitions"
                  :key="cap.key"
                  class="py-4 space-y-3"
                >
                  <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div class="min-w-0 flex-1 space-y-0.5">
                      <div class="flex items-center gap-2">
                        <span class="text-[13.5px] text-[var(--fg-primary)] font-medium">
                          {{ t(`settings.resolvers.${cap.key}`) }}
                        </span>
                        <span class="text-[11px] text-[var(--fg-quaternary)] font-mono">
                          {{ t(`settings.capabilities.cost.${cap.cost}`) }}
                        </span>
                      </div>
                      <p class="text-xs text-[var(--fg-tertiary)] leading-relaxed">
                        {{ t(`settings.resolvers.${cap.key}Description`) }}
                      </p>
                    </div>

                    <Segmented
                      :model-value="getCapabilityPolicy(cap.key).mode"
                      :options="capabilityModeOptions"
                      size="sm"
                      class="shrink-0"
                      @update:model-value="(val) => setCapabilityMode(cap.key, val as CapabilityMode)"
                    />
                  </div>

                  <!-- Scoped allowlist / denylist controls (inline flat) -->
                  <div
                    v-if="getCapabilityPolicy(cap.key).mode === 'allowlist' || getCapabilityPolicy(cap.key).mode === 'denylist'"
                    class="border-l-2 border-[var(--border-subtle)] pl-4 pt-1 space-y-3"
                  >
                    <div class="space-y-1.5">
                      <p class="text-[11px] text-[var(--fg-tertiary)] font-medium">
                        {{ t('settings.capabilities.chatTypes') }}
                      </p>
                      <div class="flex flex-wrap gap-1.5">
                        <button
                          v-for="chatType in chatTypeOptions"
                          :key="chatType"
                          type="button"
                          class="cursor-pointer rounded-full px-2.5 py-0.5 text-xs transition-colors"
                          :class="getCapabilityPolicy(cap.key).chatTypes.includes(chatType)
                            ? 'bg-[var(--accent-solid)] text-[var(--accent-fg)] font-medium'
                            : 'bg-[var(--surface-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--surface-muted)]'"
                          @click="toggleCapabilityChatType(cap.key, chatType)"
                        >
                          {{ chatType }}
                        </button>
                      </div>
                    </div>

                    <div v-if="folders.length > 0" class="space-y-1.5">
                      <p class="text-[11px] text-[var(--fg-tertiary)] font-medium">
                        {{ t('settings.capabilities.folders') }}
                      </p>
                      <div class="flex flex-wrap gap-1.5">
                        <button
                          v-for="folder in folders"
                          :key="folder.id"
                          type="button"
                          class="cursor-pointer rounded-full px-2.5 py-0.5 text-xs transition-colors"
                          :class="getCapabilityPolicy(cap.key).folderIds.includes(folder.id)
                            ? 'bg-[var(--accent-solid)] text-[var(--accent-fg)] font-medium'
                            : 'bg-[var(--surface-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--surface-muted)]'"
                          @click="toggleCapabilityFolder(cap.key, folder.id)"
                        >
                          {{ folder.emoticon ? `${folder.emoticon} ` : '' }}{{ folder.title }}
                        </button>
                      </div>
                    </div>

                    <div class="space-y-2">
                      <p class="text-[11px] text-[var(--fg-tertiary)] font-medium">
                        {{ t('settings.capabilities.chats') }}
                      </p>
                      <div v-if="getCapabilityPolicy(cap.key).chatIds.length > 0" class="flex flex-wrap gap-1.5">
                        <span
                          v-for="chatId in getCapabilityPolicy(cap.key).chatIds"
                          :key="chatId"
                          class="inline-flex items-center gap-1 rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-xs text-[var(--fg-primary)]"
                        >
                          <span>{{ getChatLabel(chatId) }}</span>
                          <button
                            type="button"
                            class="ml-0.5 cursor-pointer text-[var(--fg-tertiary)] hover:text-[var(--status-danger-fg)]"
                            @click="removeCapabilityChatId(cap.key, chatId)"
                          >
                            ×
                          </button>
                        </span>
                      </div>
                      <div class="flex gap-2">
                        <Input
                          v-model="chatSearchQueries[cap.key]"
                          :placeholder="t('settings.capabilities.chatSearchPlaceholder')"
                          class="h-8 flex-1 text-xs"
                          @keydown.enter.prevent="addCapabilityChatId(cap.key, chatSearchQueries[cap.key] ?? '')"
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          :disabled="!(chatSearchQueries[cap.key] ?? '').trim()"
                          @click="addCapabilityChatId(cap.key, chatSearchQueries[cap.key] ?? '')"
                        >
                          {{ t('settings.capabilities.addChatId') }}
                        </Button>
                      </div>
                      <div
                        v-if="(chatSearchQueries[cap.key] ?? '').trim() && getFilteredChats(cap.key).length > 0"
                        class="flex flex-wrap gap-1.5"
                      >
                        <button
                          v-for="chat in getFilteredChats(cap.key)"
                          :key="chat.id"
                          type="button"
                          class="cursor-pointer rounded-full bg-[var(--surface-subtle)] px-2.5 py-0.5 text-xs text-[var(--fg-secondary)] hover:bg-[var(--surface-muted)] hover:text-[var(--fg-primary)]"
                          @click="addCapabilityChatId(cap.key, String(chat.id))"
                        >
                          + {{ chat.name }}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- TAB 4: Authorized Apps -->
        <section v-else-if="activeTab === 'apps'">
          <AuthorizedAppsCard />
        </section>
      </div>
    </div>
  </div>
</template>
