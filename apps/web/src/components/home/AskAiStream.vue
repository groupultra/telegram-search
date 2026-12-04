<script setup lang="ts">
import type { CoreRetrievalMessages, CoreRetrievalPhoto } from '@tg-search/core/types'

import type { ToolCallRecord } from '../../composables/useAIChat'
import type { ContextTarget } from './ContextReaderPane.vue'

import MarkdownRender from 'markstream-vue'

import { useLogger } from '@guiiai/logg'
import { formatMessageTimestamp, useAccountStore, useAIChatStore } from '@tg-search/client'
import { useDark } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, ref, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import PhotoSearchResults from '../PhotoSearchResults.vue'

import { useAIChatToolExecutors } from '../../composables/use-ai-chat-tool-executors'
import { useAIChatLogic } from '../../composables/useAIChat'
import { ActionIcon } from '../ui/ActionIcon'

const props = withDefaults(defineProps<{
  selectedChatIds: number[]
  activeContext?: ContextTarget | null
}>(), {
  activeContext: null,
})

const emit = defineEmits<{
  selectContext: [target: ContextTarget]
}>()

const { t } = useI18n()
const isDark = useDark()
const router = useRouter()

const aiChatStore = useAIChatStore()
const { messages, isLoading, isSearching, searchStage, error } = storeToRefs(aiChatStore)
const { accountSettings } = storeToRefs(useAccountStore())

const scrollContainer = ref<HTMLElement | null>(null)
const selectedChatIdsRef = toRef(props, 'selectedChatIds')
const toolExecutors = useAIChatToolExecutors({ selectedChatIds: selectedChatIdsRef })
const aiChatLogic = useAIChatLogic()

const isApiConfigured = computed(() => accountSettings.value.llm.apiKey.trim().length > 0)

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

function selectRetrievedMessage(retrieved: CoreRetrievalMessages) {
  emit('selectContext', {
    chatId: String(retrieved.chatId),
    messageId: String(retrieved.platformMessageId),
    messageUuid: retrieved.uuid,
    chatName: retrieved.chatName ?? undefined,
  })
}

function selectRetrievedPhoto(photo: CoreRetrievalPhoto) {
  if (!photo.chatId || !photo.platformMessageId)
    return
  emit('selectContext', {
    chatId: String(photo.chatId),
    messageId: String(photo.platformMessageId),
    messageUuid: photo.messageId ?? undefined,
  })
}

function isCitationActive(retrieved: CoreRetrievalMessages) {
  return props.activeContext?.chatId === String(retrieved.chatId)
    && props.activeContext?.messageId === String(retrieved.platformMessageId)
}

function copyMessage(content: string) {
  void navigator.clipboard.writeText(content)
  toast.success(t('aiChat.copiedToClipboard'))
}

function regenerateMessage(id: string) {
  aiChatStore.updateAssistantMessage(id, '', [], undefined, true, [])
  void ask('', id)
}

function deleteMessage(id: string) {
  aiChatStore.deleteAssistantMessage(id)
}

defineExpose({ ask })
</script>

