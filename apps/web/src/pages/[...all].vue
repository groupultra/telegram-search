<script setup lang="ts">
import { useRouter } from 'vue-router'

import { Button } from '../components/ui/Button'
import { Empty } from '../components/ui/Empty'

defineOptions({ layout: false })

const router = useRouter()
</script>

<template>
  <div class="flex items-center justify-center bg-[var(--surface-canvas)] p-6 min-h-dvh">
    <Empty
      icon="i-lucide-compass"
      title="404 — Page not found"
      description="The page you are looking for does not exist or has moved."
    >
      <Button variant="primary" icon="i-lucide-home" @click="router.push('/')">
        Return to Home
      </Button>
    </Empty>
  </div>
</template>
