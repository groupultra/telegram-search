<script setup lang="ts">
import type { CoreRetrievalMessages, CoreRetrievalPhoto } from '@tg-search/core/types'

import type { ToolCallRecord } from '../composables/useAIChat'

import MarkdownRender from 'markstream-vue'

import { useLogger } from '@guiiai/logg'
import { useAccountStore, useAIChatStore, useChatStore } from '@tg-search/client'
import { useDark } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'

import ChatSelector from '../components/ChatSelector.vue'
import PhotoSearchResults from '../components/PhotoSearchResults.vue'

import { ActionIcon } from '../components/ui/ActionIcon'
import { Button } from '../components/ui/Button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/Dialog'
import { MessageComposer } from '../components/ui/MessageComposer'
import { Tag } from '../components/ui/Tag'
import { useAIChatToolExecutors } from '../composables/use-ai-chat-tool-executors'
import { useAIChatLogic } from '../composables/useAIChat'

const props = withDefaults(defineProps<{
  chatIds?: number[]
  isDrawer?: boolean
}>(), {
  chatIds: () => [],
  isDrawer: false,
})

const emit = defineEmits<{
  close: []
}>()

const { t } = useI18n()
const isDark = useDark()
const router = useRouter()
const route = useRoute()

const aiChatStore = useAIChatStore()
const { messages, isLoading, isSearching, searchStage, error } = storeToRefs(aiChatStore)

const { accountSettings } = storeToRefs(useAccountStore())

const messageInput = ref('')
const messagesContainer = ref<HTMLElement>()

const chatStore = useChatStore()
const { chats } = storeToRefs(chatStore)

const isScopeSelectorOpen = ref(false)
const selectedChatIds = ref<number[]>([])
const tempSelectedChatIds = ref<number[]>([])
const activeChatId = ref<number | null>(null)
const toolExecutors = useAIChatToolExecutors({ selectedChatIds })

watch(isScopeSelectorOpen, (open) => {
  if (open) {
    tempSelectedChatIds.value = [...selectedChatIds.value]
  }
})

watch(selectedChatIds, (ids) => {
  if (!isScopeSelectorOpen.value) {
    return
  }
  tempSelectedChatIds.value = [...ids]
}, { deep: true })

function confirmFilter() {
  selectedChatIds.value = [...tempSelectedChatIds.value]
  isScopeSelectorOpen.value = false
}

function cancelFilter() {
  isScopeSelectorOpen.value = false
}

function clearFilter() {
  tempSelectedChatIds.value = []
}

const filteredChatsCount = computed(() => selectedChatIds.value.length)
const configuredModel = computed(() => accountSettings.value?.llm?.model || '')
const aiChatLogic = useAIChatLogic()

const isApiConfigured = computed(() => {
  return accountSettings.value.llm.apiKey.trim().length > 0
})

watch(() => messages.value.length, async () => {
  await nextTick()
  scrollToBottom()
})

function scrollToBottom() {
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
  }
}

async function sendMessage() {
  if (!messageInput.value.trim()) {
    return
  }
  const message = messageInput.value.trim()
  messageInput.value = ''
  await generateMessage(message)
}

