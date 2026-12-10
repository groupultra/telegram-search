import lucide from '@iconify-json/lucide/icons.json'
import presetAnimations from 'unocss-preset-animations'
import presetShadcn from 'unocss-preset-shadcn'

import {
  defineConfig,
  presetAttributify,
  presetIcons,
  presetWebFonts,
  presetWind3,
} from 'unocss'
import { presetScrollbar } from 'unocss-preset-scrollbar'

export default defineConfig({
  content: {
    pipeline: {
      // NOTICE: the defaults skip plain .ts files, so utilities that only appear in
      // shared class constants (src/components/ui/styles.ts) were never generated
      // unless a .vue file happened to use the same class.
      include: [
        /\.(vue|svelte|[jt]sx|vine\.ts|mdx?|astro|elm|php|phtml|html)($|\?)/,
        /components\/ui\/styles\.ts($|\?)/,
      ],
    },
  },
  presets: [
    presetWind3(),
    presetAttributify(),
    presetIcons({
      collections: {
        lucide: () => lucide,
      },
      scale: 1.2,
      warn: true,
    }),
    presetWebFonts({
      provider: 'none',
      fonts: {
        sans: 'Geist, Inter',
        mono: 'Geist Mono, JetBrains Mono, Fira Code',
      },
    }),
    presetAnimations(),
    presetScrollbar({
      scrollbarWidth: '6px',
      scrollbarHeight: '6px',
      scrollbarTrackRadius: '4px',
      scrollbarThumbRadius: '4px',
    }),
    presetShadcn({
      color: 'zinc',
    }),
  ],
  theme: {
    colors: {
      'surface-canvas': 'var(--surface-canvas)',
      'surface-panel': 'var(--surface-panel)',
      'surface-subtle': 'var(--surface-subtle)',
      'surface-muted': 'var(--surface-muted)',
      'surface-elevated': 'var(--surface-elevated)',
      'surface-hover': 'var(--surface-hover)',
      'surface-active': 'var(--surface-active)',
      'line-subtle': 'var(--border-subtle)',
      'line-default': 'var(--border-default)',
      'line-strong': 'var(--border-strong)',
      'fg-primary': 'var(--fg-primary)',
      'fg-secondary': 'var(--fg-secondary)',
      'fg-tertiary': 'var(--fg-tertiary)',
      'fg-quaternary': 'var(--fg-quaternary)',
      'brand-solid': 'var(--accent-solid)',
      'brand-hover': 'var(--accent-solid-hover)',
      'brand-fg': 'var(--accent-fg)',
      'brand-soft': 'var(--accent-soft)',
      'brand-soft-hover': 'var(--accent-soft-hover)',
      'brand-soft-fg': 'var(--accent-soft-fg)',
      'status-success': 'var(--status-success)',
      'status-success-soft': 'var(--status-success-soft)',
      'status-success-fg': 'var(--status-success-fg)',
      'status-warning': 'var(--status-warning)',
      'status-warning-soft': 'var(--status-warning-soft)',
      'status-warning-fg': 'var(--status-warning-fg)',
      'status-danger': 'var(--status-danger)',
      'status-danger-hover': 'var(--status-danger-hover)',
      'status-danger-soft': 'var(--status-danger-soft)',
      'status-danger-fg': 'var(--status-danger-fg)',
      'status-info': 'var(--status-info)',
      'status-info-soft': 'var(--status-info-soft)',
      'status-info-fg': 'var(--status-info-fg)',
      'border': 'hsl(var(--border))',
      'input': 'hsl(var(--input))',
      'ring': 'hsl(var(--ring))',
      'background': 'hsl(var(--background))',
      'foreground': 'hsl(var(--foreground))',
      'primary': {
        DEFAULT: 'hsl(var(--primary))',
        foreground: 'hsl(var(--primary-foreground))',
      },
      'secondary': {
        DEFAULT: 'hsl(var(--secondary))',
        foreground: 'hsl(var(--secondary-foreground))',
      },
      'destructive': {
        DEFAULT: 'hsl(var(--destructive))',
        foreground: 'hsl(var(--destructive-foreground))',
      },
      'muted': {
        DEFAULT: 'hsl(var(--muted))',
        foreground: 'hsl(var(--muted-foreground))',
      },
      'accent': {
        DEFAULT: 'hsl(var(--accent))',
        foreground: 'hsl(var(--accent-foreground))',
      },
      'popover': {
        DEFAULT: 'hsl(var(--popover))',
        foreground: 'hsl(var(--popover-foreground))',
      },
      'card': {
        DEFAULT: 'hsl(var(--card))',
        foreground: 'hsl(var(--card-foreground))',
      },
    },
    borderRadius: {
      lg: 'var(--radius-lg)',
      md: 'var(--radius-md)',
      sm: 'var(--radius-sm)',
    },
  },
})
