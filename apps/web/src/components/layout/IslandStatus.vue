<script setup lang="ts">
import { useSyncTaskStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import AccountSwitcher from './AccountSwitcher.vue'

import { useTheme } from '../../composables/use-theme'

const { t } = useI18n()
const router = useRouter()
const { isDark, setColorMode } = useTheme()

const { currentTask, currentTaskProgress } = storeToRefs(useSyncTaskStore())
const isTaskInProgress = computed(() =>
  !!currentTask.value && currentTaskProgress.value >= 0 && currentTaskProgress.value < 100,
)
const progressPercent = computed(() => Math.max(0, Math.min(100, Math.round(currentTaskProgress.value))))

// r = 7 → circumference ≈ 44
const RING_LENGTH = 44
const ringOffset = computed(() => RING_LENGTH * (1 - progressPercent.value / 100))

function toggleTheme(event: Event) {
  setColorMode(isDark.value ? 'light' : 'dark', event)
}
</script>

<template>
  <!-- Floating status island: live sync progress (only while a sync runs), theme switch, account -->
  <div class="glass-island h-11 flex items-center gap-1 pl-1.5 pr-1.5">
    <Transition name="sync-chip">
      <button
        v-if="isTaskInProgress"
        type="button"
        class="spring-press h-8 inline-flex cursor-pointer items-center gap-2 rounded-full pl-2.5 pr-3 text-[12px] text-[var(--fg-secondary)] tabular-nums hover:bg-[var(--surface-hover)]"
        :title="t('sync.syncing')"
        @click="router.push('/sync')"
      >
        <svg viewBox="0 0 18 18" class="h-[18px] w-[18px] -rotate-90">
          <circle cx="9" cy="9" r="7" fill="none" stroke="var(--fg-quaternary)" stroke-width="2.5" />
          <circle
            cx="9"
            cy="9"
            r="7"
            fill="none"
            stroke="var(--accent-solid)"
            stroke-width="2.5"
            stroke-linecap="round"
            :stroke-dasharray="RING_LENGTH"
            :stroke-dashoffset="ringOffset"
            class="sync-ring"
          />
        </svg>
        <span>{{ t('sync.syncing') }}</span>
        <span class="text-[var(--fg-primary)] font-semibold">{{ progressPercent }}%</span>
      </button>
    </Transition>

    <button
      type="button"
      class="spring-press h-8 w-8 inline-flex cursor-pointer items-center justify-center rounded-full text-[var(--fg-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
      :title="isDark ? t('appearance.light') : t('appearance.dark')"
      :aria-label="isDark ? t('appearance.light') : t('appearance.dark')"
      @click="toggleTheme"
    >
      <span class="h-4 w-4" :class="isDark ? 'i-lucide-moon' : 'i-lucide-sun'" />
    </button>

    <AccountSwitcher compact />
  </div>
</template>

<style scoped>
.sync-ring {
  transition: stroke-dashoffset 0.8s var(--ease-out);
}

.sync-chip-enter-active,
.sync-chip-leave-active {
  overflow: hidden;
  transition:
    max-width 0.6s var(--spring),
    opacity 0.25s;
}

.sync-chip-enter-from,
.sync-chip-leave-to {
  max-width: 0;
  opacity: 0;
}

.sync-chip-enter-to,
.sync-chip-leave-from {
  max-width: 220px;
  opacity: 1;
}
</style>
