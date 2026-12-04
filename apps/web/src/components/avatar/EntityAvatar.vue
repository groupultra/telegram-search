<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { cn } from '@/lib/utils'

import { useEntityAvatar } from '../../composables/useEntityAvatar'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from '../ui/Avatar'

interface Props {
  entity: 'self' | 'other'
  id: string | number
  entityType?: 'chat' | 'user'
  fileId?: string | number
  name?: string
  size?: 'xs' | 'sm' | 'md' | 'lg'
  ensureOnMount?: boolean
  forceRefresh?: boolean
  class?: string
}

const props = withDefaults(defineProps<Props>(), {
  ensureOnMount: true,
  forceRefresh: true,
  size: 'md',
})

const { src } = useEntityAvatar(props)

const animated = ref(false)
watch(src, (newVal, oldVal) => {
  const hadBefore = Boolean(oldVal)
  const hasNow = Boolean(newVal)
  animated.value = !hadBefore && hasNow
})

const segmenter = typeof Intl.Segmenter !== 'undefined'
  ? new Intl.Segmenter('zh-CN', { granularity: 'grapheme' })
  : null

const initials = computed(() => {
  if (!props.name)
    return ''

  if (segmenter) {
    const iterator = segmenter.segment(props.name)[Symbol.iterator]()
    const segment = iterator.next().value
    if (segment) {
      return segment.segment.toUpperCase()
    }
  }

  return props.name.trim().charAt(0).toUpperCase()
})

// Calm, low-chroma editorial avatar tints that pair cleanly with monochrome & accent themes.
const fallbackToneClass = computed(() => {
  if (!props.name)
    return 'bg-[var(--surface-muted)] text-[var(--fg-secondary)]'

  const tones = [
    'bg-zinc-200/80 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200',
    'bg-slate-200/80 text-slate-700 dark:bg-slate-800/90 dark:text-slate-200',
    'bg-sky-100/90 text-sky-700 dark:bg-sky-950/80 dark:text-sky-300',
    'bg-indigo-100/90 text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300',
    'bg-violet-100/90 text-violet-700 dark:bg-violet-950/80 dark:text-violet-300',
    'bg-emerald-100/90 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300',
    'bg-teal-100/90 text-teal-700 dark:bg-teal-950/80 dark:text-teal-300',
    'bg-amber-100/90 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300',
    'bg-rose-100/90 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300',
  ]
  const index = props.name.trim().split('').reduce((acc, char) => acc + char.charCodeAt(0), 0)
  return tones[index % tones.length]
})

const sizeClass = computed(() => {
  switch (props.size) {
    case 'xs': return 'h-6 w-6 text-[11px]'
    case 'sm': return 'h-8 w-8 text-xs'
    case 'lg': return 'h-11 w-11 text-base'
    default: return 'h-9.5 w-9.5 text-[13px]'
  }
})
</script>

<template>
  <Avatar :class="cn('ring-1 ring-[var(--border-subtle)]', sizeClass, props.class)">
    <AvatarImage
      v-if="src"
      :src="src"
      :alt="name"
      :class="cn(
        'object-cover transition-all duration-300',
        animated ? 'animate-in fade-in zoom-in-95 duration-300' : '',
      )"
    />
    <AvatarFallback :class="cn('font-semibold select-none', fallbackToneClass)">
      {{ initials }}
    </AvatarFallback>
  </Avatar>
</template>