async function generateMessage(message: string, assistantId?: string) {
  if (!isApiConfigured.value) {
    toast.error(t('aiChat.configureApi'))
    router.push('/settings')
    return
  }
  if (message.trim()) {
    aiChatStore.addUserMessage(message)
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
      .filter(msg => msg.role !== 'user' || msg.content !== message)
      .slice(-10)
      .map(msg => ({
        role: msg.role,
        content: msg.content,
      }))

    const llmMessages = [
      { role: 'system' as const, content: systemPrompt },
      ...conversationHistory,
    ]
    if (message.trim()) {
      llmMessages.push({ role: 'user' as const, content: message })
    }

    const currentAssistantId = assistantId || aiChatStore.addAssistantMessage()
    let accumulatedContent = ''

    await aiChatLogic.callLLMWithTools(
      llmConfig,
      llmMessages,
      [searchMessagesTool, retrieveContextTool, getDialogsTool, searchPhotosTool, chatNoteTool],
      (toolCall) => {
        toolCalls.push(toolCall)
        if (toolCall.name === 'searchMessages') {
          aiChatStore.setSearching(true, `Searching messages...`)
        }
        else if (toolCall.name === 'retrieveContext') {
          aiChatStore.setSearching(true, `Retrieving context...`)
        }
        else if (toolCall.name === 'getDialogs') {
          aiChatStore.setSearching(true, `Fetching dialogs...`)
        }
        else if (toolCall.name === 'searchPhotos') {
          aiChatStore.setSearching(true, `Searching photos...`)
        }
        else if (toolCall.name === 'chatNote') {
          aiChatStore.setSearching(true, `Adding note...`)
        }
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
        const debugInfo = {
          needsRAG: toolCalls.length > 0,
          searchQuery: '',
          toolCalls,
        }
        aiChatStore.updateAssistantMessage(currentAssistantId, accumulatedContent, allRetrievedMessages, debugInfo, undefined, allRetrievedPhotos)
        nextTick().then(scrollToBottom)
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

function viewMessageInChat(chatId: string, platformMessageId: string) {
  const messageId = Number.parseInt(platformMessageId, 10)
  if (Number.isNaN(messageId)) {
    toast.error('Invalid message ID')
    return
  }
  router.push(`/chat/${chatId}?messageId=${messageId}`)
}

function copyMessage(content: string) {
  navigator.clipboard.writeText(content)
  toast.success(t('aiChat.copiedToClipboard'))
}

function regenerateMessage(id: string) {
  aiChatStore.updateAssistantMessage(id, '', [], undefined, true, [])
  generateMessage('', id)
  toast.success(t('aiChat.regeneratedMessage'))
}

function deleteMessage(id: string) {
  aiChatStore.deleteAssistantMessage(id)
  toast.success(t('aiChat.deletedMessage'))
}

function parseChatIdsFromQuery(queryValue: string | (string | null)[] | null | undefined): number[] {
  const raw = Array.isArray(queryValue)
    ? queryValue.join(',')
    : (queryValue ?? '')

  const ids = raw
    .split(',')
    .map(item => Number.parseInt(item.trim(), 10))
    .filter(id => Number.isFinite(id) && id > 0)

  return Array.from(new Set(ids))
}

function applyRouteScope() {
  if (props.chatIds.length > 0) {
    selectedChatIds.value = Array.from(new Set(props.chatIds))
    tempSelectedChatIds.value = [...selectedChatIds.value]
    return
  }

  const ids = parseChatIdsFromQuery(route.query.chatIds)
  if (ids.length === 0) {
    return
  }

  selectedChatIds.value = ids
  tempSelectedChatIds.value = [...ids]
}

watch(() => route.query.chatIds, () => {
  if (props.chatIds.length > 0) {
    return
  }
  applyRouteScope()
})

watch(() => props.chatIds, () => {
  applyRouteScope()
}, { deep: true })

onMounted(() => {
  applyRouteScope()
  scrollToBottom()
})
</script>

<template>
  <div class="h-full flex flex-col bg-[var(--surface-panel)]">
    <!-- Header -->
    <header class="h-13 flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 md:px-6">
      <div class="min-w-0 flex items-center gap-2.5">
        <h1 class="truncate text-[15px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
          {{ t('aiChat.aiChat') }}
        </h1>
        <Tag v-if="configuredModel" tone="neutral" size="sm" class="font-mono hidden sm:inline-flex">
          {{ configuredModel }}
        </Tag>
      </div>

      <div class="flex shrink-0 items-center gap-1.5">
        <Button
          :variant="filteredChatsCount > 0 ? 'secondary' : 'outline'"
          size="sm"
          icon="i-lucide-filter"
          @click="isScopeSelectorOpen = true"
        >
          {{ filteredChatsCount > 0 ? t('aiChat.selectedScopeCount', { count: filteredChatsCount }) : t('aiChat.selectScope') }}
        </Button>

        <ActionIcon
          v-if="props.isDrawer"
          icon="i-lucide-x"
          size="sm"
          :title="t('settings.close')"
          @click="emit('close')"
        />
      </div>
    </header>

    <!-- Thread Area -->
    <div
      ref="messagesContainer"
      class="min-h-0 flex-1 overflow-y-auto scroll-smooth px-4 py-6 md:px-6"
    >
      <!-- Calm Editorial Welcome -->
      <div
        v-if="messages.length === 0"
        class="mx-auto h-full max-w-lg flex flex-col items-center justify-center text-center"
      >
        <div class="mb-4 h-12 w-12 flex items-center justify-center border border-[var(--border-subtle)] rounded-[14px] bg-[var(--surface-subtle)] text-[var(--accent-soft-fg)] shadow-[var(--shadow-xs)]">
          <span class="i-lucide-sparkles h-5.5 w-5.5" />
        </div>
        <h2 class="text-base text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
          {{ t('nav.aiWelcomeTitle') }}
        </h2>
        <p class="mt-1.5 text-[13px] text-[var(--fg-tertiary)] leading-relaxed">
          {{ t('nav.aiWelcomeDescription') }}
        </p>
      </div>

      <!-- Messages -->
      <div v-else class="mx-auto max-w-[780px] space-y-5">
        <div
          v-for="message in messages"
          :key="message.id"
          class="group flex"
          :class="message.role === 'user' ? 'justify-end' : 'justify-start'"
        >
          <!-- User Message -->
          <div
            v-if="message.role === 'user'"
            class="max-w-[82%] whitespace-pre-wrap break-words rounded-[14px] rounded-br-[5px] bg-[var(--bubble-own-bg)] px-4 py-2.5 text-sm text-[var(--bubble-own-fg)] leading-relaxed"
          >
            {{ message.content }}
          </div>

          <!-- Assistant Message -->
          <div v-else class="min-w-0 w-full flex items-start gap-3">
            <div class="mt-0.5 h-7 w-7 flex shrink-0 items-center justify-center border border-[var(--border-subtle)] rounded-[8px] bg-[var(--surface-subtle)] text-[var(--fg-primary)]">
              <span class="i-lucide-sparkles h-3.5 w-3.5" />
            </div>

            <div class="min-w-0 flex-1 space-y-3">
              <!-- Streaming Status -->
              <div
                v-if="(isSearching || isLoading) && message.isStreaming && !message.content"
                class="inline-flex items-center gap-2 border border-[var(--border-subtle)] rounded-full bg-[var(--surface-subtle)] px-3 py-1 text-xs text-[var(--fg-secondary)]"
              >
                <span class="i-lucide-loader-2 h-3.5 w-3.5 animate-spin text-[var(--accent-soft-fg)]" />
                <span>{{ isSearching ? (searchStage || t('aiChat.searchingContext')) : t('aiChat.aiThinking') }}</span>
              </div>

              <div class="assistant-message max-w-none overflow-x-auto text-sm text-[var(--fg-primary)] leading-relaxed">
                <MarkdownRender
                  :custom-id="`ai-chat-${message.id}`"
                  :content="message.content"
                  :final="!message.isStreaming"
                  :is-dark="isDark"
                  :smooth-streaming="true"
                />
              </div>

              <!-- Retrieved Messages -->
              <div
                v-if="message.retrievedMessages && message.retrievedMessages.length > 0"
                class="border border-[var(--border-subtle)] rounded-[12px] bg-[var(--surface-subtle)]/50 p-3 space-y-2"
              >
                <div class="flex items-center gap-1.5 text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.04em] uppercase">
                  <span class="i-lucide-quote h-3 w-3" />
                  <span>{{ t('aiChat.retrievedInfo') }} ({{ message.retrievedMessages.length }})</span>
                </div>

                <div class="grid gap-1.5">
                  <button
                    v-for="(retrieved, idx) in message.retrievedMessages"
                    :key="`${message.id}-retrieved-${idx}`"
                    type="button"
                    class="w-full cursor-pointer border border-[var(--border-subtle)] rounded-[9px] bg-[var(--surface-panel)] px-3 py-2 text-left text-xs transition-colors hover:border-[var(--border-default)] hover:bg-[var(--surface-hover)]"
                    @click="viewMessageInChat(retrieved.chatId, retrieved.platformMessageId)"
                  >
                    <div class="mb-1 flex items-center justify-between gap-2">
                      <div class="min-w-0 flex items-center gap-1.5">
                        <span v-if="retrieved.chatName" class="truncate text-[var(--fg-primary)] font-semibold">
                          {{ retrieved.chatName }}
                        </span>
                        <span class="shrink-0 text-[11px] text-[var(--fg-quaternary)] tabular-nums">
                          {{ new Date(retrieved.platformTimestamp * 1000).toLocaleString() }}
                        </span>
                      </div>
                      <Tag v-if="retrieved.similarity" tone="neutral" size="sm" class="tabular-nums">
                        {{ (retrieved.similarity * 100).toFixed(0) }}%
                      </Tag>
                    </div>
                    <p class="line-clamp-2 text-[var(--fg-secondary)]">
                      {{ retrieved.content || '[Media]' }}
                    </p>
                  </button>
                </div>
              </div>

              <!-- Retrieved Photos -->
              <div
                v-if="message.retrievedPhotos && message.retrievedPhotos.length > 0"
                class="border border-[var(--border-subtle)] rounded-[12px] bg-[var(--surface-subtle)]/50 p-3 space-y-2"
              >
                <div class="flex items-center gap-1.5 text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.04em] uppercase">
                  <span class="i-lucide-image h-3 w-3" />
                  <span>{{ t('aiChat.retrievedPhotos') }} ({{ message.retrievedPhotos.length }})</span>
                </div>
                <PhotoSearchResults :photos="message.retrievedPhotos" />
              </div>

              <!-- Debug / Tool Calls Disclosure -->
              <details
                v-if="message.debugInfo"
                class="border border-[var(--border-subtle)] rounded-[10px] bg-[var(--surface-subtle)]/40 px-3 py-2 text-xs"
              >
                <summary class="flex cursor-pointer list-none items-center gap-1.5 text-[var(--fg-tertiary)] font-medium hover:text-[var(--fg-primary)]">
                  <span class="i-lucide-terminal h-3.5 w-3.5" />
                  <span>{{ t('aiChat.debugInfo') }}</span>
                  <span
                    v-if="message.debugInfo.toolCalls?.length"
                    class="ml-auto text-[11px] text-[var(--fg-quaternary)] tabular-nums"
                  >
                    {{ message.debugInfo.toolCalls.reduce((sum, item) => sum + (item.duration || 0), 0) }}ms
                  </span>
                </summary>
                <div class="mt-2.5 border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--fg-secondary)] space-y-1.5">
                  <div v-if="message.debugInfo.toolCalls?.length" class="space-y-1.5">
                    <details
                      v-for="(tool, idx) in message.debugInfo.toolCalls"
                      :key="`tool-${idx}`"
                      class="border border-[var(--border-subtle)] rounded-[8px] bg-[var(--surface-panel)] p-2"
                    >
                      <summary class="flex cursor-pointer items-center justify-between gap-2 font-medium font-mono">
                        <span>{{ tool.name }}</span>
                        <span class="text-[10px] text-[var(--fg-tertiary)] tabular-nums">
                          <span v-if="tool.duration">{{ tool.duration }}ms</span>
                          <span v-if="tool.usage?.totalTokens"> · {{ tool.usage.totalTokens }} tok</span>
                        </span>
                      </summary>
                      <div class="mt-1.5 space-y-1">
                        <pre v-if="tool.input" class="overflow-x-auto rounded bg-[var(--surface-subtle)] p-1.5 text-[10px] font-mono">{{ JSON.stringify(tool.input, null, 2) }}</pre>
                        <pre v-if="tool.output" class="overflow-x-auto rounded bg-[var(--surface-subtle)] p-1.5 text-[10px] font-mono">{{ JSON.stringify(tool.output, null, 2) }}</pre>
                      </div>
                    </details>
                  </div>
                </div>
              </details>

              <!-- Message Action Row -->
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
            </div>
          </div>
        </div>

        <!-- Error Banner -->
        <div
          v-if="error"
          class="flex items-center gap-2 border border-[var(--status-danger)]/25 rounded-[10px] bg-[var(--status-danger-soft)] px-3.5 py-2.5 text-xs text-[var(--status-danger-fg)]"
        >
          <span class="i-lucide-alert-circle h-4 w-4 shrink-0" />
          <span>{{ error }}</span>
        </div>
      </div>
    </div>

    <!-- Bottom Unified Composer -->
    <div class="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-3.5 md:px-6">
      <div class="mx-auto max-w-[780px]">
        <MessageComposer
          v-model="messageInput"
          :placeholder="t('aiChat.typeYourMessage')"
          :loading="isLoading"
          :disabled="isLoading"
          @submit="sendMessage"
        />
      </div>
    </div>
  </div>

  <!-- Chat Scope Selector Dialog -->
  <Dialog v-model:open="isScopeSelectorOpen">
    <DialogContent class="h-[80vh] max-w-3xl flex flex-col gap-0 overflow-hidden p-0" :show-close-button="false">
      <DialogHeader class="shrink-0 border-b border-[var(--border-subtle)] px-5 py-4">
        <DialogTitle class="text-[15px] text-[var(--fg-primary)] font-semibold">
          {{ t('aiChat.selectScope') }}
        </DialogTitle>
        <DialogDescription class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
          {{ t('aiChat.selectScopeDescription') }}
        </DialogDescription>
      </DialogHeader>

      <div class="min-h-0 flex-1 overflow-hidden p-4">
        <ChatSelector
          v-model:selected-chats="tempSelectedChatIds"
          v-model:active-chat-id="activeChatId"
          :chats="chats"
          class="h-full"
        >
          <template #actions>
            <Button
              v-if="tempSelectedChatIds.length > 0"
              variant="ghost"
              size="sm"
              icon="i-lucide-trash-2"
              class="text-[var(--status-danger-fg)] hover:bg-[var(--status-danger-soft)]"
              @click="clearFilter"
            >
              {{ t('common.clear') }}
            </Button>
          </template>
        </ChatSelector>
      </div>

      <DialogFooter class="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)]/40 px-5 py-3">
        <Button variant="outline" @click="cancelFilter">
          {{ t('common.cancel') }}
        </Button>
        <Button variant="primary" @click="confirmFilter">
          {{ t('common.confirm') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
