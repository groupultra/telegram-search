<script setup lang="ts">
import { useSettingsStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'

import { useTheme } from '../../composables/use-theme'
import { BrandMark } from '../ui/BrandMark'
import { Button } from '../ui/Button'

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
    <!-- Minimal hanging brand mark (x=32, y=32) + shadcn ghost utility controls -->
    <header class="h-16 flex shrink-0 items-center justify-between px-5 md:px-[32px]">
      <BrandMark size="sm" />

      <div class="flex items-center gap-1">
        <Button
          v-for="lang in languages"
          :key="lang.value"
          type="button"
          :variant="language === lang.value ? 'secondary' : 'ghost'"
          size="sm"
          class="h-7 px-2 text-[12px]"
          @click="setLanguage(lang.value)"
        >
          {{ lang.label }}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          :icon="isDark ? 'i-lucide-sun' : 'i-lucide-moon'"
          class="ml-1 h-7 w-7 text-[var(--fg-secondary)]"
          :title="isDark ? t('appearance.light') : t('appearance.dark')"
          @click="toggleTheme"
        />
      </div>
    </header>

    <!-- Card-free centered shadcn editorial column on pure paper -->
    <main
      :class="wide ? 'pt-6 md:pt-8' : 'pt-12 md:pt-24'"
      class="flex flex-1 items-start justify-center px-5 pb-12"
    >
      <div
        :class="wide ? 'max-w-[520px]' : 'max-w-[380px]'"
        class="w-full"
      >
        <div :class="wide ? 'mb-5' : 'mb-7'">
          <h1 class="text-[22px] text-[var(--fg-primary)] font-semibold leading-[30px] tracking-[-0.02em]">
            {{ title }}
          </h1>
          <p v-if="description" class="mt-1.5 text-[13px] text-[var(--fg-tertiary)] leading-[20px]">
            {{ description }}
          </p>
        </div>

        <slot />
      </div>
    </main>
  </div>
</template>
