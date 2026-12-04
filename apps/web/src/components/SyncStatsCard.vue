<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import { Button } from './ui/Button'
import { Progress } from './ui/Progress'
import { Tag } from './ui/Tag'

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
  <div class="border border-[var(--border-subtle)] rounded-[12px] bg-[var(--surface-panel)] p-4 shadow-[var(--shadow-xs)] space-y-3.5">
    <div class="flex items-start justify-between gap-2.5">
      <div class="min-w-0">
        <p class="text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.06em] uppercase">
          {{ props.label }}
        </p>
        <h3 class="mt-1 truncate text-[14px] text-[var(--fg-primary)] font-semibold leading-tight">
          {{ props.title }}
        </h3>
        <p v-if="props.subtitle" class="mt-0.5 truncate text-xs text-[var(--fg-tertiary)]">
          {{ props.subtitle }}
        </p>
      </div>

      <Tag :tone="props.hasError ? 'danger' : props.progress >= 100 ? 'success' : 'accent'" class="tabular-nums">
        {{ props.progress }}%
      </Tag>
    </div>

    <div v-if="props.loading" class="animate-pulse space-y-3">
      <div class="h-2 rounded-full bg-[var(--surface-muted)]" />
      <div class="grid grid-cols-2 gap-2">
        <div class="col-span-2 h-13 rounded-[9px] bg-[var(--surface-subtle)]" />
        <div class="h-14 rounded-[9px] bg-[var(--surface-subtle)]" />
        <div class="h-14 rounded-[9px] bg-[var(--surface-subtle)]" />
      </div>
    </div>

    <template v-else>
      <Progress
        :model-value="props.progress"
        :tone="props.hasError ? 'danger' : props.progress >= 100 ? 'success' : 'accent'"
      />

      <div class="grid grid-cols-2 gap-2">
        <div class="col-span-2 flex items-baseline justify-between gap-2 border border-[var(--border-subtle)] rounded-[9px] bg-[var(--surface-subtle)]/60 px-3 py-2.5">
          <span class="text-xs text-[var(--fg-tertiary)] font-medium">
            {{ t('sync.totalMessages') }}
          </span>
          <span class="text-base text-[var(--fg-primary)] font-semibold leading-none tabular-nums">
            {{ props.totalCount.toLocaleString() }}
          </span>
        </div>

        <div
          class="border rounded-[9px] px-3 py-2.5"
          :class="props.hasError
            ? 'border-[var(--status-danger)]/20 bg-[var(--status-danger-soft)]'
            : 'border-[var(--status-success)]/20 bg-[var(--status-success-soft)]'"
        >
          <div
            class="text-[11px] font-medium"
            :class="props.hasError ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'"
          >
            {{ t('sync.syncedMessages') }}
          </div>
          <div
            class="mt-1.5 text-lg font-semibold leading-none tabular-nums"
            :class="props.hasError ? 'text-[var(--status-danger-fg)]' : 'text-[var(--status-success-fg)]'"
          >
            {{ props.syncedCount.toLocaleString() }}
          </div>
        </div>

        <div class="border border-[var(--border-subtle)] rounded-[9px] bg-[var(--surface-subtle)]/60 px-3 py-2.5">
          <div class="text-[11px] text-[var(--fg-tertiary)] font-medium">
            {{ t('sync.unsyncedMessages') }}
          </div>
          <div class="mt-1.5 text-lg text-[var(--fg-secondary)] font-semibold leading-none tabular-nums">
            {{ props.unsyncedCount.toLocaleString() }}
          </div>
        </div>
      </div>
    </template>

    <div v-if="props.showAbort" class="flex justify-end border-t border-[var(--border-subtle)] pt-2.5">
      <Button size="sm" variant="danger" icon="i-lucide-square" @click="emit('abort')">
        {{ t('common.cancel') }}
      </Button>
    </div>
  </div>
</template>
