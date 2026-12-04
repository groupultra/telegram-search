<script setup lang="ts">
import buildTime from '~build/time'

import { useAccountStore, useBridge } from '@tg-search/client'
import { CoreEventType } from '@tg-search/core'
import { abbreviatedSha as gitShortSha } from '~build/git'
import { version as pkgVersion } from '~build/package'
import { storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'

import AppearanceControls from '../components/appearance/AppearanceControls.vue'
import AuthorizedAppsCard from '../components/auth/AuthorizedAppsCard.vue'

import { Button } from '../components/ui/Button'
import { FormField } from '../components/ui/FormField'
import { Input } from '../components/ui/Input'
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
const serverAuth = useServerAuthStore()
const { accountSettings, hasFetchedSettings, isReady } = storeToRefs(accountStore)
const isConfigLoaded = ref(false)
const isConfigLoading = ref(false)
const isConfigSaving = ref(false)
const hasConfigLoadFailed = ref(false)

type SettingsSectionId = 'appearance' | 'models' | 'processing' | 'apps'

const activeSection = ref<SettingsSectionId>('appearance')

const CONFIG_FETCH_ATTEMPTS = 4
const CONFIG_FETCH_TIMEOUT_MS = 2000

const messageResolvers = [
  { key: 'media' },
  { key: 'user' },
  { key: 'link' },
  { key: 'embedding' },
]

const embeddingDimensions = [1536, 1024, 768]

const buildVersionLabel = computed(() => {
  const version = pkgVersion ?? 'dev'
  const commit = gitShortSha
  return commit ? `v${version} (${commit})` : `v${version}`
})

const buildTimeLabel = computed(() => {
  const date = new Date(buildTime)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date)
})

const navSections = computed(() => {
  const items: Array<{ id: SettingsSectionId, label: string, icon: string }> = [
    { id: 'appearance', label: t('nav.settingsNav.appearance'), icon: 'i-lucide-palette' },
    { id: 'models', label: t('nav.settingsNav.models'), icon: 'i-lucide-cpu' },
    { id: 'processing', label: t('nav.settingsNav.processing'), icon: 'i-lucide-sliders-horizontal' },
  ]
  if (serverAuth.status === 'signed-in') {
    items.push({ id: 'apps', label: t('nav.settingsNav.apps'), icon: 'i-lucide-shield-check' })
  }
  return items
})

