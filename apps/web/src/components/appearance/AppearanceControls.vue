<script setup lang="ts">
import type { AccentTheme, ColorModePreference } from '../../composables/use-theme'

import { useSettingsStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { ACCENT_THEMES, useTheme } from '../../composables/use-theme'
import { Segmented } from '../ui/Segmented'

const props = withDefaults(defineProps<{
  compact?: boolean
}>(), {
  compact: false,
})

const { t, locale } = useI18n()
const { accentTheme, colorMode, isDark, setAccentTheme, setColorMode } = useTheme()
const { language } = storeToRefs(useSettingsStore())

watch(language, (next) => {
  if (next && locale.value !== next) {
    locale.value = next
  }
}, { immediate: true })

const modeOptions = computed(() => [
  { value: 'light' as ColorModePreference, label: t('appearance.light'), icon: 'i-lucide-sun' },
  { value: 'dark' as ColorModePreference, label: t('appearance.dark'), icon: 'i-lucide-moon' },
  { value: 'auto' as ColorModePreference, label: t('appearance.system'), icon: 'i-lucide-monitor' },
])

const languageOptions = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en', label: 'English' },
  { value: 'ko', label: '한국어' },
]

function onSelectMode(next: ColorModePreference, event: MouseEvent) {
  setColorMode(next, event)
}

function onSelectAccent(next: AccentTheme) {
  setAccentTheme(next)
}

function onSelectLanguage(next: string) {
  language.value = next
}
</script>

<template>
  <div :class="props.compact ? 'space-y-4' : 'space-y-6'">
    <!-- Mode -->
    <div class="space-y-2.5">
      <div class="text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.06em] uppercase">
        {{ t('appearance.mode') }}
      </div>

      <!-- Compact segmented mode for popover -->
      <Segmented
        v-if="props.compact"
        :model-value="colorMode"
        :options="modeOptions"
        size="sm"
        block
        @select="onSelectMode"
      />

      <!-- Rich schematic preview cards for Settings -->
      <div v-else class="grid grid-cols-3 gap-3">
        <button
          v-for="option in modeOptions"
          :key="option.value"
          type="button"
          class="group flex flex-col cursor-pointer gap-2 border rounded-[12px] p-2.5 text-left transition-all duration-150"
          :class="colorMode === option.value
            ? 'border-[var(--accent-solid)] bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent-ring)]'
            : 'border-[var(--border-subtle)] bg-[var(--surface-panel)] hover:border-[var(--border-default)] hover:bg-[var(--surface-hover)]'"
          @click="onSelectMode(option.value, $event)"
        >
          <!-- Mini schematic UI thumbnail -->
          <div
            class="h-14 w-full flex overflow-hidden border rounded-[7px]"
            :class="option.value === 'dark'
              ? 'border-white/10 bg-[#0b0b0d]'
              : option.value === 'light'
                ? 'border-black/10 bg-[#f4f4f6]'
                : 'border-black/10 bg-gradient-to-r from-[#f4f4f6] from-50% to-[#0b0b0d] to-50%'"
          >
            <div
              class="w-3.5 flex flex-col items-center gap-1 py-1.5"
              :class="option.value === 'dark' ? 'border-r border-white/8' : 'border-r border-black/8'"
            >
              <span class="h-1.5 w-1.5 rounded-full" :class="option.value === 'dark' ? 'bg-white/70' : 'bg-black/70'" />
              <span class="h-1 w-1.5 rounded-full" :class="option.value === 'dark' ? 'bg-white/25' : 'bg-black/25'" />
              <span class="h-1 w-1.5 rounded-full" :class="option.value === 'dark' ? 'bg-white/25' : 'bg-black/25'" />
            </div>
            <div class="flex flex-1 flex-col gap-1 p-1.5">
              <div
                class="h-full w-full flex flex-col justify-between rounded-[4px] p-1.5"
                :class="option.value === 'dark'
                  ? 'bg-[#141418] border border-white/8'
                  : option.value === 'light'
                    ? 'bg-white border border-black/8'
                    : 'bg-white/80 dark:bg-[#141418]/80 border border-black/10'"
              >
                <div class="h-1.5 w-8 rounded-full" :class="option.value === 'dark' ? 'bg-white/20' : 'bg-black/15'" />
                <div class="ml-auto h-2 w-10 rounded-[3px] bg-[var(--accent-solid)]" />
              </div>
            </div>
          </div>

          <div class="flex items-center justify-between px-0.5">
            <span class="inline-flex items-center gap-1.5 text-xs text-[var(--fg-primary)] font-medium">
              <span :class="option.icon" class="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
              {{ option.label }}
            </span>
            <span
              v-if="colorMode === option.value"
              class="i-lucide-check h-3.5 w-3.5 text-[var(--accent-soft-fg)]"
            />
          </div>
        </button>
      </div>
    </div>

    <!-- Accent Theme -->
    <div class="space-y-2.5">
      <div class="text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.06em] uppercase">
        {{ t('appearance.accent') }}
      </div>

      <div :class="props.compact ? 'grid grid-cols-3 gap-1.5' : 'grid grid-cols-2 sm:grid-cols-3 gap-2'">
        <button
          v-for="theme in ACCENT_THEMES"
          :key="theme.id"
          type="button"
          class="flex cursor-pointer items-center gap-2 border rounded-[8px] px-2.5 transition-all duration-150"
          :class="[
            props.compact ? 'h-8 text-xs' : 'h-9 text-[13px]',
            accentTheme === theme.id
              ? 'border-[var(--accent-solid)] bg-[var(--accent-soft)] text-[var(--fg-primary)] font-medium'
              : 'border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--fg-secondary)] hover:border-[var(--border-default)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]',
          ]"
          @click="onSelectAccent(theme.id)"
        >
          <span
            class="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-black/15 dark:ring-white/20"
            :style="{ backgroundColor: isDark ? theme.swatchDark : theme.swatchLight }"
          />
          <span class="truncate">{{ t(theme.labelKey) }}</span>
        </button>
      </div>
    </div>

    <!-- Language -->
    <div class="space-y-2.5">
      <div class="text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.06em] uppercase">
        {{ t('settings.language') }}
      </div>
      <Segmented
        :model-value="language"
        :options="languageOptions"
        :size="props.compact ? 'sm' : 'md'"
        block
        @update:model-value="onSelectLanguage"
      />
    </div>
  </div>
</template>
