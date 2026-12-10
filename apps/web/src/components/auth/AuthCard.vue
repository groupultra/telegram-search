<script setup lang="ts">
import { useSettingsStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'

import { useTheme } from '../../composables/use-theme'
import { BrandMark } from '../ui/BrandMark'

defineProps<{
  icon?: string
  title: string
  description?: string
  wide?: boolean
  brand?: boolean
}>()

const { t, locale } = useI18n()
const settingsStore = useSettingsStore()
const { language } = storeToRefs(settingsStore)
const { isDark, setColorMode } = useTheme()

const languages = [
  { value: 'zh-CN', label: '中文' },
  { value: 'en', label: 'EN' },
  { value: 'ko', label: '한국어' },
]

function toggleTheme(event: Event) {
  setColorMode(isDark.value ? 'light' : 'dark', event)
}

function setLanguage(lang: string) {
  language.value = lang
  locale.value = lang
}
</script>

<template>
  <!-- Standalone entry routes share the ambient canvas; the form sits on a single glass sheet -->
  <div class="relative h-full flex flex-col overflow-y-auto">
    <header class="h-16 flex shrink-0 items-center justify-between px-5">
      <div class="glass-island h-11 flex items-center gap-2 pl-3 pr-4">
        <BrandMark size="sm" class="h-[17px] w-[17px]" />
        <span class="text-[13px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">Telegram Search</span>
      </div>

      <div class="glass-island h-11 flex items-center gap-0.5 px-1.5">
        <button
          v-for="lang in languages"
          :key="lang.value"
          type="button"
          class="spring-press h-8 cursor-pointer rounded-full px-3 text-[12px] font-medium"
          :class="language === lang.value
            ? 'bg-[var(--surface-active)] text-[var(--fg-primary)]'
            : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
          @click="setLanguage(lang.value)"
        >
          {{ lang.label }}
        </button>

        <button
          type="button"
          class="spring-press h-8 w-8 inline-flex cursor-pointer items-center justify-center rounded-full text-[var(--fg-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
          :title="isDark ? t('appearance.light') : t('appearance.dark')"
          :aria-label="isDark ? t('appearance.light') : t('appearance.dark')"
          @click="toggleTheme"
        >
          <span class="h-4 w-4" :class="isDark ? 'i-lucide-moon' : 'i-lucide-sun'" />
        </button>
      </div>
    </header>

    <main
      :class="wide ? 'pt-4 md:pt-6' : 'pt-8 md:pt-[10vh]'"
      class="flex flex-1 items-start justify-center px-4 pb-12"
    >
      <div
        :class="wide ? 'max-w-[560px]' : 'max-w-[420px]'"
        class="glass-sheet anim-rise w-full px-6 py-7 md:px-8 md:py-9"
      >
        <div :class="wide ? 'mb-5' : 'mb-7'">
          <h1 class="text-[26px] text-[var(--fg-primary)] font-semibold leading-[34px] tracking-[-0.03em]">
            {{ title }}
          </h1>
          <p v-if="description" class="mt-2 text-[13.5px] text-[var(--fg-tertiary)] leading-[21px]">
            {{ description }}
          </p>
        </div>

        <slot />
      </div>
    </main>
  </div>
</template>
