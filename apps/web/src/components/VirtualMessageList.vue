<script setup lang="ts">
import type { CoreMessage } from '@tg-search/core'

import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import MessageBubble from './messages/MessageBubble.vue'

type LoadStatus = 'fetched' | 'skipped' | void

interface Props {
  messages: CoreMessage[]
  onScrollToTop?: () => LoadStatus | Promise<LoadStatus>
  onScrollToBottom?: () => LoadStatus | Promise<LoadStatus>
  autoScrollToBottom?: boolean
  debug?: boolean
  citationMap?: Record<string, number>
  highlightedMessageId?: string
  contentPaddingClass?: string
}

const props = withDefaults(defineProps<Props>(), {
  autoScrollToBottom: true,
  contentPaddingClass: 'px-5 pb-20 pt-4 md:px-[40px]',
})

const emit = defineEmits<{
  scroll: [{ scrollTop: number, isAtTop: boolean, isAtBottom: boolean }]
}>()

const { t, locale } = useI18n()

const scrollContainerRef = ref<HTMLDivElement>()
const topSentinelRef = ref<HTMLDivElement>()
const bottomSentinelRef = ref<HTMLDivElement>()

const isScrolling = ref(false)
let scrollTimer: ReturnType<typeof setTimeout> | null = null
let rafId: number | null = null
let topObserver: IntersectionObserver | null = null
let bottomObserver: IntersectionObserver | null = null
let pendingTopAnchorUuid: string | null = null
let pendingTopAnchorScrollTop: number | null = null
let topLoadArmed = true
let bottomLoadArmed = true
let topLoadPending = false
let topLoadCooldownUntil = 0
let topLoadRequiresLeave = false
let topLoadRequestId = 0

const isAtTop = ref(false)
const isAtBottom = ref(true)

const SCROLL_THRESHOLD = 50
const TOP_LOAD_COOLDOWN_MS = 240

