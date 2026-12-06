<script setup lang="ts">
import type { CoreMessage } from '@tg-search/core'

import type { LLMMessage } from '../composables/useAIChat'

import MarkdownRender from 'markstream-vue'

import { useAccountStore, useBridge } from '@tg-search/client'
import { CoreEventType } from '@tg-search/core'
import { useDateFormat } from '@vueuse/core'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import { useTheme } from '../composables/use-theme'
import { useAIChatLogic } from '../composables/useAIChat'
import { useSummarizeStore } from '../stores/summarize'
import { Button } from './ui/Button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/Dialog'
import { Segmented } from './ui/Segmented'

type SummaryMode = 'unread' | 'today' | 'last24h'

const props = defineProps<{
  chatId: string
}>()

const { t } = useI18n()
const { isDark } = useTheme()
const router = useRouter()

const isOpen = ref(false)
const bridge = useBridge()
const account = useAccountStore()
const aiChatLogic = useAIChatLogic()
const summarizeStore = useSummarizeStore()
const activeMode = ref<SummaryMode>('unread')

const session = computed(() => summarizeStore.getSession(props.chatId))

const modeOptions = computed(() => [
  { value: 'unread' as SummaryMode, label: t('summaryDialog.tabUnread'), icon: 'i-lucide-mail-open' },
  { value: 'today' as SummaryMode, label: t('summaryDialog.tabToday'), icon: 'i-lucide-calendar-days' },
  { value: 'last24h' as SummaryMode, label: t('summaryDialog.tabLast24h'), icon: 'i-lucide-clock-3' },
])

async function open() {
  isOpen.value = true
  if (session.value.content || session.value.sourceMessages.length > 0)
    return
  await triggerGenerate('unread', true)
}

async function triggerGenerate(mode: SummaryMode, autoFallbackWhenNoUnread = false) {
  activeMode.value = mode
  await fetchSummaryAndGenerate(mode, autoFallbackWhenNoUnread)
}

async function fetchSummaryAndGenerate(mode: SummaryMode, autoFallbackWhenNoUnread = false) {
  summarizeStore.setLoading(props.chatId, true)
  summarizeStore.setSummary(props.chatId, '', [], { mode: 'none' })
  summarizeStore.setSourceMessages(props.chatId, [], { mode: 'none' })

  bridge.sendEvent(CoreEventType.MessageFetchSummary, {
    chatId: props.chatId,
    mode,
    limit: 1000,
  })

  try {
    const data = await bridge.waitForEvent(CoreEventType.MessageSummaryData)
    summarizeStore.setSourceMessages(props.chatId, data.messages, { mode: data.mode })

    if (data.messages.length === 0) {
      if (autoFallbackWhenNoUnread && mode === 'unread') {
        toast.info(t('summaryDialog.autoFallbackToLast24h'))
        await triggerGenerate('last24h', false)
        return
      }

      toast.info(t('summaryDialog.noMessagesToSummarize'))
      summarizeStore.setLoading(props.chatId, false)
      summarizeStore.setSummary(props.chatId, t('summaryDialog.noMessagesToSummarizeDescription'), [], { mode: 'none' })
      return
    }

    await generateSummary(data.messages, { mode: data.mode })
  }
  catch (e) {
    toast.error(t('summaryDialog.fetchFailed'))
    summarizeStore.setLoading(props.chatId, false)
    console.error(e)
  }
}

async function generateSummary(messages: CoreMessage[], meta?: { mode?: SummaryMode }) {
  const settings = account.accountSettings?.llm
  const apiKey = settings?.apiKey

  if (!apiKey) {
    toast.error(t('summaryDialog.noApiKey'))
    summarizeStore.setSummary(props.chatId, t('summaryDialog.configureApiKey'), messages, meta)
    summarizeStore.setLoading(props.chatId, false)
    return
  }

  const baseURL = settings?.apiBase || 'https://api.openai.com/v1'
  const model = settings?.model || 'gpt-4o-mini'

  const content = messages.map((m) => {
    const name = m.fromName || (m.fromId ? t('summaryDialog.userWithId', { id: m.fromId }) : t('common.unknown'))
    return `${name}: ${m.content}`
  }).join('\n')

  const llmConfig = {
    apiKey,
    apiBase: baseURL,
    model,
    temperature: settings?.temperature,
    maxTokens: settings?.maxTokens,
  }

  const llmMessages: LLMMessage[] = [
    {
      role: 'system',
      content: 'You are a helpful assistant. Summarize the following telegram messages concisely with Chinese.',
    },
    {
      role: 'user',
      content,
    },
  ]

  try {
    summarizeStore.setSummary(props.chatId, '', messages, meta)
    summarizeStore.setLoading(props.chatId, true)

    await aiChatLogic.streamSimpleText(llmConfig, llmMessages, (delta) => {
      summarizeStore.appendSummary(props.chatId, delta)
    })
    summarizeStore.setLoading(props.chatId, false)
  }
  catch (e) {
    console.error(e)
    toast.error(t('summaryDialog.summaryFailed'))
    summarizeStore.appendSummary(props.chatId, `\n${t('summaryDialog.summaryFailedNote')}`)
    summarizeStore.setLoading(props.chatId, false)
  }
}

