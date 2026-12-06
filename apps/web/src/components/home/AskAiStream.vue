<script setup lang="ts">
import type { CoreRetrievalMessages, CoreRetrievalPhoto } from '@tg-search/core/types'

import type { ToolCallRecord } from '../../composables/useAIChat'
import type { SearchSelectionTarget } from './SearchResultsStream.vue'

import MarkdownRender from 'markstream-vue'

import { useLogger } from '@guiiai/logg'
import { useAccountStore, useAIChatStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed, nextTick, ref, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import PhotoSearchResults from '../PhotoSearchResults.vue'

import { useAIChatToolExecutors } from '../../composables/use-ai-chat-tool-executors'
import { useTheme } from '../../composables/use-theme'
import { useAIChatLogic } from '../../composables/useAIChat'
import { formatShortTime } from '../../utils/format-short-time'
import { Button } from '../ui/Button'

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
const { isDark } = useTheme()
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
    <!-- Answer column: large reading type, sources as numbered rows underneath -->
    <div ref="scrollContainer" class="no-scrollbar min-h-0 flex-1 overflow-y-auto px-1 pb-8 pt-2">
      <div class="space-y-8">
        <template v-for="(message, index) in messages" :key="message.id">
          <!-- First question is already shown in the top search input; only show subsequent follow-up questions -->
          <h2
            v-if="message.role === 'user' && index > 0"
            class="anim-rise px-3 pt-2 text-[17px] text-[var(--fg-primary)] font-semibold leading-[26px] tracking-[-0.01em]"
          >
            {{ message.content }}
          </h2>

          <!-- Assistant Synthesis -->
          <div
            v-else-if="message.role === 'assistant'"
            class="group space-y-5"
          >
            <div class="px-3">
              <p
                v-if="(isSearching || isLoading) && message.isStreaming && !message.content"
                class="flex items-center gap-2 text-[13.5px] text-[var(--fg-tertiary)]"
              >
                <span class="thinking-dot" />
                <span>{{ isSearching ? (searchStage || t('aiChat.searchingContext')) : t('aiChat.aiThinking') }}</span>
              </p>

              <div class="assistant-message max-w-none overflow-x-auto text-[16.5px] text-[var(--fg-primary)] leading-[29px] tracking-[-0.005em]">
                <MarkdownRender
                  :custom-id="`ask-folio-${message.id}`"
                  :content="message.content"
                  :final="!message.isStreaming"
                  :is-dark="isDark"
                  :smooth-streaming="true"
                />
              </div>

              <!-- Hover-only ghost actions (Copy / Retry) -->
              <div
                v-if="message.content.length > 0 && !message.isStreaming"
                class="mt-2.5 flex items-center gap-1 opacity-0 transition-opacity -ml-2 group-hover:opacity-100"
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  icon="i-lucide-copy"
                  @click="copyMessage(message.content)"
                >
                  {{ t('messages.copyText') }}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  icon="i-lucide-rotate-ccw"
                  @click="regenerateMessage(message.id)"
                >
                  {{ t('common.retry') }}
                </Button>
              </div>
            </div>

            <!-- Sources: the same numbers hang on the cited messages in the conversation sheet -->
            <div v-if="message.retrievedMessages && message.retrievedMessages.length > 0">
              <p class="px-3 pb-2 text-[11.5px] text-[var(--fg-tertiary)] font-medium tracking-[0.06em]">
                {{ t('summaryDialog.sources') }} · {{ message.retrievedMessages.length }}
              </p>

              <button
                v-for="(retrieved, idx) in message.retrievedMessages"
                :key="`${message.id}-src-${idx}`"
                type="button"
                class="source-row anim-rise"
                :class="isSourceActive(retrieved) ? 'is-selected' : ''"
                :style="{ '--i': idx }"
                @click="selectSource(retrieved)"
              >
                <span class="source-index">{{ idx + 1 }}</span>
                <span class="min-w-0 flex-1">
                  <span class="flex items-baseline gap-2 text-[12.5px] text-[var(--fg-tertiary)]">
                    <span class="min-w-0 truncate text-[13.5px] text-[var(--fg-primary)] font-semibold">
                      {{ retrieved.fromName || retrieved.chatName || `Chat ${retrieved.chatId}` }}
                    </span>
                    <span v-if="retrieved.fromName" class="min-w-0 truncate">
                      {{ retrieved.chatName || `Chat ${retrieved.chatId}` }}
                    </span>
                    <span class="ml-auto shrink-0 tabular-nums">{{ formatTime(retrieved.platformTimestamp) }}</span>
                  </span>
                  <span
                    v-if="retrieved.content"
                    class="line-clamp-1 mt-0.5 block text-[13px] text-[var(--fg-secondary)]"
                  >
                    {{ retrieved.content }}
                  </span>
                </span>
              </button>
            </div>

            <!-- Retrieved Photos -->
            <div
              v-if="message.retrievedPhotos && message.retrievedPhotos.length > 0"
              class="px-2"
            >
              <PhotoSearchResults
                :photos="message.retrievedPhotos"
                layout="grid"
                inline-select
                @select="selectPhoto"
              />
            </div>
          </div>
        </template>

        <p
          v-if="error"
          class="px-3 text-[13px] text-[var(--status-danger-fg)]"
        >
          {{ error }}
        </p>
      </div>
    </div>

    <!-- Follow-up capsule -->
    <div class="shrink-0 px-2 pb-1 pt-2">
      <div class="follow-up">
        <span class="i-lucide-corner-down-right h-4 w-4 shrink-0 text-[var(--fg-tertiary)]" />
        <input
          v-model="followUpInput"
          type="text"
          :placeholder="t('home.askPlaceholder')"
          :aria-label="t('home.askPlaceholder')"
          :disabled="isLoading"
          class="min-w-0 flex-1 border-0 bg-transparent text-[14px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-tertiary)]"
          @keydown.enter.prevent="submitFollowUp"
        >
        <button
          type="button"
          class="spring-press bg-gradient-accent h-8 w-8 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-white disabled:cursor-default disabled:opacity-35"
          :disabled="followUpInput.trim().length === 0 || isLoading"
          :aria-label="t('home.askAction')"
          @click="submitFollowUp"
        >
          <span class="i-lucide-arrow-up h-4 w-4" />
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.source-row {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
  padding: 10px 12px;
  border-radius: 14px;
  cursor: pointer;
  text-align: left;
  transition:
    background-color 0.2s,
    box-shadow 0.2s,
    transform 0.45s var(--spring);
}

.source-row:hover {
  background: var(--surface-hover);
  transform: translateX(3px);
}

.source-row.is-selected {
  background: var(--surface-panel);
  box-shadow: inset 0 0 0 1px var(--border-subtle);
}

.source-index {
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  height: 20px;
  margin-top: 1px;
  border-radius: 7px;
  background: color-mix(in srgb, var(--accent-2) 16%, transparent);
  color: var(--accent-2);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  transition:
    background-color 0.2s,
    color 0.2s,
    transform 0.4s var(--spring);
}

.source-row.is-selected .source-index,
.source-row:hover .source-index {
  background: var(--accent-2);
  color: #fff;
  transform: scale(1.12);
}

.follow-up {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 46px;
  padding: 0 7px 0 16px;
  border: 1px solid var(--border-subtle);
  border-radius: 9999px;
  background: var(--surface-panel);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  transition:
    border-color 0.2s,
    box-shadow 0.3s;
}

.follow-up:focus-within {
  border-color: var(--accent-2);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent-2) 16%, transparent);
}

.thinking-dot {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  background: var(--accent-gradient);
  animation: thinking-pulse 1.1s ease-in-out infinite;
}

@keyframes thinking-pulse {
  50% {
    opacity: 0.35;
    transform: scale(0.6);
  }
}
</style>