function getDayKey(timestamp: number) {
  const date = new Date(timestamp * 1000)
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

function shouldShowDateDivider(index: number) {
  const current = props.messages[index]
  if (!current)
    return false
  if (index === 0)
    return true
  const previous = props.messages[index - 1]
  if (!previous)
    return true
  return getDayKey(current.platformTimestamp) !== getDayKey(previous.platformTimestamp)
}

function formatDateDivider(timestamp: number) {
  const date = new Date(timestamp * 1000)
  if (Number.isNaN(date.getTime()))
    return ''

  const now = new Date()
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const yesterdayKey = `${yesterday.getFullYear()}-${yesterday.getMonth()}-${yesterday.getDate()}`
  const targetKey = getDayKey(timestamp)

  if (targetKey === todayKey)
    return t('nav.today')
  if (targetKey === yesterdayKey)
    return t('nav.yesterday')

  return new Intl.DateTimeFormat(locale.value || undefined, {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  }).format(date)
}

function finalizeTopLoad(requestId: number, reason: 'restore' | 'no-new-messages') {
  if (!topLoadPending || requestId !== topLoadRequestId)
    return

  topLoadPending = false
  topLoadCooldownUntil = Date.now() + TOP_LOAD_COOLDOWN_MS

  if (reason === 'no-new-messages') {
    pendingTopAnchorUuid = null
    pendingTopAnchorScrollTop = null
  }
}

function getFirstVisibleMessageUuid() {
  const el = scrollContainerRef.value
  if (!el)
    return null

  const messageEls = el.querySelectorAll<HTMLElement>('[data-message-uuid]')
  const containerRect = el.getBoundingClientRect()

  for (const msgEl of messageEls) {
    const rect = msgEl.getBoundingClientRect()
    const viewportBottom = rect.bottom - containerRect.top

    if (viewportBottom <= 0)
      continue

    return msgEl.getAttribute('data-message-uuid')
  }

  return null
}

watch(() => props.messages, async (newMessages, oldMessages) => {
  const newCount = newMessages.length
  const oldCount = oldMessages?.length ?? 0

  if (newCount > oldCount && topLoadPending) {
    await nextTick()
    const el = scrollContainerRef.value
    const anchorUuid = pendingTopAnchorUuid
    const requestId = topLoadRequestId
    finalizeTopLoad(requestId, 'restore')
    pendingTopAnchorUuid = null
    pendingTopAnchorScrollTop = null

    if (el && anchorUuid) {
      if (el.scrollTop > SCROLL_THRESHOLD * 2) {
        return
      }

      const anchorEl = el.querySelector<HTMLElement>(`[data-message-uuid="${anchorUuid}"]`)
      anchorEl?.scrollIntoView({ block: 'start' })
    }
    return
  }

  if (newCount > oldCount && props.autoScrollToBottom && isAtBottom.value) {
    await nextTick()
    scrollToBottom()
  }
}, { flush: 'post' })

function handleScroll() {
  if (rafId !== null)
    return

  rafId = requestAnimationFrame(() => {
    rafId = null

    const el = scrollContainerRef.value
    if (!el)
      return

    const currentScrollTop = el.scrollTop
    const maxScroll = el.scrollHeight - el.clientHeight

    isScrolling.value = true
    if (scrollTimer)
      clearTimeout(scrollTimer)
    scrollTimer = setTimeout(() => {
      isScrolling.value = false
    }, 150)

    isAtBottom.value = currentScrollTop >= maxScroll - SCROLL_THRESHOLD
    const isAtTopValue = currentScrollTop <= SCROLL_THRESHOLD
    isAtTop.value = isAtTopValue

    const userMovedAwayFromAnchor = pendingTopAnchorScrollTop !== null
      && currentScrollTop > pendingTopAnchorScrollTop + SCROLL_THRESHOLD * 2

    if (userMovedAwayFromAnchor) {
      if (pendingTopAnchorUuid) {
        topLoadCooldownUntil = Date.now() + TOP_LOAD_COOLDOWN_MS
        topLoadRequiresLeave = true
      }
      topLoadPending = false
      pendingTopAnchorUuid = null
      pendingTopAnchorScrollTop = null
    }

    if (currentScrollTop > SCROLL_THRESHOLD * 4) {
      topLoadRequiresLeave = false
    }

    if (
      !topLoadPending
      && !topLoadRequiresLeave
      && currentScrollTop > SCROLL_THRESHOLD * 3
      && Date.now() >= topLoadCooldownUntil
    ) {
      topLoadArmed = true
    }

    if (maxScroll - currentScrollTop > SCROLL_THRESHOLD * 2) {
      bottomLoadArmed = true
    }

    emit('scroll', {
      scrollTop: currentScrollTop,
      isAtTop: isAtTopValue,
      isAtBottom: isAtBottom.value,
    })
  })
}

function setupBoundaryObservers() {
  const root = scrollContainerRef.value
  if (!root)
    return

  topObserver?.disconnect()
  bottomObserver?.disconnect()

  topObserver = new IntersectionObserver(
    ([entry]) => {
      if (!entry)
        return

      if (!entry.isIntersecting) {
        if (!topLoadPending && !topLoadRequiresLeave && Date.now() >= topLoadCooldownUntil) {
          topLoadArmed = true
        }
        return
      }

      if (
        !props.onScrollToTop
        || !topLoadArmed
        || topLoadPending
        || topLoadRequiresLeave
        || Date.now() < topLoadCooldownUntil
      ) {
        return
      }

      const maxScroll = root.scrollHeight - root.clientHeight
      if (maxScroll <= 0 || props.messages.length === 0)
        return

      topLoadArmed = false
      topLoadPending = true
      topLoadRequestId += 1
      const requestId = topLoadRequestId
      pendingTopAnchorUuid = getFirstVisibleMessageUuid()
      pendingTopAnchorScrollTop = root.scrollTop
      void Promise.resolve(props.onScrollToTop()).then(async (status) => {
        if (status === 'skipped') {
          topLoadPending = false
          topLoadArmed = true
          pendingTopAnchorUuid = null
          pendingTopAnchorScrollTop = null
          return
        }
        await nextTick()
        await nextTick()
        if (topLoadPending && requestId === topLoadRequestId) {
          finalizeTopLoad(requestId, 'no-new-messages')
        }
      }).catch(() => {
        finalizeTopLoad(requestId, 'no-new-messages')
      })
    },
    {
      root,
      rootMargin: '48px 0px 0px 0px',
      threshold: 0,
    },
  )

  bottomObserver = new IntersectionObserver(
    ([entry]) => {
      if (!entry)
        return

      if (!entry.isIntersecting) {
        bottomLoadArmed = true
        return
      }

      if (!props.onScrollToBottom || !bottomLoadArmed)
        return

      const maxScroll = root.scrollHeight - root.clientHeight
      if (maxScroll <= 0 || props.messages.length === 0)
        return

      bottomLoadArmed = false
      props.onScrollToBottom()
    },
    {
      root,
      rootMargin: '0px 0px 48px 0px',
      threshold: 0,
    },
  )

  if (topSentinelRef.value)
    topObserver.observe(topSentinelRef.value)

  if (bottomSentinelRef.value)
    bottomObserver.observe(bottomSentinelRef.value)
}

onMounted(() => {
  scrollContainerRef.value?.addEventListener('scroll', handleScroll, { passive: true })
  setupBoundaryObservers()
})

onUnmounted(() => {
  scrollContainerRef.value?.removeEventListener('scroll', handleScroll)
  topObserver?.disconnect()
  bottomObserver?.disconnect()
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
  }
  if (scrollTimer) {
    clearTimeout(scrollTimer)
  }
})

