import type { AccountSettings, CapabilitiesConfig, CapabilityPolicy } from '../types/account-settings'

import { safeParse } from 'valibot'

import { accountSettingsSchema, createDefaultCapabilitiesConfig } from '../types/account-settings'

function normalizeCapabilityPolicy(policy: Partial<CapabilityPolicy> | undefined, fallback: CapabilityPolicy): CapabilityPolicy {
  return {
    mode: policy?.mode ?? fallback.mode,
    chatIds: Array.from(new Set((policy?.chatIds ?? fallback.chatIds).map(id => id.trim()).filter(Boolean))),
    folderIds: Array.from(new Set((policy?.folderIds ?? fallback.folderIds).filter(id => Number.isFinite(id)))),
    chatTypes: Array.from(new Set(policy?.chatTypes ?? fallback.chatTypes)),
    ...(policy?.sources && policy.sources.length > 0
      ? { sources: Array.from(new Set(policy.sources)) }
      : {}),
  }
}

function normalizeCapabilities(capabilities: CapabilitiesConfig | undefined): CapabilitiesConfig {
  const defaults = createDefaultCapabilitiesConfig()
  const merged: CapabilitiesConfig = {}

  for (const [name, defaultPolicy] of Object.entries(defaults)) {
    merged[name] = normalizeCapabilityPolicy(capabilities?.[name], defaultPolicy)
  }

  // Preserve policies for any custom/future capabilities registered dynamically.
  if (capabilities) {
    for (const [name, policy] of Object.entries(capabilities)) {
      if (!(name in merged)) {
        merged[name] = normalizeCapabilityPolicy(policy, {
          mode: 'off',
          chatIds: [],
          folderIds: [],
          chatTypes: [],
        })
      }
    }
  }

  return merged
}

// TODO: move to a more appropriate place
export function generateDefaultAccountSettings(): AccountSettings {
  const defaultSettings = safeParse(accountSettingsSchema, {})

  if (!defaultSettings.success) {
    throw new Error('Failed to generate default account settings', { cause: defaultSettings.issues })
  }

  return normalizeAccountSettings(defaultSettings.output)
}

export function normalizeAccountSettings(settings: AccountSettings): AccountSettings {
  const parsedSettings = safeParse(accountSettingsSchema, settings)
  if (!parsedSettings.success) {
    throw new Error('Failed to normalize account settings', { cause: parsedSettings.issues })
  }

  const normalized = parsedSettings.output
  const messageProcessing = normalized.messageProcessing ?? {}
  const receiveMessages = messageProcessing.receiveMessages ?? {
    receiveAll: true,
    downloadMedia: true,
  }

  normalized.messageProcessing = {
    receiveMessages: {
      receiveAll: receiveMessages.receiveAll ?? true,
      downloadMedia: receiveMessages.downloadMedia ?? true,
    },
    capabilities: normalizeCapabilities(messageProcessing.capabilities),
    defaults: {
      syncMedia: messageProcessing.defaults?.syncMedia ?? true,
      maxMediaSize: messageProcessing.defaults?.maxMediaSize ?? 0,
      ...(messageProcessing.defaults?.skipEmbedding != null ? { skipEmbedding: messageProcessing.defaults.skipEmbedding } : {}),
      ...(messageProcessing.defaults?.skipJieba != null ? { skipJieba: messageProcessing.defaults.skipJieba } : {}),
    },
  }

  return normalized
}
