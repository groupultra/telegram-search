import { useColorMode } from '@vueuse/core'
import { computed, nextTick, ref, watch } from 'vue'

import { runThemeAppearanceTransition } from '../lib/utils'

export type ColorModePreference = 'light' | 'dark' | 'auto'
export type AccentTheme = 'terracotta' | 'mono' | 'blue' | 'violet' | 'emerald' | 'amber' | 'rose'

export interface AccentThemeOption {
  id: AccentTheme
  labelKey: string
  swatchLight: string
  swatchDark: string
}

export const ACCENT_THEME_STORAGE_KEY = 'tg-search:accent-theme'
export const DEFAULT_ACCENT_THEME: AccentTheme = 'blue'
export const VALID_ACCENT_THEMES: readonly AccentTheme[] = ['blue', 'terracotta', 'emerald', 'violet', 'amber', 'rose', 'mono']

export const ACCENT_THEMES: readonly AccentThemeOption[] = [
  { id: 'blue', labelKey: 'appearance.accents.blue', swatchLight: '#1f8fe6', swatchDark: '#4db2ff' },
  { id: 'emerald', labelKey: 'appearance.accents.emerald', swatchLight: '#169873', swatchDark: '#2cc498' },
  { id: 'violet', labelKey: 'appearance.accents.violet', swatchLight: '#5b5bd6', swatchDark: '#8486ff' },
  { id: 'terracotta', labelKey: 'appearance.accents.terracotta', swatchLight: '#b85836', swatchDark: '#d97757' },
  { id: 'amber', labelKey: 'appearance.accents.amber', swatchLight: '#c97a16', swatchDark: '#f0ab42' },
  { id: 'rose', labelKey: 'appearance.accents.rose', swatchLight: '#de4c64', swatchDark: '#f06c84' },
  { id: 'mono', labelKey: 'appearance.accents.mono', swatchLight: '#0f1c2e', swatchDark: '#edf4fc' },
]

function readStoredAccent(): AccentTheme {
  if (typeof window === 'undefined') {
    return DEFAULT_ACCENT_THEME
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

  return DEFAULT_ACCENT_THEME
}

const accentTheme = ref<AccentTheme>(readStoredAccent())
let accentWatcherInitialized = false

function applyAccentAttribute(accent: AccentTheme) {
  if (typeof document === 'undefined') {
    return
  }

  if (accent === DEFAULT_ACCENT_THEME) {
    document.documentElement.removeAttribute('data-accent')
  }
  else {
    document.documentElement.setAttribute('data-accent', accent)
  }
}

export function useTheme() {
  const mode = useColorMode({
    emitAuto: true,
    // Dark is the designed-for default; anyone who already picked a mode keeps it.
    initialValue: 'dark',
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
