<script lang="ts" setup>
import { breakpointsTailwind, useBreakpoints } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'

import MobileNav from '../components/layout/MobileNav.vue'
import SearchDialog from '../components/SearchDialog.vue'

import { TooltipProvider } from '../components/ui/Tooltip'
import { useGlobalSearchDialog } from '../composables/use-global-search-dialog'
import { useTheme } from '../composables/use-theme'

useTheme()

const route = useRoute()
const router = useRouter()

const breakpoints = useBreakpoints(breakpointsTailwind)
const isMobile = breakpoints.smaller('md')

const isStandaloneAuthRoute = computed(() => {
  return route.path === '/login' || route.path.startsWith('/auth/')
})

const showMobileNav = computed(() => {
  return isMobile.value
    && !isStandaloneAuthRoute.value
    && !route.path.startsWith('/chat/')
})

const OPEN_GLOBAL_SEARCH_EVENT = 'tg-search:open-global-search'
const OPEN_AI_CHAT_EVENT = 'tg-search:open-ai-chat'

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
  const chatIds = (customEvent.detail?.chatIds ?? []).filter(id => Number.isFinite(id))
  void router.push({
    path: '/',
    query: {
      mode: 'ask',
      ...(chatIds.length > 0 ? { chatIds: chatIds.join(',') } : {}),
    },
  })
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
</script>

<template>
  <TooltipProvider :delay-duration="220">
    <!-- Pure freeform full-viewport shell: every page owns 100% of its layout and header -->
    <div class="h-[100dvh] w-screen flex flex-col overflow-hidden bg-[var(--surface-panel)] text-[var(--fg-primary)]">
      <main class="min-h-0 min-w-0 flex-1 overflow-hidden">
        <RouterView />
      </main>

      <MobileNav v-if="showMobileNav" />

      <SearchDialog
        v-if="!isStandaloneAuthRoute"
        v-model:open="isGlobalSearchOpen"
        :chat-id="searchChatId"
      />
    </div>
  </TooltipProvider>
</template>
