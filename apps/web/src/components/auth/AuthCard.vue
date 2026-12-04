<script setup lang="ts">
import { LOGIN_GRADIENT_TITLE_CLASS } from '../../pages/login/styles'

defineProps<{
  icon: string
  title: string
  description?: string
  wide?: boolean
}>()
</script>

<template>
  <div class="relative isolate h-[100dvh] flex items-start justify-center overflow-y-auto px-4 pb-24 pt-6 font-sans md:py-10">
    <div
      :class="wide ? 'max-w-lg py-7 md:px-9 md:py-8' : 'max-w-md py-10 md:px-12 md:py-12'"
      class="[animation-duration:800ms] [animation-timing-function:cubic-bezier(0.16,1,0.3,1)] relative z-10 my-auto w-full animate-in overflow-hidden border border-border/60 rounded-3xl bg-card/95 px-6 shadow-2xl backdrop-blur-xl fade-in zoom-in-95 slide-in-from-bottom-4"
    >
      <div :class="wide ? 'mb-6' : 'mb-8'" class="text-center">
        <div :class="wide ? 'mb-4 h-12 w-12' : 'mb-6 h-16 w-16'" class="mx-auto flex items-center justify-center rounded-2xl from-primary/20 to-primary/5 bg-gradient-to-br text-primary shadow-inner ring-1 ring-border/50">
          <span :class="[icon, wide ? 'h-6 w-6' : 'h-8 w-8']" />
        </div>
        <h1 :class="`text-2xl md:text-3xl ${LOGIN_GRADIENT_TITLE_CLASS}`">
          {{ title }}
        </h1>
        <p v-if="description" class="mt-3 text-base text-muted-foreground/80">
          {{ description }}
        </p>
      </div>
      <slot />
    </div>
  </div>
</template>
