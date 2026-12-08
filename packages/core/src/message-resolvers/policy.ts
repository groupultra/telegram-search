import type { Api } from 'teleproto'

import type { JoinedChatType } from '../schemas/joined-chats'
import type { CapabilitiesConfig, CapabilityPolicy, MessageProcessSource } from '../types/account-settings'
import type { CoreMessage } from '../types/message'

import { DEFAULT_CAPABILITY_POLICIES } from '../types/account-settings'

export interface ChatScopeMetadata {
  chatId: string
  chatType?: JoinedChatType
  folderIds?: number[]
}

const FALLBACK_CAPABILITY_POLICY: CapabilityPolicy = {
  mode: 'all',
  chatIds: [],
  folderIds: [],
  chatTypes: [],
}

/**
 * Resolve the effective policy for a capability name from account settings,
 * falling back to built-in defaults (or 'all' for unregistered custom resolvers).
 */
export function resolveCapabilityPolicy(
  name: string,
  capabilities?: CapabilitiesConfig,
): CapabilityPolicy {
  const configured = capabilities?.[name]
  if (configured) {
    return configured
  }

  return DEFAULT_CAPABILITY_POLICIES[name] ?? FALLBACK_CAPABILITY_POLICY
}

/**
 * Evaluate whether a capability policy permits processing a message from a given chat & source.
 */
export function shouldRunForMessage(
  policy: CapabilityPolicy,
  chatMeta: ChatScopeMetadata,
  source: MessageProcessSource,
  options: { bypassPolicy?: boolean } = {},
): boolean {
  if (options.bypassPolicy) {
    return true
  }

  if (policy.mode === 'off') {
    return false
  }

  if (policy.sources && policy.sources.length > 0 && !policy.sources.includes(source)) {
    return false
  }

  if (policy.mode === 'all') {
    return true
  }

  const matchesChatId = policy.chatIds.includes(chatMeta.chatId)
  const matchesFolder = Boolean(
    chatMeta.folderIds?.length
    && policy.folderIds.length > 0
    && chatMeta.folderIds.some(folderId => policy.folderIds.includes(folderId)),
  )
  const matchesChatType = Boolean(
    chatMeta.chatType
    && policy.chatTypes.length > 0
    && policy.chatTypes.includes(chatMeta.chatType),
  )

  const matched = matchesChatId || matchesFolder || matchesChatType

  if (policy.mode === 'allowlist') {
    return matched
  }

  // denylist
  return !matched
}

/**
 * Filter CoreMessage[] and Api.Message[] in lockstep so index alignment
 * (required by resolvers such as media-resolver) is preserved.
 */
export function filterPairedMessages(
  messages: CoreMessage[],
  rawMessages: Api.Message[],
  predicate: (message: CoreMessage, rawMessage: Api.Message | undefined, index: number) => boolean,
): { messages: CoreMessage[], rawMessages: Api.Message[] } {
  const filteredMessages: CoreMessage[] = []
  const filteredRawMessages: Api.Message[] = []

  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]
    const rawMessage = rawMessages[i]

    if (predicate(message, rawMessage, i)) {
      filteredMessages.push(message)
      if (rawMessage !== undefined) {
        filteredRawMessages.push(rawMessage)
      }
    }
  }

  return {
    messages: filteredMessages,
    rawMessages: filteredRawMessages,
  }
}