<template>
  <div ref="scrollContainer" class="mx-auto max-w-3xl px-5 py-6 md:px-8">
    <div class="space-y-8">
      <div
        v-for="message in messages"
        :key="message.id"
        class="group"
      >
        <!-- User Query as Clean Editorial Heading (no chat bubble chrome) -->
        <h2
          v-if="message.role === 'user'"
          class="border-t border-[var(--border-subtle)] pt-6 text-[19px] text-[var(--fg-primary)] font-medium leading-snug tracking-[-0.02em] first:border-t-0 first:pt-0"
        >
          {{ message.content }}
        </h2>

        <!-- Assistant Editorial Synthesis -->
        <div v-else class="mt-4 space-y-5">
          <!-- Streaming status -->
          <div
            v-if="(isSearching || isLoading) && message.isStreaming && !message.content"
            class="inline-flex items-center gap-2 text-xs text-[var(--fg-tertiary)]"
          >
            <span class="i-lucide-loader-2 h-3.5 w-3.5 animate-spin text-[var(--accent-soft-fg)]" />
            <span>{{ isSearching ? (searchStage || t('aiChat.searchingContext')) : t('aiChat.aiThinking') }}</span>
          </div>

          <!-- Editorial Markdown Body -->
          <div class="assistant-message max-w-none overflow-x-auto text-[14.5px] text-[var(--fg-primary)] leading-[1.72]">
            <MarkdownRender
              :custom-id="`ask-home-${message.id}`"
              :content="message.content"
              :final="!message.isStreaming"
              :is-dark="isDark"
              :smooth-streaming="true"
            />
          </div>

          <!-- Retrieved Sources (flat clickable list -> opens right-side Context Reader!) -->
          <div
            v-if="message.retrievedMessages && message.retrievedMessages.length > 0"
            class="border-t border-[var(--border-subtle)] pt-4 space-y-2"
          >
            <p class="text-[11px] text-[var(--fg-tertiary)] font-medium tracking-[0.06em] uppercase">
              {{ t('summaryDialog.sources') }} ({{ message.retrievedMessages.length }})
            </p>

            <div class="divide-y divide-[var(--border-subtle)]/60">
              <button
                v-for="(retrieved, idx) in message.retrievedMessages"
                :key="`${message.id}-src-${idx}`"
                type="button"
                class="w-full cursor-pointer rounded-[8px] px-2.5 py-2 text-left text-xs transition-colors -mx-2.5"
                :class="isCitationActive(retrieved)
                  ? 'bg-[var(--surface-muted)]'
                  : 'hover:bg-[var(--surface-hover)]'"
                @click="selectRetrievedMessage(retrieved)"
              >
                <div class="flex items-baseline justify-between gap-2">
                  <div class="min-w-0 flex items-center gap-1.5">
                    <span class="shrink-0 text-[10px] text-[var(--fg-quaternary)] font-mono tabular-nums">[{{ idx + 1 }}]</span>
                    <span v-if="retrieved.chatName" class="truncate text-[var(--fg-primary)] font-medium">
                      {{ retrieved.chatName }}
                    </span>
                    <span class="shrink-0 text-[11px] text-[var(--fg-quaternary)] tabular-nums">
                      {{ formatMessageTimestamp(retrieved.platformTimestamp) }}
                    </span>
                  </div>
                  <span v-if="retrieved.similarity" class="shrink-0 text-[11px] text-[var(--fg-tertiary)] tabular-nums">
                    {{ (retrieved.similarity * 100).toFixed(0) }}%
                  </span>
                </div>
                <p class="line-clamp-2 mt-0.5 text-[var(--fg-secondary)]">
                  {{ retrieved.content || '[Media]' }}
                </p>
              </button>
            </div>
          </div>

          <!-- Retrieved Photos (borderless -> opens Context Reader) -->
          <div
            v-if="message.retrievedPhotos && message.retrievedPhotos.length > 0"
            class="border-t border-[var(--border-subtle)] pt-4 space-y-2"
          >
            <p class="text-[11px] text-[var(--fg-tertiary)] font-medium tracking-[0.06em] uppercase">
              {{ t('aiChat.retrievedPhotos') }} ({{ message.retrievedPhotos.length }})
            </p>
            <PhotoSearchResults
              :photos="message.retrievedPhotos"
              inline-select
              @select="selectRetrievedPhoto"
            />
          </div>

          <!-- Subtle Debug Disclosure + Actions Row -->
          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div
              v-if="message.content.length !== 0 && !message.isStreaming"
              class="flex items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100"
            >
              <ActionIcon
                icon="i-lucide-copy"
                size="sm"
                :title="t('messages.copyText')"
                @click="copyMessage(message.content)"
              />
              <ActionIcon
                icon="i-lucide-rotate-ccw"
                size="sm"
                :title="t('aiChat.regeneratedMessage')"
                @click="regenerateMessage(message.id)"
              />
              <ActionIcon
                icon="i-lucide-trash-2"
                size="sm"
                danger
                :title="t('aiChat.deletedMessage')"
                @click="deleteMessage(message.id)"
              />
            </div>

            <details v-if="message.debugInfo?.toolCalls?.length" class="text-[11px] text-[var(--fg-quaternary)]">
              <summary class="cursor-pointer list-none hover:text-[var(--fg-secondary)]">
                {{ message.debugInfo.toolCalls.length }} tools ·
                {{ message.debugInfo.toolCalls.reduce((sum, item) => sum + (item.duration || 0), 0) }}ms
              </summary>
              <div class="mt-2 space-y-1.5">
                <div
                  v-for="(tool, idx) in message.debugInfo.toolCalls"
                  :key="`tool-${idx}`"
                  class="border-l-2 border-[var(--border-subtle)] pl-2.5 text-[11px] text-[var(--fg-secondary)] font-mono"
                >
                  {{ tool.name }}
                  <span v-if="tool.duration" class="text-[var(--fg-quaternary)]"> ({{ tool.duration }}ms)</span>
                </div>
              </div>
            </details>
          </div>
        </div>
      </div>

      <div
        v-if="error"
        class="flex items-center gap-2 text-xs text-[var(--status-danger-fg)]"
      >
        <span class="i-lucide-alert-circle h-3.5 w-3.5 shrink-0" />
        <span>{{ error }}</span>
      </div>
    </div>
  </div>
</template>
