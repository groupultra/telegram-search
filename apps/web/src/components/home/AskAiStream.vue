<script setup lang="ts">
import type { CoreRetrievalMessages, CoreRetrievalPhoto } from '@tg-search/core/types'

import type { ToolCallRecord } from '../../composables/useAIChat'
import type { SearchSelectionTarget } from './SearchResultsStream.vue'

import MarkdownRender from 'markstream-vue'

import { useLogger } from '@guiiai/logg'
import { useAccountStore, useAIChatStore } from '@tg-search/client'
import { useDark } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, ref, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import PhotoSearchResults from '../PhotoSearchResults.vue'

import { useAIChatToolExecutors } from '../../composables/use-ai-chat-tool-executors'
import { useAIChatLogic } from '../../composables/useAIChat'
import { formatShortTime } from '../../utils/format-short-time'

const props = withDefaults(defineProps<{
  selectedChatIds: number[]
  activeTarget?: SearchSelectionTarget | null
}>(), {
  activeTarget: null,
})

const emit = defineEmits<{
  selectTarget: [target: SearchSelectionTarget]
  sourcesUpdated: [citations: CoreRetrievalMessages[]]
}>()

const { t, locale } = useI18n()
const isDark = useDark()
const router = useRouter()

const aiChatStore = useAIChatStore()
const { messages, isLoading, isSearching, searchStage, error } = storeToRefs(aiChatStore)
const { accountSettings } = storeToRefs(useAccountStore())

const scrollContainer = ref<HTMLElement | null>(null)
const followUpInput = ref('')
const selectedChatIdsRef = toRef(props, 'selectedChatIds')
const toolExecutors = useAIChatToolExecutors({ selectedChatIds: selectedChatIdsRef })
const aiChatLogic = useAIChatLogic()

const isApiConfigured = computed(() => accountSettings.value.llm.apiKey.trim().length > 0)

const latestCitations = computed<CoreRetrievalMessages[]>(() => {
  for (let i = messages.value.length - 1; i >= 0; i -= 1) {
    const retrieved = messages.value[i]?.retrievedMessages
    if (retrieved && retrieved.length > 0)
      return retrieved
  }
  return []
})

watch(latestCitations, (list) => {
  emit('sourcesUpdated', list)
}, { immediate: true })

function scrollToBottom() {
  if (scrollContainer.value) {
    scrollContainer.value.scrollTop = scrollContainer.value.scrollHeight
  }
}

watch(() => messages.value.length, async () => {
  await nextTick()
  scrollToBottom()
})

