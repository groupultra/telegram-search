<script lang="ts" setup>
import { breakpointsTailwind, useBreakpoints, useStorage } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'

import ChatListSection from '../components/layout/ChatListSection.vue'
import MobileNav from '../components/layout/MobileNav.vue'
import NavRail from '../components/layout/NavRail.vue'
import SearchDialog from '../components/SearchDialog.vue'
import AIChatPage from '../pages/ai-chat.vue'

import { Dialog, DialogContent } from '../components/ui/Dialog'
import { TooltipProvider } from '../components/ui/Tooltip'
import { useGlobalSearchDialog } from '../composables/use-global-search-dialog'
import { useTheme } from '../composables/use-theme'

useTheme()

const route = useRoute()
const isAIChatDrawerOpen = ref(false)
const aiChatDrawerChatIds = ref<number[]>([])
const chatSearchQuery = ref('')
const lastChatPath = ref('/chats')
const isChatSidebarCollapsed = useStorage('tg-search:chat-sidebar-collapsed', false)

const breakpoints = useBreakpoints(breakpointsTailwind)
const isMobile = breakpoints.smaller('md')

const isChatsWorkspace = computed(() => {
  return route.path === '/chats' || route.path.startsWith('/chat/')
})

const isStandaloneAuthRoute = computed(() => {
  return route.path === '/login' || route.path.startsWith('/auth/')
})

watch(() => route.fullPath, (fullPath) => {
  if (fullPath.startsWith('/chat/')) {
    lastChatPath.value = fullPath
  }
}, { immediate: true })

provide('toggleChatSidebar', () => {
  isChatSidebarCollapsed.value = !isChatSidebarCollapsed.value
})
provide('isChatSidebarCollapsed', isChatSidebarCollapsed)

const OPEN_GLOBAL_SEARCH_EVENT = 'tg-search:open-global-search'
const OPEN_AI_CHAT_EVENT = 'tg-search:open-ai-chat'
const AI_CHAT_DRAWER_STATE_EVENT = 'tg-search:ai-chat-drawer-state'

const currentRouteChatId = computed(() => {
  if (!route.path.startsWith('/chat/')) {
    return undefined
  }

  return typeof route.params.id === 'string' ? route.params.id : undefined
})

const {
  isOpen: isGlobalSearchOpen,
  open: openGlobalSearch,
  searchChatId,
} = useGlobalSearchDialog(currentRouteChatId)

function onOpenGlobalSearch() {
  openGlobalSearch()
}

function onOpenAIChat(event: Event) {
  const customEvent = event as CustomEvent<{ chatIds?: number[] }>
  aiChatDrawerChatIds.value = (customEvent.detail?.chatIds ?? []).filter(id => Number.isFinite(id))
  isAIChatDrawerOpen.value = true
}

function onGlobalSearchShortcut(event: KeyboardEvent) {
  const isCmdOrCtrl = event.metaKey || event.ctrlKey
  if (!isCmdOrCtrl || event.key.toLowerCase() !== 'k') {
    return
  }

  event.preventDefault()
  openGlobalSearch()
}

onMounted(() => {
  window.addEventListener(OPEN_GLOBAL_SEARCH_EVENT, onOpenGlobalSearch)
  window.addEventListener(OPEN_AI_CHAT_EVENT, onOpenAIChat)
  window.addEventListener('keydown', onGlobalSearchShortcut)
})

onBeforeUnmount(() => {
  window.removeEventListener(OPEN_GLOBAL_SEARCH_EVENT, onOpenGlobalSearch)
  window.removeEventListener(OPEN_AI_CHAT_EVENT, onOpenAIChat)
  window.removeEventListener('keydown', onGlobalSearchShortcut)
})

watch(isAIChatDrawerOpen, (open) => {
  window.dispatchEvent(new CustomEvent(AI_CHAT_DRAWER_STATE_EVENT, {
    detail: { open },
  }))
})
</script>

<template>
  <TooltipProvider :delay-duration="220">
    <!-- Standalone Auth / Login Pages (no NavRail or workspace frame) -->
    <div v-if="isStandaloneAuthRoute" class="w-full bg-[var(--surface-canvas)] text-[var(--fg-primary)] min-h-dvh">
      <RouterView :key="$route.fullPath" />
    </div>

    <!-- Main Application Shell -->
    <div v-else class="w-full flex overflow-hidden bg-[var(--surface-canvas)] text-[var(--fg-primary)] h-dvh">
      <!-- Desktop Primary Navigation Rail -->
      <NavRail
        v-if="!isMobile"
        :last-chat-path="lastChatPath"
        @open-search="openGlobalSearch"
      />

      <!-- Framed Application Workspace -->
      <div
        class="min-w-0 flex flex-1 overflow-hidden"
        :class="!isMobile ? 'py-2 pr-2' : ''"
      >
        <div
          class="h-full min-w-0 w-full flex overflow-hidden bg-[var(--surface-panel)]"
          :class="!isMobile ? 'rounded-[14px] border border-[var(--border-subtle)] shadow-[var(--shadow-xs)]' : ''"
        >
          <!-- Context-aware Chats Split Pane (Desktop only, strictly on /chats and /chat/:id) -->
          <div
            v-if="!isMobile && isChatsWorkspace && !isChatSidebarCollapsed"
            class="h-full w-76 flex shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-panel)]"
          >
            <ChatListSection
              v-model:search-query="chatSearchQuery"
              show-header
              @collapse="isChatSidebarCollapsed = true"
            />
          </div>

          <!-- Active Workspace Page -->
          <main
            class="relative min-w-0 flex flex-1 flex-col overflow-hidden bg-[var(--surface-panel)]"
            :class="isMobile && !$route.path.startsWith('/chat/') ? 'pb-14' : ''"
          >
            <RouterView :key="$route.fullPath" />
          </main>
        </div>
      </div>

      <!-- Mobile Bottom Tab Bar -->
      <MobileNav v-if="isMobile" />
    </div>

    <!-- Global Search Command Palette -->
    <SearchDialog v-model:open="isGlobalSearchOpen" :chat-id="searchChatId" />

    <!-- Slide-over AI Chat Drawer (triggered from Chat AI Context selection) -->
    <Dialog v-model:open="isAIChatDrawerOpen">
      <DialogContent
        class="left-auto right-0 top-0 max-w-[min(680px,100vw)] w-full translate-x-0 translate-y-0 border-0 border-l border-[var(--border-default)] rounded-none p-0 shadow-[var(--shadow-overlay)] h-dvh"
        :show-close-button="false"
      >
        <AIChatPage :chat-ids="aiChatDrawerChatIds" is-drawer @close="isAIChatDrawerOpen = false" />
      </DialogContent>
    </Dialog>
  </TooltipProvider>
</template>