function scrollToSection(id: SettingsSectionId) {
  activeSection.value = id
  const target = document.getElementById(`settings-${id}`)
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function waitForFetchedSettings(timeout = CONFIG_FETCH_TIMEOUT_MS) {
  if (hasFetchedSettings.value && accountSettings.value) {
    return Promise.resolve(accountSettings.value)
  }

  return new Promise<NonNullable<typeof accountSettings.value>>((resolve, reject) => {
    const stop = watch(
      () => ({ fetched: hasFetchedSettings.value, settings: accountSettings.value }),
      ({ fetched, settings }) => {
        if (!fetched || !settings) {
          return
        }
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
        if (!settings || !isMatchingAccountSettingsResponse({ accountSettings: settings }, expectedSettings)) {
          return
        }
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
  if (!isReady.value || isConfigLoading.value) {
    return
  }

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
        if (attempt === CONFIG_FETCH_ATTEMPTS) {
          throw new Error('settings fetch timeout')
        }
      }
    }

    if (!fetchedSettings) {
      throw new Error('settings fetch timeout')
    }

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
    if (!settings) {
      return
    }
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

const messageProcessing = computed(() => {
  return accountSettings.value?.messageProcessing ?? buildDefaultMessageProcessing()
})

const embeddingDimensionValue = computed({
  get: () => String(accountSettings.value?.embedding?.dimension ?? 1536),
  set: (value: string) => {
    if (accountSettings.value?.embedding) {
      accountSettings.value.embedding.dimension = Number(value)
    }
  },
})

const isResolverEnabled = computed(() => (resolverKey: string) => {
  const disabledResolvers = messageProcessing.value.resolvers.disabledResolvers
  if (!disabledResolvers)
    return true
  return !disabledResolvers.includes(resolverKey)
})

function toggleMessageResolver(resolverKey: string, enabled: boolean) {
  if (!accountSettings.value) {
    return
  }

  const disabledResolvers = messageProcessing.value.resolvers.disabledResolvers
  const index = disabledResolvers.indexOf(resolverKey)

  if (enabled && index !== -1) {
    disabledResolvers.splice(index, 1)
  }
  else if (!enabled && index === -1) {
    disabledResolvers.push(resolverKey)
  }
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
    <!-- Top Header -->
    <header class="h-13 flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 md:px-6">
      <h1 class="text-[15px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
        {{ t('settings.settings') }}
      </h1>

      <Button
        variant="primary"
        size="sm"
        icon="i-lucide-save"
        :loading="isConfigSaving"
        :disabled="!isConfigLoaded || isConfigLoading || isConfigSaving"
        @click="updateConfig"
      >
        {{ t('settings.save') }}
      </Button>
    </header>

    <!-- Flat 2-Column Editorial Settings Layout (zero nested cards) -->
    <div class="min-h-0 flex flex-1 overflow-hidden">
      <!-- Left Settings Navigation (Desktop) -->
      <aside class="w-52 shrink-0 flex-col justify-between border-r border-[var(--border-subtle)] bg-[var(--surface-canvas)]/45 p-3 hidden lg:flex">
        <nav class="space-y-0.5">
          <button
            v-for="item in navSections"
            :key="item.id"
            type="button"
            class="w-full flex cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-left text-[13px] font-medium transition-colors"
            :class="activeSection === item.id
              ? 'bg-[var(--surface-active)] text-[var(--fg-primary)]'
              : 'text-[var(--fg-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]'"
            @click="scrollToSection(item.id)"
          >
            <span :class="item.icon" class="h-4 w-4 shrink-0 text-[var(--fg-tertiary)]" />
            <span class="truncate">{{ item.label }}</span>
          </button>
        </nav>

        <!-- Discreet Build Metadata -->
        <div class="border-t border-[var(--border-subtle)] px-2 pt-3 text-[11px] text-[var(--fg-quaternary)] font-mono space-y-0.5">
          <div class="truncate">
            {{ buildVersionLabel }}
          </div>
          <div v-if="buildTimeLabel" class="truncate">
            {{ buildTimeLabel }}
          </div>
        </div>
      </aside>

      <!-- Scrollable Flat Settings Canvas -->
      <div class="min-w-0 flex-1 overflow-y-auto px-5 py-7 md:px-12">
        <div class="mx-auto max-w-[680px] pb-16 divide-y divide-[var(--border-subtle)]">
          <!-- Appearance Section -->
          <section id="settings-appearance" class="scroll-mt-6 pb-8 space-y-4">
            <div>
              <h2 class="text-[15px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
                {{ t('appearance.title') }}
              </h2>
              <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                {{ t('appearance.description') }}
              </p>
            </div>

            <AppearanceControls />
          </section>

          <!-- Backend Connection / Loading State -->
          <section
            v-if="!isReady"
            id="settings-models"
            class="py-8"
          >
            <div class="flex items-start gap-3 text-sm text-[var(--fg-secondary)]">
              <span class="i-lucide-wifi-off mt-0.5 h-4 w-4 shrink-0 text-[var(--fg-tertiary)]" />
              <span>{{ t('settings.waitingForConnection') }}</span>
            </div>
          </section>

          <section
            v-else-if="!isConfigLoaded"
            id="settings-models"
            class="py-8"
          >
            <div class="flex items-start gap-3">
              <span
                class="mt-0.5 h-4 w-4 shrink-0"
                :class="hasConfigLoadFailed ? 'i-lucide-alert-circle text-[var(--status-danger-fg)]' : 'i-lucide-loader-2 animate-spin text-[var(--accent-soft-fg)]'"
              />
              <div class="min-w-0 flex-1">
                <h3 class="text-sm text-[var(--fg-primary)] font-semibold">
                  {{ t('settings.loadingSettings') }}
                </h3>
                <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                  {{ hasConfigLoadFailed ? t('settings.loadingSettingsFailedDescription') : t('settings.loadingSettingsDescription') }}
                </p>
              </div>
              <Button
                v-if="hasConfigLoadFailed"
                size="sm"
                variant="outline"
                :disabled="isConfigLoading"
                @click="loadAccountSettings"
              >
                {{ t('settings.retryLoadingSettings') }}
              </Button>
            </div>
          </section>

          <!-- Server-Synced Account Settings -->
          <template v-else>
            <!-- AI & Model Providers -->
            <section id="settings-models" class="scroll-mt-6 py-8 space-y-8">
              <div>
                <h2 class="text-[15px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
                  {{ t('nav.settingsNav.models') }}
                </h2>
                <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                  {{ t('settings.apiSettings') }}
                </p>
              </div>

              <!-- Embedding Provider -->
              <div class="space-y-4">
                <div class="flex items-center gap-2">
                  <span class="i-lucide-cpu h-4 w-4 text-[var(--fg-tertiary)]" />
                  <h3 class="text-[13.5px] text-[var(--fg-primary)] font-semibold">
                    {{ t('settings.embedding') }}
                  </h3>
                </div>

                <div class="grid gap-3.5 sm:grid-cols-2">
                  <FormField :label="t('settings.model')">
                    <Input v-model="accountSettings.embedding.model" class="font-mono" />
                  </FormField>
                  <FormField :label="t('settings.dimension')">
                    <Select v-model="embeddingDimensionValue">
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem v-for="dim in embeddingDimensions" :key="dim" :value="String(dim)">
                          {{ dim }}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField :label="t('settings.batchSize')">
                    <Input v-model.number="accountSettings.embedding.batchSize" type="number" step="1" />
                  </FormField>
                  <FormField :label="t('settings.apiBaseUrl')">
                    <Input v-model="accountSettings.embedding.apiBase" type="text" class="font-mono" />
                  </FormField>
                </div>

                <FormField :label="t('settings.apiKey')">
                  <Input v-model="accountSettings.embedding.apiKey" type="password" class="font-mono" />
                </FormField>
              </div>

              <!-- LLM Provider -->
              <div class="border-t border-[var(--border-subtle)] pt-6 space-y-4">
                <div class="flex items-center gap-2">
                  <span class="i-lucide-message-square-code h-4 w-4 text-[var(--fg-tertiary)]" />
                  <h3 class="text-[13.5px] text-[var(--fg-primary)] font-semibold">
                    {{ t('settings.llm') }}
                  </h3>
                </div>

                <div class="grid gap-3.5 sm:grid-cols-2">
                  <FormField :label="t('settings.llmModel')">
                    <Input v-model="accountSettings.llm.model" placeholder="gpt-4o-mini" class="font-mono" />
                  </FormField>
                  <FormField :label="t('settings.apiBaseUrl')">
                    <Input v-model="accountSettings.llm.apiBase" placeholder="https://api.openai.com/v1" class="font-mono" />
                  </FormField>
                  <FormField :label="t('settings.temperature')">
                    <Input v-model.number="accountSettings.llm.temperature" type="number" step="0.1" min="0" max="2" />
                  </FormField>
                  <FormField :label="t('settings.maxTokens')">
                    <Input v-model.number="accountSettings.llm.maxTokens" type="number" step="100" min="100" max="32000" />
                  </FormField>
                </div>

                <FormField :label="t('settings.apiKey')">
                  <Input v-model="accountSettings.llm.apiKey" type="password" class="font-mono" />
                </FormField>
              </div>

              <!-- Vision LLM Provider -->
              <div class="border-t border-[var(--border-subtle)] pt-6 space-y-4">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="i-lucide-eye h-4 w-4 text-[var(--fg-tertiary)]" />
                    <h3 class="text-[13.5px] text-[var(--fg-primary)] font-semibold">
                      {{ t('settings.visionLLM') }}
                    </h3>
                  </div>
                  <p class="mt-1 text-xs text-[var(--fg-tertiary)]">
                    {{ t('settings.visionLLMDescription') }}
                  </p>
                </div>

                <div class="grid gap-3.5 sm:grid-cols-2">
                  <FormField :label="t('settings.model')">
                    <Input v-model="accountSettings.visionLLM.model" placeholder="qwen-vl-max" class="font-mono" />
                  </FormField>
                  <FormField :label="t('settings.apiBaseUrl')">
                    <Input v-model="accountSettings.visionLLM.apiBase" placeholder="https://dashscope.aliyuncs.com/compatible-mode/v1" class="font-mono" />
                  </FormField>
                  <FormField :label="t('settings.temperature')">
                    <Input v-model.number="accountSettings.visionLLM.temperature" type="number" step="0.1" min="0" max="2" />
                  </FormField>
                  <FormField :label="t('settings.maxTokens')">
                    <Input v-model.number="accountSettings.visionLLM.maxTokens" type="number" step="100" min="100" max="4000" />
                  </FormField>
                </div>

                <FormField :label="t('settings.apiKey')">
                  <Input v-model="accountSettings.visionLLM.apiKey" type="password" class="font-mono" />
                </FormField>
              </div>

              <!-- Firecrawl Link Indexing -->
              <div class="border-t border-[var(--border-subtle)] pt-6 space-y-4">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="i-lucide-link h-4 w-4 text-[var(--fg-tertiary)]" />
                    <h3 class="text-[13.5px] text-[var(--fg-primary)] font-semibold">
                      {{ t('settings.firecrawl') }}
                    </h3>
                  </div>
                  <p class="mt-1 text-xs text-[var(--fg-tertiary)]">
                    {{ t('settings.firecrawlDescription') }}
                  </p>
                </div>

                <div class="grid gap-3.5 sm:grid-cols-2">
                  <FormField :label="t('settings.apiBaseUrl')">
                    <Input v-model="accountSettings.firecrawl.apiBase" placeholder="https://api.firecrawl.dev" class="font-mono" />
                  </FormField>
                  <FormField :label="t('settings.apiKey')">
                    <Input v-model="accountSettings.firecrawl.apiKey" type="password" placeholder="fc-..." class="font-mono" />
                  </FormField>
                </div>
              </div>
            </section>

            <!-- Message Processing Section (Flat Hairline Rows) -->
            <section id="settings-processing" class="scroll-mt-6 py-8 space-y-4">
              <div>
                <h2 class="text-[15px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
                  {{ t('settings.messageProcessing') }}
                </h2>
                <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                  {{ t('settings.receiveMessagesDescription') }}
                </p>
              </div>

              <div class="divide-y divide-[var(--border-subtle)]">
                <div class="flex items-center justify-between gap-4 py-3.5 first:pt-1">
                  <div class="min-w-0 space-y-0.5">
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

                <div class="flex items-center justify-between gap-4 py-3.5">
                  <div class="min-w-0 space-y-0.5">
                    <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
                      {{ t('settings.receiveMessagesDownloadMedia') }}
                    </p>
                    <p class="text-xs text-[var(--fg-tertiary)]">
                      Automatically download media files for incoming messages
                    </p>
                  </div>
                  <Switch
                    :checked="messageProcessing.receiveMessages.downloadMedia"
                    @update:checked="messageProcessing.receiveMessages.downloadMedia = $event"
                  />
                </div>

                <div class="flex items-center justify-between gap-4 py-3.5">
                  <div class="min-w-0 space-y-0.5">
                    <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
                      {{ t('sync.syncMedia') }}
                    </p>
                    <p class="text-xs text-[var(--fg-tertiary)]">
                      {{ t('sync.syncMediaDescription') }}
                    </p>
                  </div>
                  <Switch v-model:checked="messageProcessing.defaults.syncMedia" />
                </div>

                <div
                  v-if="messageProcessing.defaults.syncMedia"
                  class="flex flex-wrap items-center justify-between gap-3 py-3.5"
                >
                  <div class="min-w-0">
                    <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
                      {{ t('sync.maxMediaSize') }}
                    </p>
                    <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                      {{ t('sync.maxMediaSizeDescription') }}
                    </p>
                  </div>
                  <div class="flex shrink-0 items-center gap-2">
                    <Input
                      v-model.number="messageProcessing.defaults.maxMediaSize"
                      type="number"
                      min="0"
                      step="1"
                      size="sm"
                      class="w-22 text-right tabular-nums"
                      placeholder="0"
                    />
                    <span class="text-xs text-[var(--fg-tertiary)] font-mono">MB</span>
                  </div>
                </div>

                <div class="flex items-center justify-between gap-4 py-3.5">
                  <div class="min-w-0 space-y-0.5">
                    <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
                      {{ t('settings.enablePhotoEmbedding') }}
                    </p>
                    <p class="text-xs text-[var(--fg-tertiary)]">
                      {{ t('settings.enablePhotoEmbeddingDescription') }}
                    </p>
                  </div>
                  <Switch v-model:checked="messageProcessing.enablePhotoEmbedding" />
                </div>
              </div>

              <!-- Message Resolvers as flat list -->
              <div class="pt-4 space-y-2">
                <div>
                  <h3 class="text-[13.5px] text-[var(--fg-primary)] font-semibold">
                    {{ t('settings.resolversSettings') }}
                  </h3>
                  <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
                    {{ t('settings.resolversDescription') }}
                  </p>
                </div>

                <div class="divide-y divide-[var(--border-subtle)]">
                  <div
                    v-for="resolver in messageResolvers"
                    :key="resolver.key"
                    class="flex items-center justify-between gap-4 py-3"
                  >
                    <div class="min-w-0 space-y-0.5">
                      <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
                        {{ t(`settings.resolvers.${resolver.key}`) }}
                      </p>
                      <p class="text-xs text-[var(--fg-tertiary)]">
                        {{ t(`settings.resolvers.${resolver.key}Description`) }}
                      </p>
                    </div>
                    <Switch
                      :checked="isResolverEnabled(resolver.key)"
                      @update:checked="(checked: boolean) => toggleMessageResolver(resolver.key, checked)"
                    />
                  </div>
                </div>
              </div>
            </section>

            <!-- Authorized Apps (OAuth Grants) -->
            <div v-if="serverAuth.status === 'signed-in'" id="settings-apps" class="scroll-mt-6 py-8">
              <AuthorizedAppsCard />
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>