async function ask(question: string, assistantId?: string) {
  if (!isApiConfigured.value) {
    toast.error(t('aiChat.configureApi'))
    void router.push('/settings')
    return
  }

  const trimmed = question.trim()
  if (trimmed) {
    aiChatStore.addUserMessage(trimmed)
  }

  aiChatStore.setLoading(true)
  aiChatStore.clearError()

  try {
    const llmConfig = accountSettings.value!.llm!
    const allRetrievedMessages: CoreRetrievalMessages[] = []
    const allRetrievedPhotos: CoreRetrievalPhoto[] = []
    const toolCalls: ToolCallRecord[] = []

    const searchMessagesExecutor = async (...args: Parameters<typeof toolExecutors.searchMessages>) => {
      const results = await toolExecutors.searchMessages(...args)
      allRetrievedMessages.push(...results)
      return results
    }

    const retrieveContextExecutor = async (...args: Parameters<typeof toolExecutors.retrieveContext>) => {
      const results = await toolExecutors.retrieveContext(...args)
      allRetrievedMessages.push(...results)
      return results
    }

    const getDialogsExecutor = (...args: Parameters<typeof toolExecutors.getDialogs>) => {
      return toolExecutors.getDialogs(...args)
    }

    const searchPhotosExecutor = async (...args: Parameters<typeof toolExecutors.searchPhotos>) => {
      const results = await toolExecutors.searchPhotos(...args)
      allRetrievedPhotos.push(...results)
      return results
    }

    const chatNoteExecutor = (...args: Parameters<typeof toolExecutors.chatNote>) => {
      return toolExecutors.chatNote(...args)
    }

    const searchMessagesTool = await aiChatLogic.createSearchMessagesTool(searchMessagesExecutor)
    const retrieveContextTool = await aiChatLogic.createRetrieveContextTool(retrieveContextExecutor)
    const getDialogsTool = await aiChatLogic.createGetDialogsTool(getDialogsExecutor)
    const searchPhotosTool = await aiChatLogic.createSearchPhotosTool(searchPhotosExecutor)
    const chatNoteTool = await aiChatLogic.createChatNoteTool(chatNoteExecutor)

    const systemPrompt = aiChatLogic.buildSystemPrompt()
    const conversationHistory = messages.value
      .filter(msg => msg.role !== 'user' || msg.content !== trimmed)
      .slice(-10)
      .map(msg => ({ role: msg.role, content: msg.content }))

    const llmMessages = [
      { role: 'system' as const, content: systemPrompt },
      ...conversationHistory,
    ]
    if (trimmed) {
      llmMessages.push({ role: 'user' as const, content: trimmed })
    }

    const currentAssistantId = assistantId || aiChatStore.addAssistantMessage()
    let accumulatedContent = ''

    await aiChatLogic.callLLMWithTools(
      llmConfig,
      llmMessages,
      [searchMessagesTool, retrieveContextTool, getDialogsTool, searchPhotosTool, chatNoteTool],
      (toolCall) => {
        toolCalls.push(toolCall)
        if (toolCall.name === 'searchMessages')
          aiChatStore.setSearching(true, 'Searching messages...')
        else if (toolCall.name === 'retrieveContext')
          aiChatStore.setSearching(true, 'Retrieving context...')
        else if (toolCall.name === 'getDialogs')
          aiChatStore.setSearching(true, 'Fetching dialogs...')
        else if (toolCall.name === 'searchPhotos')
          aiChatStore.setSearching(true, 'Searching photos...')
        else if (toolCall.name === 'chatNote')
          aiChatStore.setSearching(true, 'Adding note...')
        useLogger('composables:ai-chat').withFields({ toolCall }).log('onToolCall')
      },
      (toolName, result, duration) => {
        const toolCall = toolCalls.find(tc => tc.name === toolName && !tc.duration)
        if (toolCall) {
          toolCall.duration = duration
          toolCall.output = JSON.parse(result)
        }
      },
      (delta) => {
        aiChatStore.setSearching(false)
        accumulatedContent += delta
        const debugInfo = { needsRAG: toolCalls.length > 0, searchQuery: '', toolCalls }
        aiChatStore.updateAssistantMessage(currentAssistantId, accumulatedContent, allRetrievedMessages, debugInfo, undefined, allRetrievedPhotos)
        void nextTick().then(scrollToBottom)
      },
      (totalUsage) => {
        aiChatStore.setSearching(false)
        const debugInfo = {
          needsRAG: toolCalls.length > 0,
          searchQuery: '',
          toolCalls: [
            ...toolCalls,
            {
              name: 'generateResponse',
              description: 'Generate final response',
              timestamp: Date.now(),
              usage: totalUsage,
            },
          ],
        }
        aiChatStore.updateAssistantMessage(currentAssistantId, accumulatedContent, allRetrievedMessages, debugInfo, undefined, allRetrievedPhotos)
        aiChatStore.completeAssistantMessage(currentAssistantId)
      },
    )
  }
  catch (err) {
    const errorMessage = err instanceof Error ? err.message : t('errors.unknownError')
    aiChatStore.setError(errorMessage)
    toast.error(errorMessage)
  }
  finally {
    aiChatStore.setLoading(false)
    aiChatStore.setSearching(false)
  }
}

function submitFollowUp() {
  const q = followUpInput.value.trim()
  if (!q || isLoading.value)
    return
  followUpInput.value = ''
  void ask(q)
}

function selectSource(retrieved: CoreRetrievalMessages) {
  emit('selectTarget', {
    chatId: String(retrieved.chatId),
    messageId: String(retrieved.platformMessageId),
    messageUuid: retrieved.uuid,
    chatName: retrieved.chatName ?? undefined,
  })
}

function selectPhoto(photo: CoreRetrievalPhoto) {
  if (!photo.chatId || !photo.platformMessageId)
    return
  emit('selectTarget', {
    chatId: String(photo.chatId),
    messageId: String(photo.platformMessageId),
    messageUuid: photo.messageId ?? undefined,
  })
}

function isSourceActive(retrieved: CoreRetrievalMessages) {
  return props.activeTarget?.chatId === String(retrieved.chatId)
    && props.activeTarget?.messageId === String(retrieved.platformMessageId)
}

function formatTime(ts: number) {
  return formatShortTime(ts, { locale: locale.value, yesterdayLabel: t('nav.yesterday') })
}

function copyMessage(content: string) {
  void navigator.clipboard.writeText(content)
  toast.success(t('aiChat.copiedToClipboard'))
}

function regenerateMessage(id: string) {
  aiChatStore.updateAssistantMessage(id, '', [], undefined, true, [])
  void ask('', id)
}

defineExpose({ ask })
</script>