async function markRead() {
  bridge.sendEvent(CoreEventType.MessageRead, { chatId: props.chatId })
  toast.success(t('summaryDialog.messagesMarkedRead'))
  isOpen.value = false
}

function goToMessage(msg: CoreMessage) {
  isOpen.value = false
  router.push({
    path: `/chat/${props.chatId}`,
    query: { messageId: msg.platformMessageId },
  })
}

function formatTime(timestamp: number) {
  return useDateFormat(timestamp * 1000, 'HH:mm').value
}

const canMarkRead = computed(() => {
  return !session.value.isLoading && !!session.value.content && session.value.mode === 'unread'
})
</script>

<template>
  <Dialog v-model:open="isOpen">
    <slot :open="open" />

    <DialogContent class="h-[80vh] max-w-4xl flex flex-col gap-0 overflow-hidden p-0">
      <DialogHeader class="shrink-0 border-b border-[var(--border-subtle)] px-5 py-4">
        <div class="flex flex-wrap items-center justify-between gap-3 pr-8">
          <DialogTitle class="text-[15px] text-[var(--fg-primary)] font-semibold">
            {{ t('summaryDialog.title') }}
          </DialogTitle>
          <Segmented
            :model-value="activeMode"
            :options="modeOptions"
            :disabled="session.isLoading"
            size="sm"
            @update:model-value="(v) => triggerGenerate(v)"
          />
        </div>
        <DialogDescription class="sr-only">
          {{ t('summaryDialog.title') }}
        </DialogDescription>
      </DialogHeader>

      <div class="min-h-0 flex flex-1 flex-col overflow-hidden md:flex-row">
        <!-- Summary Column -->
        <div class="min-h-0 flex flex-1 flex-col overflow-hidden p-5">
          <div class="mb-3 flex items-center gap-1.5 text-xs text-[var(--fg-tertiary)] font-semibold tracking-[0.05em] uppercase">
            <span class="i-lucide-sparkles h-3.5 w-3.5 text-[var(--accent-soft-fg)]" />
            <span>{{ t('summaryDialog.summary') }}</span>
          </div>

          <div v-if="session.isLoading && !session.content" class="animate-pulse pt-2 space-y-3">
            <div class="h-3.5 w-3/4 rounded bg-[var(--surface-muted)]" />
            <div class="h-3.5 w-1/2 rounded bg-[var(--surface-muted)]" />
            <div class="h-3.5 w-5/6 rounded bg-[var(--surface-muted)]" />
          </div>
          <div v-else class="flex-1 overflow-y-auto pr-2 text-sm text-[var(--fg-primary)]">
            <MarkdownRender
              :custom-id="`unread-summary-${props.chatId}`"
              :content="session.content"
              :final="!session.isLoading"
              :is-dark="isDark"
              :smooth-streaming="true"
            />
          </div>
        </div>

        <!-- Sources Column -->
        <div class="w-full flex shrink-0 flex-col overflow-hidden border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)] md:w-76 md:border-l md:border-t-0">
          <div class="shrink-0 border-b border-[var(--border-subtle)] px-4 py-2.5 text-xs text-[var(--fg-tertiary)] font-semibold">
            {{ t('summaryDialog.sources') }} ({{ session.sourceMessages.length }})
          </div>
          <div class="flex-1 overflow-y-auto p-2 space-y-1">
            <div v-if="session.sourceMessages.length === 0" class="py-10 text-center text-xs text-[var(--fg-tertiary)]">
              {{ t('summaryDialog.noSources') }}
            </div>
            <button
              v-for="msg in session.sourceMessages"
              :key="msg.uuid"
              type="button"
              class="w-full cursor-pointer rounded-[8px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--surface-hover)]"
              @click="goToMessage(msg)"
            >
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="truncate text-[var(--fg-primary)] font-medium">{{ msg.fromName || msg.fromId }}</span>
                <span class="shrink-0 text-[10.5px] text-[var(--fg-quaternary)] tabular-nums">{{ formatTime(msg.platformTimestamp) }}</span>
              </div>
              <p class="line-clamp-2 mt-0.5 text-xs text-[var(--fg-tertiary)]">
                {{ msg.content }}
              </p>
            </button>
          </div>
        </div>
      </div>

      <DialogFooter class="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)] px-5 py-3">
        <Button variant="outline" @click="isOpen = false">
          {{ t('summaryDialog.close') }}
        </Button>
        <Button
          variant="primary"
          icon="i-lucide-check"
          :disabled="!canMarkRead"
          @click="markRead"
        >
          {{ t('summaryDialog.markAsRead', { count: session.sourceMessages.length }) }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
