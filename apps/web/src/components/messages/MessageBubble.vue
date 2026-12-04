<script setup lang="ts">
import type { CoreMessage } from '@tg-search/core/types'

import { useChatStore, useMessageStore, useSessionStore } from '@tg-search/client'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'

import EntityAvatar from '../avatar/EntityAvatar.vue'
import MediaRenderer from './media/MediaRenderer.vue'

import { getChatLink, getMessageLink, getMessageWebLink, getUserLink } from '../../utils/telegram-links'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '../ui/ContextMenu'

const props = defineProps<{
  message: CoreMessage
  previousMessage?: CoreMessage
  nextMessage?: CoreMessage
}>()

const { t } = useI18n()
const chatStore = useChatStore()
const messageStore = useMessageStore()
const sessionStore = useSessionStore()
const displayedContent = ref(props.message.content)

const currentChat = computed(() => chatStore.getChat(props.message.chatId))
const currentUserId = computed(() => sessionStore.activeSession?.me?.id?.toString())

const isOwnMessage = computed(() => {
  return !!currentUserId.value && currentUserId.value === props.message.fromId
})

function isSameCalendarDay(a: number, b: number) {
  const da = new Date(a * 1000)
  const db = new Date(b * 1000)
  return da.getFullYear() === db.getFullYear()
    && da.getMonth() === db.getMonth()
    && da.getDate() === db.getDate()
}

function isGroupedMessage(base: CoreMessage, sibling?: CoreMessage) {
  if (!sibling) {
    return false
  }
  if (base.fromId !== sibling.fromId) {
    return false
  }
  if (!isSameCalendarDay(base.platformTimestamp, sibling.platformTimestamp)) {
    return false
  }
  return Math.abs(base.platformTimestamp - sibling.platformTimestamp) <= 5 * 60
}

const isGroupedWithPrevious = computed(() => isGroupedMessage(props.message, props.previousMessage))
const isGroupedWithNext = computed(() => isGroupedMessage(props.message, props.nextMessage))
const showSenderName = computed(() => !isOwnMessage.value && !isGroupedWithPrevious.value && !!props.message.fromName)
const showAvatar = computed(() => !isOwnMessage.value && !isGroupedWithNext.value)

const senderToneClass = computed(() => {
  const accents = [
    'text-sky-600 dark:text-sky-400',
    'text-emerald-600 dark:text-emerald-400',
    'text-violet-600 dark:text-violet-400',
    'text-amber-600 dark:text-amber-400',
    'text-rose-600 dark:text-rose-400',
    'text-indigo-600 dark:text-indigo-400',
  ]

  const seed = Array.from(props.message.fromName || '')
    .reduce((sum, char) => sum + char.charCodeAt(0), 0)

  return accents[seed % accents.length]
})

const primaryMediaType = computed(() => props.message.media?.[0]?.type)
const isMediaOnlyMessage = computed(() => {
  const hasText = !!props.message.content?.trim()
  if (hasText) {
    return false
  }
  return primaryMediaType.value === 'photo' || primaryMediaType.value === 'sticker'
})

const usesBubbleShell = computed(() => !isMediaOnlyMessage.value)
const hasMedia = computed(() => (props.message.media?.length ?? 0) > 0)
const isUpdatedMessage = computed(() => messageStore.isMessageEdited(props.message))
const isDeletingMessage = computed(() => messageStore.isMessageDeleting(props.message))

const animatedMessage = computed(() => ({
  ...props.message,
  content: displayedContent.value,
}))

watch(
  () => props.message.content,
  (newContent) => {
    displayedContent.value = newContent
  },
)

const messageSpacingClass = computed(() => {
  if (!props.previousMessage) {
    return 'mt-1.5'
  }
  return isGroupedWithPrevious.value ? 'mt-0.5' : 'mt-3'
})

const bubbleShapeClass = computed(() => {
  if (isOwnMessage.value) {
    return [
      'rounded-l-[16px]',
      isGroupedWithPrevious.value ? 'rounded-tr-[6px]' : 'rounded-tr-[16px]',
      isGroupedWithNext.value ? 'rounded-br-[6px]' : 'rounded-br-[4px]',
    ]
  }

  return [
    'rounded-r-[16px]',
    isGroupedWithPrevious.value ? 'rounded-tl-[6px]' : 'rounded-tl-[16px]',
    isGroupedWithNext.value ? 'rounded-bl-[6px]' : 'rounded-bl-[4px]',
  ]
})

const bubbleTime = computed(() => {
  const date = new Date(props.message.platformTimestamp * 1000)
  if (Number.isNaN(date.getTime())) {
    return ''
  }

  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
})

const messageTelegramLink = computed(() => {
  if (!currentChat.value)
    return null
  return getMessageLink(currentChat.value, props.message.platformMessageId)
})

const senderTelegramLink = computed(() => {
  if (!currentChat.value)
    return null
  if (currentChat.value.type === 'channel')
    return getChatLink(currentChat.value)
  return getUserLink(props.message.fromId)
})

const chatTelegramLink = computed(() => {
  if (!currentChat.value)
    return null
  return getChatLink(currentChat.value)
})

interface ContextMenuActionItem {
  label: string
  icon: string
  action: () => void
  disabled?: boolean
}