<template>
  <div class="min-h-0 flex flex-1 flex-col overflow-hidden">
    <!-- Editorial Q&A scroll column -->
    <div ref="scrollContainer" class="min-h-0 flex-1 overflow-y-auto pb-8 pt-6">
      <div class="space-y-8">
        <template v-for="(message, index) in messages" :key="message.id">
          <!-- First question is already shown in the top search input; only show subsequent follow-up questions -->
          <h2
            v-if="message.role === 'user' && index > 0"
            class="px-5 pt-4 text-[15px] text-[var(--fg-primary)] font-medium leading-[24px] md:pl-[96px] md:pr-[64px]"
          >
            {{ message.content }}
          </h2>

          <!-- Assistant Synthesis -->
          <div
            v-else-if="message.role === 'assistant'"
            class="group space-y-5"
          >
            <div class="px-5 md:pl-[96px] md:pr-[64px]">
              <p
                v-if="(isSearching || isLoading) && message.isStreaming && !message.content"
                class="text-[13px] text-[var(--fg-tertiary)]"
              >
                {{ isSearching ? (searchStage || t('aiChat.searchingContext')) : t('aiChat.aiThinking') }}
              </p>

              <div class="assistant-message max-w-none overflow-x-auto text-[15px] text-[var(--fg-primary)] leading-[24px]">
                <MarkdownRender
                  :custom-id="`ask-folio-${message.id}`"
                  :content="message.content"
                  :final="!message.isStreaming"
                  :is-dark="isDark"
                  :smooth-streaming="true"
                />
              </div>

              <!-- Hover-only text actions (Copy / Retry) -->
              <div
                v-if="message.content.length > 0 && !message.isStreaming"
                class="mt-3 flex items-center gap-4 text-[12px] text-[var(--fg-tertiary)] opacity-0 transition-opacity group-hover:opacity-100"
              >
                <button
                  type="button"
                  class="cursor-pointer transition-colors hover:text-[var(--fg-primary)]"
                  @click="copyMessage(message.content)"
                >
                  {{ t('messages.copyText') }}
                </button>
                <button
                  type="button"
                  class="cursor-pointer transition-colors hover:text-[var(--fg-primary)]"
                  @click="regenerateMessage(message.id)"
                >
                  {{ t('common.retry') }}
                </button>
              </div>
            </div>

            <!-- Compact 1-line sources: "1 · Design Team · Dec 3" (no scores, no brackets, no telemetry) -->
            <div v-if="message.retrievedMessages && message.retrievedMessages.length > 0" class="space-y-1">
              <p class="px-5 pb-1 text-[12px] text-[var(--fg-tertiary)] md:pl-[96px] md:pr-[64px]">
                {{ t('summaryDialog.sources') }}
              </p>

              <button
                v-for="(retrieved, idx) in message.retrievedMessages"
                :key="`${message.id}-src-${idx}`"
                type="button"
                class="w-full flex cursor-pointer items-baseline gap-2.5 px-5 py-2 text-left text-[13px] transition-colors md:pl-[96px] md:pr-[64px]"
                :class="isSourceActive(retrieved)
                  ? 'bg-[var(--surface-subtle)] text-[var(--fg-primary)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--surface-subtle)]/60 hover:text-[var(--fg-primary)]'"
                @click="selectSource(retrieved)"
              >
                <span class="w-3 shrink-0 text-[12px] text-[var(--accent-soft-fg)] font-medium tabular-nums">{{ idx + 1 }}</span>
                <span class="min-w-0 flex-1 truncate">
                  <span class="font-medium">{{ retrieved.chatName || `Chat ${retrieved.chatId}` }}</span>
                  <span class="text-[var(--fg-tertiary)]"> · {{ formatTime(retrieved.platformTimestamp) }}</span>
                </span>
              </button>
            </div>

            <!-- Retrieved Photos -->
            <div
              v-if="message.retrievedPhotos && message.retrievedPhotos.length > 0"
              class="px-5 md:pl-[96px] md:pr-[64px]"
            >
              <PhotoSearchResults
                :photos="message.retrievedPhotos"
                inline-select
                @select="selectPhoto"
              />
            </div>
          </div>
        </template>

        <p
          v-if="error"
          class="px-5 text-[13px] text-[var(--status-danger-fg)] md:pl-[96px] md:pr-[64px]"
        >
          {{ error }}
        </p>
      </div>
    </div>

    <!-- Bottom follow-up underline input (anchored to left 720px page, x=96..656) -->
    <div class="shrink-0 px-5 pb-5 pt-2 md:pl-[96px] md:pr-[64px]">
      <div class="flex items-center gap-3 border-b border-[var(--border-subtle)] pb-2 transition-colors focus-within:border-[var(--fg-primary)]">
        <input
          v-model="followUpInput"
          type="text"
          :placeholder="t('home.askPlaceholder')"
          :disabled="isLoading"
          class="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-quaternary)] disabled:opacity-50"
          @keydown.enter.prevent="submitFollowUp"
        >
        <button
          v-if="followUpInput.trim().length > 0 && !isLoading"
          type="button"
          class="h-7 w-7 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--accent-solid)] text-[var(--accent-fg)] transition-opacity hover:opacity-90"
          @click="submitFollowUp"
        >
          <span class="i-lucide-arrow-up h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  </div>
</template>