async function scrollToBottom() {
  await nextTick()
  const el = scrollContainerRef.value
  if (el) {
    el.scrollTop = el.scrollHeight
    isAtBottom.value = true
  }
}

async function scrollToMessage(messageId: string | number) {
  await nextTick()
  const el = scrollContainerRef.value
  if (!el)
    return

  const messageEl = el.querySelector(`[data-message-uuid="${messageId}"]`)
  if (messageEl) {
    messageEl.scrollIntoView({ block: 'center' })
  }
}

watch(
  () => props.messages.length,
  async () => {
    await nextTick()
    setupBoundaryObservers()
  },
)

defineExpose({
  scrollToBottom,
  scrollToTop: () => {
    const el = scrollContainerRef.value
    if (el) {
      el.scrollTop = 0
    }
  },
  scrollToMessage,
})
</script>

<template>
  <div class="relative h-full overflow-hidden">
    <div
      ref="scrollContainerRef"
      class="h-full overflow-y-auto"
      :class="props.contentPaddingClass"
      style="overflow-anchor: auto;"
    >
      <div ref="topSentinelRef" class="h-px w-full shrink-0" style="overflow-anchor: none;" />
      <div
        v-for="(message, index) in messages"
        :key="message.uuid"
        :data-message-uuid="message.uuid"
        class="w-full"
        style="overflow-anchor: auto;"
      >
        <div
          v-if="shouldShowDateDivider(index)"
          class="mx-auto my-5 max-w-[640px] flex items-center justify-center"
        >
          <span class="text-[12px] text-[var(--fg-quaternary)]">
            {{ formatDateDivider(message.platformTimestamp) }}
          </span>
        </div>

        <MessageBubble
          :message="message"
          :previous-message="messages[index - 1]"
          :next-message="messages[index + 1]"
          :citation-number="props.citationMap?.[message.platformMessageId]"
          :highlighted="props.highlightedMessageId === message.platformMessageId"
        />
      </div>
      <div ref="bottomSentinelRef" class="h-px w-full shrink-0" style="overflow-anchor: none;" />
    </div>

    <!-- Scroll to bottom button -->
    <Transition
      enter-active-class="transition-all duration-180 ease-out"
      enter-from-class="opacity-0 scale-90 translate-y-2"
      enter-to-class="opacity-100 scale-100 translate-y-0"
      leave-active-class="transition-all duration-150 ease-in"
      leave-from-class="opacity-100 scale-100 translate-y-0"
      leave-to-class="opacity-0 scale-90 translate-y-2"
    >
      <button
        v-if="!isAtBottom && !isScrolling"
        type="button"
        class="absolute bottom-22 right-5 z-20 h-9 w-9 flex cursor-pointer items-center justify-center border border-[var(--border-default)] rounded-full bg-[var(--surface-elevated)] text-[var(--fg-primary)] shadow-[var(--shadow-md)] transition-transform active:scale-95 hover:scale-105"
        @click="scrollToBottom"
      >
        <span class="i-lucide-chevron-down h-4 w-4" />
      </button>
    </Transition>
  </div>
</template>
