<script setup lang="ts">
import { useAccountStore, useSessionStore } from '@tg-search/client'
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import { getAvatarToneStyle } from '@/utils/avatar-tone'

import EntityAvatar from '../avatar/EntityAvatar.vue'

import { Button } from '../ui/Button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/DropdownMenu'

withDefaults(defineProps<{
  compact?: boolean
}>(), {
  compact: false,
})

const { t } = useI18n()
const router = useRouter()
const accountStore = useAccountStore()
const sessionStore = useSessionStore()
const { activeSession, activeSessionId } = storeToRefs(sessionStore)

const allAccounts = computed(() => accountStore.handleAuth().getAllAccounts())

const displayName = computed(() => {
  const me = activeSession.value?.me
  if (me?.name)
    return me.name
  if (me?.username)
    return `@${me.username}`
  return t('common.unknown')
})

const initialLetter = computed(() => {
  const label = displayName.value.replace(/^@/, '').trim()
  return label ? label[0].toUpperCase() : 'T'
})

function accountInitial(name?: string, username?: string) {
  const raw = (name || username || 'T').replace(/^@/, '').trim()
  return raw ? raw[0].toUpperCase() : 'T'
}

function switchAccount(sessionId: string) {
  if (sessionId === activeSessionId.value)
    return
  accountStore.handleAuth().switchAccount(sessionId)
}

function addAccount() {
  accountStore.handleAuth().addNewAccount()
  void router.push('/login')
}

function openSettings() {
  void router.push('/settings')
}

function logout() {
  accountStore.handleAuth().logout()
  void router.push('/login')
}
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <button
        v-if="compact"
        type="button"
        class="spring-press h-8 w-8 inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full hover:ring-2 hover:ring-[var(--accent-ring)]"
        :title="displayName"
        :aria-label="t('settings.switchAccount')"
      >
        <EntityAvatar
          v-if="activeSession?.me?.id"
          :id="activeSession.me.id"
          :key="activeSession.me.id"
          entity="self"
          :name="displayName"
          size="sm"
          class="h-8 w-8"
        />
        <span
          v-else
          class="h-8 w-8 inline-flex items-center justify-center rounded-full text-[12px] font-semibold"
          :style="getAvatarToneStyle(displayName)"
        >
          {{ initialLetter }}
        </span>
      </button>

      <Button
        v-else
        type="button"
        variant="ghost"
        size="sm"
        class="h-8 max-w-[180px] gap-2 px-2 text-[12.5px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
      >
        <span
          class="h-5.5 w-5.5 inline-flex shrink-0 items-center justify-center rounded-full text-[10.5px] font-medium"
          :style="getAvatarToneStyle(displayName)"
        >
          {{ initialLetter }}
        </span>
        <span class="truncate">{{ displayName }}</span>
        <span class="i-lucide-chevrons-up-down h-3.5 w-3.5 shrink-0 text-[var(--fg-tertiary)]" />
      </Button>
    </DropdownMenuTrigger>

    <DropdownMenuContent align="end" :side-offset="8" class="w-60">
      <DropdownMenuLabel>
        {{ t('settings.switchAccount') }}
      </DropdownMenuLabel>

      <DropdownMenuItem
        v-for="acc in allAccounts"
        :key="acc.uuid"
        class="justify-between gap-2"
        @select="switchAccount(acc.uuid)"
      >
        <div class="min-w-0 flex items-center gap-2.5">
          <span
            class="h-6 w-6 inline-flex shrink-0 items-center justify-center rounded-full text-[11px] font-medium"
            :style="getAvatarToneStyle(acc.me?.name || acc.me?.username || acc.uuid)"
          >
            {{ accountInitial(acc.me?.name, acc.me?.username) }}
          </span>
          <div class="min-w-0">
            <p class="truncate text-[13px] text-[var(--fg-primary)] font-medium leading-tight">
              {{ acc.me?.name || acc.uuid.slice(0, 6) }}
            </p>
            <p v-if="acc.me?.username" class="truncate text-[11px] text-[var(--fg-tertiary)] leading-tight">
              @{{ acc.me.username }}
            </p>
          </div>
        </div>
        <span
          v-if="acc.uuid === activeSessionId"
          class="i-lucide-check h-3.5 w-3.5 shrink-0 text-[var(--fg-primary)]"
        />
      </DropdownMenuItem>

      <DropdownMenuSeparator />

      <DropdownMenuItem @select="addAccount">
        <span class="i-lucide-plus h-3.5 w-3.5 text-[var(--fg-tertiary)]" />
        <span>{{ t('settings.addAccount') }}</span>
      </DropdownMenuItem>

      <DropdownMenuItem @select="openSettings">
        <span class="i-lucide-settings h-3.5 w-3.5 text-[var(--fg-tertiary)]" />
        <span>{{ t('settings.settings') }}</span>
      </DropdownMenuItem>

      <DropdownMenuSeparator />

      <DropdownMenuItem
        class="text-[var(--status-danger-fg)] focus:text-[var(--status-danger-fg)]"
        @select="logout"
      >
        <span class="i-lucide-log-out h-3.5 w-3.5" />
        <span>{{ t('settings.logout') }}</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
