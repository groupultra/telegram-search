import { useColorMode } from '@vueuse/core'
import { computed, nextTick, ref, watch } from 'vue'

import { runThemeAppearanceTransition } from '../lib/utils'

export type ColorModePreference = 'light' | 'dark' | 'auto'
export type AccentTheme = 'mono' | 'blue' | 'violet' | 'emerald' | 'amber' | 'rose'

export interface AccentThemeOption {
  id: AccentTheme
  labelKey: string
  swatchLight: string
  swatchDark: string
}

export const ACCENT_THEME_STORAGE_KEY = 'tg-search:accent-theme'
export const VALID_ACCENT_THEMES: readonly AccentTheme[] = ['mono', 'blue', 'violet', 'emerald', 'amber', 'rose']

export const ACCENT_THEMES: readonly AccentThemeOption[] = [
  { id: 'mono', labelKey: 'appearance.accents.mono', swatchLight: '#18181b', swatchDark: '#f4f4f5' },
  { id: 'blue', labelKey: 'appearance.accents.blue', swatchLight: '#2563eb', swatchDark: '#3b82f6' },
  { id: 'violet', labelKey: 'appearance.accents.violet', swatchLight: '#6d28d9', swatchDark: '#8b5cf6' },
  { id: 'emerald', labelKey: 'appearance.accents.emerald', swatchLight: '#059669', swatchDark: '#10b981' },
  { id: 'amber', labelKey: 'appearance.accents.amber', swatchLight: '#d97706', swatchDark: '#f59e0b' },
  { id: 'rose', labelKey: 'appearance.accents.rose', swatchLight: '#e11d48', swatchDark: '#f43f5e' },
]

function readStoredAccent(): AccentTheme {
  if (typeof window === 'undefined') {
    return 'mono'
  }

  try {
    const stored = window.localStorage.getItem(ACCENT_THEME_STORAGE_KEY)
    if (stored && (VALID_ACCENT_THEMES as readonly string[]).includes(stored)) {
      return stored as AccentTheme
    }
  }
  catch {
    // Ignore storage access failures in restricted environments.
  }

  return 'mono'
}

const accentTheme = ref<AccentTheme>(readStoredAccent())
let accentWatcherInitialized = false

function applyAccentAttribute(accent: AccentTheme) {
  if (typeof document === 'undefined') {
    return
  }

  if (accent === 'mono') {
    document.documentElement.removeAttribute('data-accent')
  }
  else {
    document.documentElement.setAttribute('data-accent', accent)
  }
}

export function useTheme() {
  const mode = useColorMode({
    emitAuto: true,
    storageKey: 'vueuse-color-scheme',
  })

  if (!accentWatcherInitialized) {
    accentWatcherInitialized = true
    applyAccentAttribute(accentTheme.value)
    watch(accentTheme, (next) => {
      applyAccentAttribute(next)
      try {
        window.localStorage.setItem(ACCENT_THEME_STORAGE_KEY, next)
      }
      catch {
        // Ignore storage write errors.
      }
    })
  }

  const isDark = computed(() => mode.state.value === 'dark')

  const colorMode = computed<ColorModePreference>({
    get: () => {
      const raw = mode.store.value
      if (raw === 'light' || raw === 'dark' || raw === 'auto') {
        return raw
      }
      return 'auto'
    },
    set: (value) => {
      mode.store.value = value
    },
  })

  function setColorMode(next: ColorModePreference, event?: Event) {
    if (colorMode.value === next) {
      return
    }

    if (event) {
      void runThemeAppearanceTransition(event, async () => {
        colorMode.value = next
        await nextTick()
      })
      return
    }

    colorMode.value = next
  }

  function setAccentTheme(next: AccentTheme) {
    accentTheme.value = next
  }

  return {
    accentTheme,
    colorMode,
    isDark,
    setAccentTheme,
    setColorMode,
  }
}
