<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import AppearanceControls from '../appearance/AppearanceControls.vue'

import { ActionIcon } from '../ui/ActionIcon'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover'

const { t } = useI18n()
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <slot>
        <ActionIcon icon="i-lucide-palette" size="sm" :title="t('appearance.title')" />
      </slot>
    </PopoverTrigger>
    <PopoverContent align="end" :side-offset="8" class="w-72 p-4">
      <AppearanceControls compact />
    </PopoverContent>
  </Popover>
</template>
