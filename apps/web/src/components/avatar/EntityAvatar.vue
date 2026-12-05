<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import { cn } from '@/lib/utils'
import { getAvatarToneStyle } from '@/utils/avatar-tone'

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

// Deterministic warm editorial pastel fallback when an entity has no photo.
const fallbackToneStyle = computed(() =>
  getAvatarToneStyle(props.name || props.id),
)

const sizeClass = computed(() => {
  switch (props.size) {
    case 'xs': return 'h-6 w-6 text-[11px]'
    case 'sm': return 'h-8 w-8 text-xs'
    case 'lg': return 'h-11 w-11 text-base'
    default: return 'h-10 w-10 text-[13px]'
  }
})
</script>

<template>
  <Avatar :class="cn(sizeClass, props.class)">
    <AvatarImage
      v-if="src"
      :src="src"
      :alt="name"
      :class="cn(
        'object-cover transition-opacity duration-200',
        animated ? 'animate-in fade-in duration-200' : '',
      )"
    />
    <AvatarFallback
      class="font-medium select-none"
      :style="fallbackToneStyle"
    >
      {{ initials }}
    </AvatarFallback>
  </Avatar>
</template>
