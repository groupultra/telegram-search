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

const activeAccentLabel = computed(() => {
  const found = ACCENT_THEMES.find(item => item.id === accentTheme.value)
  return found ? t(found.labelKey) : ''
})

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
  <!-- Compact layout for Popover -->
  <div v-if="props.compact" class="space-y-4">
    <div class="space-y-2">
      <div class="text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.06em] uppercase">
        {{ t('appearance.mode') }}
      </div>
      <Segmented
        :model-value="colorMode"
        :options="modeOptions"
        size="sm"
        block
        @select="onSelectMode"
      />
    </div>

    <div class="space-y-2">
      <div class="flex items-center justify-between">
        <span class="text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.06em] uppercase">
          {{ t('appearance.accent') }}
        </span>
        <span class="text-xs text-[var(--fg-secondary)] font-medium">
          {{ activeAccentLabel }}
        </span>
      </div>
      <div class="flex items-center gap-2.5 pt-0.5">
        <button
          v-for="theme in ACCENT_THEMES"
          :key="theme.id"
          type="button"
          :title="t(theme.labelKey)"
          :aria-label="t(theme.labelKey)"
          class="relative h-6.5 w-6.5 flex cursor-pointer items-center justify-center rounded-full transition-transform duration-150 active:scale-92 hover:scale-108"
          :style="{ backgroundColor: isDark ? theme.swatchDark : theme.swatchLight }"
          :class="accentTheme === theme.id ? 'ring-2 ring-offset-2 ring-[var(--accent-solid)] ring-offset-[var(--surface-elevated)]' : 'ring-1 ring-black/15 dark:ring-white/20'"
          @click="onSelectAccent(theme.id)"
        >
          <span
            v-if="accentTheme === theme.id"
            class="i-lucide-check h-3.5 w-3.5 stroke-[2.5]"
            :class="theme.id === 'mono' && isDark ? 'text-black' : 'text-white'"
          />
        </button>
      </div>
    </div>

    <div class="space-y-2">
      <div class="text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.06em] uppercase">
        {{ t('settings.language') }}
      </div>
      <Segmented
        :model-value="language"
        :options="languageOptions"
        size="sm"
        block
        @update:model-value="onSelectLanguage"
      />
    </div>
  </div>

  <!-- Flat hairline-row layout for Settings page (zero nested cards) -->
  <div v-else class="divide-y divide-[var(--border-subtle)]">
    <div class="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between first:pt-0">
      <div>
        <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
          {{ t('appearance.mode') }}
        </p>
        <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
          {{ t('appearance.localOnly') }}
        </p>
      </div>
      <Segmented
        :model-value="colorMode"
        :options="modeOptions"
        size="md"
        @select="onSelectMode"
      />
    </div>

    <div class="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
          {{ t('appearance.accent') }}
        </p>
        <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
          {{ activeAccentLabel }}
        </p>
      </div>
      <div class="flex items-center gap-2.5">
        <button
          v-for="theme in ACCENT_THEMES"
          :key="theme.id"
          type="button"
          :title="t(theme.labelKey)"
          :aria-label="t(theme.labelKey)"
          class="relative h-7 w-7 flex cursor-pointer items-center justify-center rounded-full transition-transform duration-150 active:scale-92 hover:scale-108"
          :style="{ backgroundColor: isDark ? theme.swatchDark : theme.swatchLight }"
          :class="accentTheme === theme.id ? 'ring-2 ring-offset-2 ring-[var(--accent-solid)] ring-offset-[var(--surface-panel)]' : 'ring-1 ring-black/15 dark:ring-white/20'"
          @click="onSelectAccent(theme.id)"
        >
          <span
            v-if="accentTheme === theme.id"
            class="i-lucide-check h-3.5 w-3.5 stroke-[2.5]"
            :class="theme.id === 'mono' && isDark ? 'text-black' : 'text-white'"
          />
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between last:pb-0">
      <div>
        <p class="text-[13.5px] text-[var(--fg-primary)] font-medium">
          {{ t('settings.language') }}
        </p>
      </div>
      <Segmented
        :model-value="language"
        :options="languageOptions"
        size="md"
        @update:model-value="onSelectLanguage"
      />
    </div>
  </div>
</template>
