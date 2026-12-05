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

function toggleTheme() {
  setColorMode(isDark.value ? 'light' : 'dark')
}

function setLanguage(lang: string) {
  language.value = lang
  locale.value = lang
}
</script>

<template>
  <div class="relative flex flex-col bg-[var(--surface-panel)] min-h-dvh">
    <!-- Minimal hanging brand mark (x=32, y=32) + quiet plain-text utility toggles -->
    <header class="h-16 flex shrink-0 items-center justify-between px-5 md:px-[32px]">
      <BrandMark size="sm" />

      <div class="flex items-center gap-5 text-[12px]">
        <div class="flex items-center gap-3">
          <button
            v-for="lang in languages"
            :key="lang.value"
            type="button"
            class="cursor-pointer transition-colors"
            :class="language === lang.value
              ? 'text-[var(--fg-primary)] font-medium'
              : 'text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)]'"
            @click="setLanguage(lang.value)"
          >
            {{ lang.label }}
          </button>
        </div>

        <button
          type="button"
          class="cursor-pointer text-[var(--fg-tertiary)] transition-colors hover:text-[var(--fg-primary)]"
          @click="toggleTheme"
        >
          {{ isDark ? t('appearance.light') : t('appearance.dark') }}
        </button>
      </div>
    </header>

    <!-- Single calm left-aligned editorial column on pure paper -->
    <main
      :class="wide ? 'pt-6 md:pt-10' : 'pt-12 md:pt-24'"
      class="flex flex-1 items-start justify-center px-5 pb-12"
    >
      <div
        :class="wide ? 'max-w-[520px]' : 'max-w-[380px]'"
        class="w-full"
      >
        <div :class="wide ? 'mb-6' : 'mb-8'">
          <h1 class="text-[22px] text-[var(--fg-primary)] font-normal leading-[30px] tracking-[-0.02em]">
            {{ title }}
          </h1>
          <p v-if="description" class="mt-2 text-[13px] text-[var(--fg-tertiary)] leading-[20px]">
            {{ description }}
          </p>
        </div>

        <slot />
      </div>
    </main>
  </div>
</template>