const contextMenuItems = computed<ContextMenuActionItem[]>(() => {
  const items: ContextMenuActionItem[] = [
    {
      label: t('messages.copyText'),
      icon: 'i-lucide-copy',
      action: () => {
        navigator.clipboard.writeText(props.message.content)
        toast.success(t('messages.copied'))
      },
    },
    {
      label: t('messages.copyMessageLink'),
      icon: 'i-lucide-link',
      action: () => {
        const webLink = currentChat.value
          ? getMessageWebLink(currentChat.value, props.message.platformMessageId)
          : null
        const link = webLink ?? `https://t.me/c/${props.message.chatId}/${props.message.platformMessageId}`
        navigator.clipboard.writeText(link)
        toast.success(t('messages.copied'))
      },
    },
  ]

  if (messageTelegramLink.value) {
    items.push({
      label: t('messages.openInTelegram'),
      icon: 'i-lucide-external-link',
      action: () => {
        window.open(messageTelegramLink.value!, '_self')
      },
    })
  }

  if (senderTelegramLink.value) {
    items.push({
      label: t('messages.openProfileInTelegram'),
      icon: 'i-lucide-user',
      action: () => {
        window.open(senderTelegramLink.value!, '_self')
      },
    })
  }

  if (chatTelegramLink.value) {
    items.push({
      label: t('messages.openChatInTelegram'),
      icon: 'i-lucide-message-circle',
      action: () => {
        window.open(chatTelegramLink.value!, '_self')
      },
    })
  }

  return items
})
</script>

<template>
  <ContextMenu :press-open-delay="500">
    <ContextMenuTrigger as-child>
      <div
        class="group mx-auto max-w-[820px] flex items-end gap-2.5 px-4 md:px-7"
        :class="[
          isOwnMessage ? 'justify-end' : 'justify-start',
          messageSpacingClass,
          isDeletingMessage ? 'pointer-events-none opacity-0 scale-[0.97] transition-all duration-200 ease-out' : '',
        ]"
      >
        <!-- Incoming Sender Avatar (only shown on last message of a group) -->
        <div
          v-if="!isOwnMessage"
          class="h-7.5 w-7.5 shrink-0"
        >
          <a
            v-if="showAvatar"
            class="block"
            :class="senderTelegramLink ? 'cursor-pointer' : ''"
            :href="senderTelegramLink ?? undefined"
            target="_blank"
            rel="noopener noreferrer"
            @click.stop
          >
            <EntityAvatar
              :id="message.fromId"
              entity="other"
              entity-type="user"
              :name="message.fromName"
              size="sm"
              class="h-7.5 w-7.5 text-[11px]"
            />
          </a>
        </div>

        <div
          class="relative max-w-[min(80%,36rem)] min-w-0 flex flex-col"
          :class="isOwnMessage ? 'items-end' : 'items-start'"
        >
          <div
            class="relative max-w-full min-w-0 w-fit transition-colors duration-150"
            :class="[
              usesBubbleShell
                ? [
                  'px-3.5 py-2',
                  bubbleShapeClass,
                  isOwnMessage
                    ? 'bg-[var(--bubble-own-bg)] text-[var(--bubble-own-fg)]'
                    : 'border border-[var(--bubble-incoming-border)] bg-[var(--bubble-incoming-bg)] text-[var(--bubble-incoming-fg)]',
                ]
                : 'p-0',
            ]"
          >
            <!-- Sender Name (first message in group) -->
            <div
              v-if="showSenderName && usesBubbleShell"
              class="mb-0.5 text-[12.5px] font-semibold leading-tight"
            >
              <span class="truncate" :class="senderToneClass">{{ message.fromName }}</span>
            </div>

            <!-- Message Body + Inline Compact Meta -->
            <div class="max-w-full min-w-0 text-[14px] leading-[1.45]">
              <template v-if="usesBubbleShell && !hasMedia">
                <span class="whitespace-pre-wrap break-words text-current">{{ displayedContent }}</span>
                <span
                  class="float-right ml-3 mt-1.5 inline-flex select-none items-center gap-1 text-[10.5px] leading-none tabular-nums"
                  :class="isOwnMessage ? 'text-[var(--bubble-own-meta)]' : 'text-[var(--bubble-incoming-meta)]'"
                >
                  <span v-if="isUpdatedMessage">{{ t('messages.updated') }}</span>
                  <span>{{ bubbleTime }}</span>
                </span>
              </template>
              <template v-else>
                <MediaRenderer :message="animatedMessage" />
                <span
                  v-if="usesBubbleShell"
                  class="float-right ml-3 mt-1 inline-flex select-none items-center gap-1 text-[10.5px] leading-none tabular-nums"
                  :class="isOwnMessage ? 'text-[var(--bubble-own-meta)]' : 'text-[var(--bubble-incoming-meta)]'"
                >
                  <span v-if="isUpdatedMessage">{{ t('messages.updated') }}</span>
                  <span>{{ bubbleTime }}</span>
                </span>
              </template>
            </div>
          </div>

          <div
            v-if="!usesBubbleShell"
            class="mt-1 px-1 text-[10.5px] text-[var(--fg-quaternary)] leading-none tabular-nums"
          >
            {{ bubbleTime }}
          </div>

          <!-- Hover Message ID Tag -->
          <div
            class="pointer-events-none absolute top-1/2 z-10 items-center opacity-0 transition-opacity duration-150 hidden md:flex -translate-y-1/2 group-hover:opacity-100"
            :class="isOwnMessage ? 'right-full mr-2' : 'left-full ml-2'"
          >
            <span class="inline-flex items-center border border-[var(--border-subtle)] rounded-[6px] bg-[var(--surface-panel)] px-1.5 py-0.5 text-[10.5px] text-[var(--fg-quaternary)] font-mono shadow-[var(--shadow-xs)]">
              #{{ message.platformMessageId }}
            </span>
          </div>
        </div>
      </div>
    </ContextMenuTrigger>

    <ContextMenuContent>
      <ContextMenuItem
        v-for="item in contextMenuItems"
        :key="item.label"
        :disabled="item.disabled"
        @select="item.action"
      >
        <span :class="item.icon" class="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
        <span>{{ item.label }}</span>
      </ContextMenuItem>
    </ContextMenuContent>
  </ContextMenu>
</template>
