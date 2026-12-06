<script setup lang="ts">
import type { CoreMessage } from '@tg-search/core/types'

import { useChatStore, useMessageStore, useSessionStore } from '@tg-search/client'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { toast } from 'vue-sonner'

import EntityAvatar from '../avatar/EntityAvatar.vue'
import MediaRenderer from './media/MediaRenderer.vue'

import { getAvatarToneIndex } from '../../utils/avatar-tone'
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
  citationNumber?: number
  highlighted?: boolean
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

// Sender names carry a stable per-person colour so a group conversation can be followed at a glance.
const SENDER_TONES = ['#ff8a4d', '#2fb79a', '#8f7dff', '#f0679d', '#3a9df2', '#d99a1c', '#3bb478', '#b877f0']
const senderToneStyle = computed(() => ({
  color: SENDER_TONES[getAvatarToneIndex(props.message.fromId || props.message.fromName)],
}))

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
      'rounded-l-[18px]',
      isGroupedWithPrevious.value ? 'rounded-tr-[7px]' : 'rounded-tr-[18px]',
      isGroupedWithNext.value ? 'rounded-br-[7px]' : 'rounded-br-[6px]',
    ]
  }

  return [
    'rounded-r-[18px]',
    isGroupedWithPrevious.value ? 'rounded-tl-[7px]' : 'rounded-tl-[18px]',
    isGroupedWithNext.value ? 'rounded-bl-[7px]' : 'rounded-bl-[6px]',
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
        class="group relative mx-auto max-w-[640px] flex items-end gap-2.5"
        :class="[
          isOwnMessage ? 'justify-end' : 'justify-start',
          messageSpacingClass,
          isDeletingMessage ? 'pointer-events-none opacity-0 scale-[0.97] transition-all duration-200 ease-out' : '',
        ]"
      >
        <!-- Incoming Sender Avatar (only shown on last message of a group) -->
        <div
          v-if="!isOwnMessage"
          class="h-7 w-7 shrink-0"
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
              size="xs"
              class="h-7 w-7 text-[11px]"
            />
          </a>
        </div>

        <div
          class="relative max-w-[480px] min-w-0 flex flex-col"
          :class="isOwnMessage ? 'items-end' : 'items-start'"
        >
          <div
            class="bubble relative max-w-full min-w-0 w-fit"
            :class="[
              usesBubbleShell
                ? [
                  'px-3.5 py-2',
                  bubbleShapeClass,
                  isOwnMessage
                    ? 'bubble-own'
                    : 'bg-[var(--bubble-incoming-bg)] text-[var(--bubble-incoming-fg)] shadow-[var(--shadow-xs)]',
                ]
                : 'p-0',
              props.highlighted ? 'is-highlighted anim-focus' : '',
              props.citationNumber != null && !props.highlighted ? 'is-cited' : '',
            ]"
          >
            <!-- Citation badge pinned to the bubble corner (Ask AI context) -->
            <span
              v-if="props.citationNumber != null"
              class="citation-badge anim-pop"
            >
              {{ props.citationNumber }}
            </span>

            <!-- Sender Name (monochrome, first message in group) -->
            <div
              v-if="showSenderName && usesBubbleShell"
              class="mb-0.5 text-[12px] leading-tight"
            >
              <span class="truncate font-semibold" :style="senderToneStyle">{{ message.fromName }}</span>
            </div>

            <!-- Message Body + Inline Compact Meta -->
            <div class="max-w-full min-w-0 text-[15px] leading-[24px]">
              <template v-if="usesBubbleShell && !hasMedia">
                <span class="whitespace-pre-wrap break-words text-current">{{ displayedContent }}</span>
                <span
                  class="float-right ml-3 mt-1.5 inline-flex select-none items-center gap-1 text-[11px] leading-none tabular-nums"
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
                  class="float-right ml-3 mt-1 inline-flex select-none items-center gap-1 text-[11px] leading-none tabular-nums"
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
            class="mt-1 px-1 text-[11px] text-[var(--fg-quaternary)] leading-none tabular-nums"
          >
            {{ bubbleTime }}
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

<style scoped>
.bubble {
  transition:
    box-shadow 0.4s,
    transform 0.5s var(--spring);
}

/* The message a search hit or citation points at: lit, not just marked in the gutter. */
.bubble.is-highlighted {
  box-shadow:
    0 0 0 2px var(--accent-solid),
    0 0 0 7px var(--accent-soft),
    0 12px 30px -10px var(--accent-solid);
}

.bubble.is-cited {
  box-shadow:
    0 0 0 1.5px var(--accent-2),
    0 0 0 6px color-mix(in srgb, var(--accent-2) 16%, transparent);
}

.citation-badge {
  position: absolute;
  top: -9px;
  left: -9px;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 7px;
  background: var(--accent-2);
  box-shadow: 0 0 0 2px var(--surface-canvas);
  color: #fff;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
</style>
