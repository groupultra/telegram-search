<script lang="ts" setup>
import { breakpointsTailwind, useBreakpoints } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'

import AmbientCanvas from '../components/layout/AmbientCanvas.vue'
import IslandNav from '../components/layout/IslandNav.vue'
import IslandSearch from '../components/layout/IslandSearch.vue'
import IslandStatus from '../components/layout/IslandStatus.vue'
import MobileNav from '../components/layout/MobileNav.vue'
import SearchDialog from '../components/SearchDialog.vue'

import { TooltipProvider } from '../components/ui/Tooltip'
import { useAmbientMode } from '../composables/use-ambient-mode'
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

// The Search page owns the centre of the top strip: its omnibox docks there.
const isSearchRoute = computed(() => route.path === '/' || route.path === '/ai-chat')

const { setAmbient } = useAmbientMode()
watch(isSearchRoute, (onSearch) => {
  // Every page except Search keeps the aurora calm and in the default hue;
  // the Search page drives it itself while it is mounted.
  if (!onSearch)
    setAmbient('search', !isStandaloneAuthRoute.value)
}, { immediate: true })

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
    <!-- Full-viewport canvas: one ambient background, floating islands on top, every page owns the rest -->
    <div class="relative h-[100dvh] w-screen flex flex-col overflow-hidden bg-[var(--surface-canvas)] text-[var(--fg-primary)]">
      <AmbientCanvas />

      <!-- Desktop islands: there is no header bar, only three capsules floating over the page -->
      <template v-if="!isStandaloneAuthRoute">
        <IslandNav class="absolute left-5 top-4 z-30 hidden md:flex" />
        <IslandStatus class="absolute right-5 top-4 z-30 hidden md:flex" />
        <div
          v-if="!isSearchRoute"
          class="absolute left-1/2 top-4 z-30 hidden w-[min(520px,calc(100vw-720px))] -translate-x-1/2 min-[1100px]:block"
        >
          <IslandSearch @open="openGlobalSearch()" />
        </div>
      </template>

      <main
        class="relative min-h-0 min-w-0 flex-1 overflow-hidden"
        :class="isStandaloneAuthRoute || isSearchRoute ? '' : 'md:pt-[76px]'"
      >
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
