<script setup lang="ts">
import { ref } from 'vue'

import AppearanceControls from '../../components/appearance/AppearanceControls.vue'

import { ActionIcon } from '../../components/ui/ActionIcon'
import { Badge } from '../../components/ui/Badge'
import { BrandMark } from '../../components/ui/BrandMark'
import { Button } from '../../components/ui/Button'
import { Checkbox } from '../../components/ui/Checkbox'
import { Empty } from '../../components/ui/Empty'
import { FormField } from '../../components/ui/FormField'
import { Input } from '../../components/ui/Input'
import { MessageComposer } from '../../components/ui/MessageComposer'
import { Progress } from '../../components/ui/Progress'
import { Segmented } from '../../components/ui/Segmented'
import { Switch } from '../../components/ui/Switch'
import { Tag } from '../../components/ui/Tag'

const segValue = ref('all')
const switchOn = ref(true)
const checkOn = ref(true)
const composerValue = ref('')
const segOptions = [
  { value: 'all', label: 'All', icon: 'i-lucide-layers' },
  { value: 'messages', label: 'Messages', icon: 'i-lucide-message-circle' },
  { value: 'photos', label: 'Photos', icon: 'i-lucide-image' },
]
</script>

<template>
  <div class="h-full flex flex-col overflow-hidden bg-[var(--surface-panel)]">
    <header class="h-13 flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-6">
      <div class="flex items-center gap-3">
        <BrandMark size="sm" />
        <h1 class="text-[15px] text-[var(--fg-primary)] font-semibold tracking-[-0.01em]">
          Design System Primitives
        </h1>
        <Tag tone="neutral" size="sm">
          Obsidian &amp; Alabaster
        </Tag>
      </div>
    </header>

    <div class="flex-1 overflow-y-auto p-6">
      <div class="grid mx-auto max-w-5xl gap-5 md:grid-cols-2">
        <section class="border border-[var(--border-subtle)] rounded-[14px] bg-[var(--surface-panel)] p-5 space-y-4">
          <div>
            <h2 class="text-sm text-[var(--fg-primary)] font-semibold">
              Buttons
            </h2>
            <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
              Unified 28 / 34 / 40 px control heights and 6 semantic variants.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" icon="i-lucide-refresh-cw">
              Primary
            </Button>
            <Button size="sm" variant="secondary">
              Secondary
            </Button>
            <Button size="sm" variant="outline">
              Outline
            </Button>
            <Button size="sm" variant="ghost">
              Ghost
            </Button>
            <Button size="sm" variant="danger">
              Danger
            </Button>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button size="md" variant="primary" icon="i-lucide-sparkles">
              Primary
            </Button>
            <Button size="md" variant="secondary">
              Secondary
            </Button>
            <Button size="md" variant="outline">
              Outline
            </Button>
            <Button size="md" variant="danger">
              Revoke
            </Button>
            <Button size="md" variant="primary" loading>
              Syncing
            </Button>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <ActionIcon icon="i-lucide-search" size="sm" variant="outline" title="Search" />
            <ActionIcon icon="i-lucide-sliders-horizontal" size="md" variant="subtle" title="Options" />
            <ActionIcon icon="i-lucide-sparkles" size="md" active title="Active" />
            <ActionIcon icon="i-lucide-trash-2" size="md" danger title="Delete" />
          </div>
        </section>

        <section class="border border-[var(--border-subtle)] rounded-[14px] bg-[var(--surface-panel)] p-5 space-y-4">
          <div>
            <h2 class="text-sm text-[var(--fg-primary)] font-semibold">
              Tags, Badges &amp; Progress
            </h2>
            <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
              Low-chroma semantic status tones and tabular numeric counters.
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Tag tone="neutral">
              Default
            </Tag>
            <Tag tone="accent" icon="i-lucide-sparkles">
              Accent
            </Tag>
            <Tag tone="success" icon="i-lucide-check">
              Synced
            </Tag>
            <Tag tone="warning" icon="i-lucide-alert-triangle">
              Rate limited
            </Tag>
            <Tag tone="danger" icon="i-lucide-x-circle">
              Failed
            </Tag>
            <Badge>3</Badge>
            <Badge tone="neutral">
              99+
            </Badge>
          </div>
          <div class="pt-1 space-y-2.5">
            <Progress :model-value="72" tone="accent" />
            <Progress :model-value="94" tone="success" size="sm" />
            <Progress :model-value="35" tone="danger" size="sm" />
          </div>
        </section>

        <section class="border border-[var(--border-subtle)] rounded-[14px] bg-[var(--surface-panel)] p-5 space-y-4">
          <div>
            <h2 class="text-sm text-[var(--fg-primary)] font-semibold">
              Inputs &amp; Composer
            </h2>
            <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
              Outlined, filled, and unified composer inputs.
            </p>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <FormField label="Outlined Field">
              <Input placeholder="gpt-4o-mini" />
            </FormField>
            <FormField label="Filled Search">
              <Input variant="filled" placeholder="Search chats..." />
            </FormField>
          </div>
          <MessageComposer v-model="composerValue" placeholder="Type a message..." />
        </section>

        <section class="border border-[var(--border-subtle)] rounded-[14px] bg-[var(--surface-panel)] p-5 space-y-4">
          <div>
            <h2 class="text-sm text-[var(--fg-primary)] font-semibold">
              Selection &amp; Theme Controls
            </h2>
            <p class="mt-0.5 text-xs text-[var(--fg-tertiary)]">
              Segmented controls, switches, checkboxes, and theme switcher.
            </p>
          </div>
          <Segmented v-model="segValue" :options="segOptions" />
          <div class="flex items-center gap-6 pt-1">
            <label class="flex items-center gap-2.5 text-xs text-[var(--fg-primary)] font-medium">
              <Switch v-model:checked="switchOn" />
              Sync media
            </label>
            <label class="flex items-center gap-2 text-xs text-[var(--fg-primary)] font-medium">
              <Checkbox v-model="checkOn" />
              Select chat
            </label>
          </div>
          <div class="border-t border-[var(--border-subtle)] pt-3">
            <AppearanceControls compact />
          </div>
        </section>

        <section class="border border-[var(--border-subtle)] rounded-[14px] bg-[var(--surface-panel)] p-5 md:col-span-2">
          <Empty
            icon="i-lucide-message-square-dashed"
            title="Select a conversation"
            description="Pick a chat from the sidebar or press ⌘K to search across all synced messages."
            compact
          >
            <Button size="sm" variant="primary" icon="i-lucide-search">
              Open Search
            </Button>
            <Button size="sm" variant="outline">
              Go to Sync
            </Button>
          </Empty>
        </section>
      </div>
    </div>
  </div>
</template>
