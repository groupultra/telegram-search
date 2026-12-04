<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import { Button } from './ui/Button'
import { Progress } from './ui/Progress'

interface Props {
  label: string
  title: string
  subtitle?: string
  progress: number
  totalCount: number
  syncedCount: number
  unsyncedCount: number
  loading?: boolean
  hasError?: boolean
  showAbort?: boolean
}

const props = defineProps<Props>()

const emit = defineEmits<{
  abort: []
}>()

const { t } = useI18n()
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.06em] uppercase">
          {{ props.label }}
        </p>
        <h3 class="mt-1 truncate text-[15px] text-[var(--fg-primary)] font-semibold leading-tight">
          {{ props.title }}
        </h3>
        <p v-if="props.subtitle" class="mt-0.5 truncate text-xs text-[var(--fg-tertiary)] font-mono">
          {{ props.subtitle }}
        </p>
      </div>

      <span
        class="shrink-0 text-sm font-semibold tabular-nums"
        :class="props.hasError
          ? 'text-[var(--status-danger-fg)]'
          : props.progress >= 100
            ? 'text-[var(--status-success-fg)]'
            : 'text-[var(--fg-primary)]'"
      >
        {{ props.progress }}%
      </span>
    </div>

    <div v-if="props.loading" class="animate-pulse space-y-3">
      <div class="h-1.5 rounded-full bg-[var(--surface-muted)]" />
      <div class="grid grid-cols-3 gap-3 pt-1">
        <div class="h-10 rounded bg-[var(--surface-subtle)]" />
        <div class="h-10 rounded bg-[var(--surface-subtle)]" />
        <div class="h-10 rounded bg-[var(--surface-subtle)]" />
      </div>
    </div>

    <template v-else>
      <Progress
        :model-value="props.progress"
        :tone="props.hasError ? 'danger' : props.progress >= 100 ? 'success' : 'accent'"
        size="sm"
      />

      <!-- Pure typographic stat row — no nested boxes -->
      <div class="grid grid-cols-3 gap-3 pt-0.5">
        <div>
          <div class="text-[11px] text-[var(--fg-tertiary)]">
            {{ t('aiChat.total') }}
          </div>
          <div class="mt-1 text-[17px] text-[var(--fg-primary)] font-semibold leading-none tabular-nums">
            {{ props.totalCount.toLocaleString() }}
          </div>
        </div>

        <div>
          <div
            class="text-[11px]"
            :class="props.hasError ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'"
          >
            {{ t('sync.completedRatio') }}
          </div>
          <div
            class="mt-1 text-[17px] font-semibold leading-none tabular-nums"
            :class="props.hasError ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'"
          >
            {{ props.syncedCount.toLocaleString() }}
          </div>
        </div>

        <div>
          <div class="text-[11px] text-[var(--fg-tertiary)]">
            {{ t('sync.remainingRatio') }}
          </div>
          <div class="mt-1 text-[17px] text-[var(--fg-secondary)] font-semibold leading-none tabular-nums">
            {{ props.unsyncedCount.toLocaleString() }}
          </div>
        </div>
      </div>
    </template>

    <div v-if="props.showAbort" class="pt-1">
      <Button size="sm" variant="danger" icon="i-lucide-square" @click="emit('abort')">
        {{ t('common.cancel') }}
      </Button>
    </div>
  </div>
</template>
