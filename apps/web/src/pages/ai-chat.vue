<script setup lang="ts">
import { onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()

onMounted(() => {
  void router.replace({
    path: '/',
    query: {
      ...route.query,
      mode: 'ask',
    },
  })
})
</script>

<template>
  <div class="h-full bg-[var(--surface-panel)]" />
</template>
