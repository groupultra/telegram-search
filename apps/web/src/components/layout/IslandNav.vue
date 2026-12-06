<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import { BrandMark } from '../ui/BrandMark'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()

const navItems = computed(() => [
  {
    key: 'search',
    label: t('nav.search'),
    active: route.path === '/' || route.path === '/ai-chat',
    to: '/',
  },
  {
    key: 'chats',
    label: t('nav.chats'),
    active: route.path === '/chats' || route.path.startsWith('/chat/'),
    to: '/chats',
  },
  {
    key: 'sync',
    label: t('sync.sync'),
    active: route.path === '/sync',
    to: '/sync',
  },
  {
    key: 'settings',
    label: t('settings.settings'),
    active: route.path === '/settings',
    to: '/settings',
  },
])

const tabsRef = ref<HTMLElement | null>(null)
const pillStyle = ref<Record<string, string>>({ opacity: '0' })

// The pill is measured, not computed from indexes: tab widths change with the locale.
function measurePill() {
  const active = tabsRef.value?.querySelector<HTMLElement>('[data-active="true"]')
  if (!active) {
    pillStyle.value = { opacity: '0' }
    return
  }

  pillStyle.value = {
    opacity: '1',
    width: `${active.offsetWidth}px`,
    transform: `translateX(${active.offsetLeft}px)`,
  }
}

watch([() => route.path, locale], () => {
  void nextTick(measurePill)
})
onMounted(measurePill)
useResizeObserver(tabsRef, measurePill)

function navigate(path: string) {
  if (route.path !== path) {
    void router.push(path)
  }
}
</script>

<template>
  <!-- Floating navigation island: brand mark + four destinations, the active one carried by a sliding pill -->
  <nav
    class="glass-island h-11 flex items-center gap-0.5 pl-1.5 pr-1.5"
    aria-label="Primary"
  >
    <button
      type="button"
      class="spring-press h-8 w-8 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-[var(--surface-hover)]"
      title="Telegram Search"
      @click="navigate('/')"
    >
      <BrandMark size="sm" class="h-[17px] w-[17px]" />
    </button>

    <div ref="tabsRef" class="relative flex items-center">
      <span
        class="nav-pill pointer-events-none absolute left-0 top-0 h-8 rounded-full bg-[var(--surface-active)]"
        :style="pillStyle"
      />
      <button
        v-for="item in navItems"
        :key="item.key"
        type="button"
        :data-active="item.active"
        :aria-current="item.active ? 'page' : undefined"
        class="relative h-8 cursor-pointer whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium transition-colors duration-200"
        :class="item.active
          ? 'text-[var(--fg-primary)]'
          : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-secondary)]'"
        @click="navigate(item.to)"
      >
        {{ item.label }}
      </button>
    </div>
  </nav>
</template>

<style scoped>
.nav-pill {
  transition:
    transform 0.55s var(--spring),
    width 0.55s var(--spring),
    opacity 0.2s;
}
</style>
