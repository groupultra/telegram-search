<script setup lang="ts">
import type { ActivityHeatmapCell } from '../../stores/archive-status'

import { useChatStore, useSyncTaskStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import { useArchiveStatusStore } from '../../stores/archive-status'

const { t, locale } = useI18n()
const router = useRouter()

const { chats } = storeToRefs(useChatStore())
const { currentTask, currentTaskProgress } = storeToRefs(useSyncTaskStore())
const {
  indexedChatCount,
  heatmapWeeks,
  yearlyActivityTotal,
  activeDaysCount,
  overallCoveragePercent,
  archiveSpanLabel,
  uptimeLabel,
  serverOnline,
} = storeToRefs(useArchiveStatusStore())

const isTaskInProgress = computed(() =>
  !!currentTask.value && currentTaskProgress.value >= 0 && currentTaskProgress.value < 100,
)

const hasHeatmapData = computed(() => yearlyActivityTotal.value > 0)

const chatCountLabel = computed(() =>
  indexedChatCount.value > 0
    ? `${indexedChatCount.value} / ${chats.value.length}`
    : String(chats.value.length),
)

// Hovering a day replaces the summary line, so the heatmap needs no tooltip layer.
const hoveredCell = ref<ActivityHeatmapCell | null>(null)

const hoveredDateLabel = computed(() => {
  if (!hoveredCell.value)
    return ''
  const date = new Date(`${hoveredCell.value.key}T00:00:00`)
  if (Number.isNaN(date.getTime()))
    return hoveredCell.value.key
  return new Intl.DateTimeFormat(locale.value, { year: 'numeric', month: 'short', day: 'numeric' }).format(date)
})
</script>

<template>
  <!-- The archive at a glance, as a quiet horizon under the stage: one figure, one line, one year of activity -->
  <div class="horizon">
    <div class="horizon-text">
      <p class="font-display text-[44px] text-[var(--fg-primary)] leading-none tabular-nums">
        {{ activeDaysCount.toLocaleString() }}
        <span class="ml-1 text-[13px] text-[var(--fg-tertiary)] font-sans">
          {{ t('home.activeDaysLabel') }} · {{ t('home.last12Months') }}
        </span>
      </p>

      <p class="mt-2.5 min-h-[19px] text-[12.5px] text-[var(--fg-tertiary)] tabular-nums">
        <template v-if="hoveredCell">
          <span class="text-[var(--fg-secondary)] font-medium">{{ hoveredDateLabel }}</span>
          <span> · {{ t('home.dayMessages', { count: hoveredCell.count.toLocaleString() }) }}</span>
        </template>
        <template v-else>
          <template v-if="overallCoveragePercent !== null">
            <span>{{ t('home.archiveCoverage') }} </span>
            <span class="text-[var(--fg-secondary)] font-medium">{{ overallCoveragePercent }}%</span>
            <span> · </span>
          </template>
          <span>{{ t('home.indexedChats') }} </span>
          <span class="text-[var(--fg-secondary)] font-medium">{{ chatCountLabel }}</span>
          <template v-if="archiveSpanLabel">
            <span> · {{ archiveSpanLabel }}</span>
          </template>
        </template>
      </p>

      <div class="mt-2 flex items-center gap-3 text-[12px] text-[var(--fg-tertiary)] tabular-nums">
        <span class="inline-flex items-center gap-1.5">
          <span
            class="h-1.5 w-1.5 rounded-full"
            :class="isTaskInProgress
              ? 'animate-pulse bg-[var(--accent-solid)]'
              : serverOnline === false ? 'bg-[var(--fg-quaternary)]' : 'bg-[var(--status-success)]'"
          />
          <span v-if="isTaskInProgress">{{ t('home.syncRunning', { progress: Math.round(currentTaskProgress) }) }}</span>
          <span v-else>{{ uptimeLabel ? `${t('home.uptime')} ${uptimeLabel}` : t('home.online') }}</span>
        </span>
        <button
          type="button"
          class="inline-flex cursor-pointer items-center gap-1 text-[var(--accent-soft-fg)] font-medium transition-transform duration-300 hover:translate-x-0.5"
          @click="router.push('/sync')"
        >
          <span>{{ t('home.manageSync') }}</span>
          <span class="i-lucide-arrow-right h-3 w-3" />
        </button>
      </div>
    </div>

    <div v-if="hasHeatmapData" class="horizon-heat no-scrollbar">
      <div class="min-w-[560px]">
        <div
          class="grid mb-1.5 h-3.5"
          :style="{ gridTemplateColumns: `repeat(${heatmapWeeks.length}, minmax(0, 1fr))` }"
        >
          <span
            v-for="week in heatmapWeeks"
            :key="`m-${week.index}`"
            class="overflow-visible whitespace-nowrap text-[10.5px] text-[var(--fg-tertiary)] leading-3.5"
          >
            {{ week.monthLabel }}
          </span>
        </div>

        <div
          class="grid gap-[3px]"
          :style="{ gridTemplateColumns: `repeat(${heatmapWeeks.length}, minmax(0, 1fr))` }"
          @mouseleave="hoveredCell = null"
        >
          <div
            v-for="week in heatmapWeeks"
            :key="`w-${week.index}`"
            class="flex flex-col gap-[3px]"
          >
            <div
              v-for="cell in week.days"
              :key="cell.key"
              class="heat-cell"
              :class="cell.isFuture ? 'pointer-events-none opacity-0' : ''"
              :style="{
                '--c': week.index,
                'backgroundColor': `var(--heatmap-${cell.level})`,
              }"
              @mouseenter="hoveredCell = cell"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.horizon {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.horizon-heat {
  overflow-x: auto;
}

.heat-cell {
  position: relative;
  aspect-ratio: 1;
  width: 100%;
  border-radius: 3px;
  animation: heat-in 0.5s var(--spring) both;
  animation-delay: calc(var(--c) * 14ms + 0.3s);
  transition:
    transform 0.25s var(--spring),
    box-shadow 0.2s;
}

.heat-cell:hover {
  z-index: 2;
  box-shadow:
    0 0 0 1.5px var(--surface-canvas),
    0 0 14px var(--accent-solid);
  transform: scale(1.7);
}

@keyframes heat-in {
  from {
    opacity: 0;
    transform: scale(0.2);
  }
}

/* Side by side only once the text block and a full year of cells both fit. */
@media (min-width: 1100px) {
  .horizon {
    flex-direction: row;
    align-items: flex-end;
    gap: 56px;
  }

  .horizon-text {
    flex: none;
    width: 300px;
  }

  .horizon-heat {
    flex: 1;
    min-width: 0;
    overflow: visible;
  }
}

@media (prefers-reduced-motion: reduce) {
  .heat-cell {
    animation: none;
  }
}
</style>
