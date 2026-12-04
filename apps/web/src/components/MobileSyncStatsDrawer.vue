<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import SyncStatsCard from './SyncStatsCard.vue'

import { ActionIcon } from './ui/ActionIcon'
import { Segmented } from './ui/Segmented'

interface Props {
  open: boolean
  selectedTab: 'selected' | 'current'
  hasSelectedStatusPanel: boolean
  hasCurrentStatusPanel: boolean
  selectedLabel: string
  currentLabel: string
  selectedTitle: string
  selectedProgress: number
  selectedTotalCount: number
  selectedSyncedCount: number
  selectedUnsyncedCount: number
  selectedHasError?: boolean
  currentTitle: string
  currentSubtitle?: string
  currentProgress: number
  currentTotalCount: number
  currentSyncedCount: number
  currentUnsyncedCount: number
  currentLoading?: boolean
  showAbort?: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'update:selectedTab': [value: 'selected' | 'current']
  'abort': []
  'close': []
}>()

const { t } = useI18n()

const tabOptions = computed(() => [
  { value: 'selected' as const, label: props.selectedLabel },
  { value: 'current' as const, label: props.currentLabel },
])

function closeDrawer() {
  emit('update:open', false)
  emit('close')
}
</script>

<template>
  <div v-if="props.open">
    <div
      class="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px]"
      @click="closeDrawer"
    />

    <div
      class="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 max-h-[65dvh] flex flex-col overflow-hidden border border-[var(--border-default)] rounded-[16px] bg-[var(--surface-elevated)] shadow-[var(--shadow-overlay)]"
    >
      <div class="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
        <h3 class="text-sm text-[var(--fg-primary)] font-semibold">
          {{ t('sync.showStats') }}
        </h3>
        <ActionIcon icon="i-lucide-x" size="sm" :title="t('settings.close')" @click="closeDrawer" />
      </div>

      <div v-if="props.hasSelectedStatusPanel && props.hasCurrentStatusPanel" class="px-4 pt-3">
        <Segmented
          :model-value="props.selectedTab"
          :options="tabOptions"
          size="sm"
          block
          @update:model-value="(v) => emit('update:selectedTab', v)"
        />
      </div>

      <div class="flex-1 overflow-y-auto p-4">
        <SyncStatsCard
          v-if="props.selectedTab === 'selected' && props.hasSelectedStatusPanel"
          :label="props.selectedLabel"
          :title="props.selectedTitle"
          :progress="props.selectedProgress"
          :total-count="props.selectedTotalCount"
          :synced-count="props.selectedSyncedCount"
          :unsynced-count="props.selectedUnsyncedCount"
          :has-error="props.selectedHasError"
          :show-abort="props.showAbort"
          @abort="emit('abort')"
        />

        <SyncStatsCard
          v-else-if="props.selectedTab === 'current' && props.hasCurrentStatusPanel"
          :label="props.currentLabel"
          :title="props.currentSubtitle || props.currentTitle"
          :progress="props.currentProgress"
          :total-count="props.currentTotalCount"
          :synced-count="props.currentSyncedCount"
          :unsynced-count="props.currentUnsyncedCount"
          :loading="props.currentLoading"
          :show-abort="props.showAbort"
          @abort="emit('abort')"
        />
      </div>
    </div>
  </div>
</template>
