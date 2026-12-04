<script lang="ts" setup>
import { useAccountStore, useSessionStore } from '@tg-search/client'
import { useMediaQuery } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import {
  DrawerRoot as Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerOverlay,
  DrawerPortal,
  DrawerTitle,
  DrawerTrigger,
} from 'vaul-vue'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import EntityAvatar from '../avatar/EntityAvatar.vue'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/DropdownMenu'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const isMobile = useMediaQuery('(max-width: 767px)')
const isOpen = ref(false)

const accountStore = useAccountStore()
const { isReady } = storeToRefs(accountStore)
const { activeSessionId, activeSession } = storeToRefs(useSessionStore())

function handleLoginLogout() {
  isOpen.value = false
  if (isReady.value) {
    accountStore.handleAuth().logout()
  }
  else {
    void router.push({
      path: '/login',
      query: { redirect: route.fullPath },
    })
  }
}

function handleAddAccount() {
  isOpen.value = false
  accountStore.handleAuth().addNewAccount()
  void router.push({
    path: '/login',
    query: { redirect: route.fullPath },
  })
}

function handleSwitchAccount(sessionId: string) {
  accountStore.handleAuth().switchAccount(sessionId)
  isOpen.value = false
}

const username = computed(() => activeSession.value?.me?.name)
const allAccounts = computed(() => accountStore.handleAuth().getAllAccounts())
</script>

<template>
  <!-- Mobile Drawer -->
  <Drawer v-if="isMobile" v-model:open="isOpen">
    <DrawerTrigger as-child>
      <slot>
        <button
          v-if="activeSession?.me?.id != null"
          type="button"
          class="h-8 w-8 overflow-hidden rounded-full transition-transform active:scale-95"
        >
          <EntityAvatar
            :id="activeSession.me.id"
            entity="self"
            entity-type="user"
            :name="activeSession.me.name"
            size="sm"
          />
        </button>
        <button
          v-else
          type="button"
          class="h-8 w-8 flex items-center justify-center border border-[var(--border-default)] rounded-full bg-[var(--surface-subtle)] text-[var(--fg-tertiary)]"
        >
          <span class="i-lucide-user h-4 w-4" />
        </button>
      </slot>
    </DrawerTrigger>
    <DrawerPortal>
      <DrawerOverlay class="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]" />
      <DrawerContent
        class="fixed bottom-0 left-0 right-0 z-50 flex flex-col border-t border-[var(--border-default)] rounded-t-[18px] bg-[var(--surface-elevated)] outline-none"
      >
        <div class="p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <div class="mx-auto mb-5 h-1 w-10 rounded-full bg-[var(--border-strong)]" />

          <div class="mb-5 flex items-center gap-3.5 border border-[var(--border-subtle)] rounded-[12px] bg-[var(--surface-subtle)] p-3.5">
            <EntityAvatar
              v-if="activeSession?.me?.id != null"
              :id="activeSession.me.id"
              entity="self"
              entity-type="user"
              :name="activeSession.me.name"
              size="lg"
            />
            <div v-else class="h-11 w-11 flex items-center justify-center rounded-full bg-[var(--surface-muted)] text-[var(--fg-tertiary)]">
              <span class="i-lucide-user h-5 w-5" />
            </div>
            <div class="min-w-0 flex-1">
              <DrawerTitle class="truncate text-[15px] text-[var(--fg-primary)] font-semibold">
                {{ activeSession?.me?.name || t('settings.notLoggedIn') }}
              </DrawerTitle>
              <DrawerDescription v-if="activeSession?.me?.id" class="mt-0.5 text-xs text-[var(--fg-tertiary)] font-mono">
                ID {{ activeSession.me.id }}
              </DrawerDescription>
            </div>
          </div>

          <div v-if="allAccounts.length > 0" class="mb-4 space-y-1">
            <div class="px-2 py-1 text-[11px] text-[var(--fg-tertiary)] font-semibold tracking-[0.05em] uppercase">
              {{ t('settings.switchAccount') }}
            </div>
            <button
              v-for="account in allAccounts"
              :key="account.uuid"
              type="button"
              class="w-full flex items-center gap-3 rounded-[10px] px-2.5 py-2 text-left transition-colors"
              :class="account.uuid === activeSessionId ? 'bg-[var(--surface-subtle)]' : 'hover:bg-[var(--surface-hover)]'"
              @click="handleSwitchAccount(account.uuid)"
            >
              <EntityAvatar
                v-if="account.me?.id"
                :id="account.me.id"
                entity="other"
                entity-type="user"
                :name="account.me.name"
                size="sm"
              />
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm text-[var(--fg-primary)] font-medium">
                  {{ account.me?.name || t('common.unknown') }}
                </p>
                <p class="truncate text-xs text-[var(--fg-tertiary)] font-mono">
                  ID {{ account.me?.id }}
                </p>
              </div>
              <span v-if="account.uuid === activeSessionId" class="i-lucide-check h-4 w-4 text-[var(--accent-soft-fg)]" />
            </button>
          </div>

          <div class="border-t border-[var(--border-subtle)] pt-3 space-y-1">
            <button
              type="button"
              class="w-full flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-sm text-[var(--fg-primary)] font-medium hover:bg-[var(--surface-hover)]"
              @click="handleAddAccount"
            >
              <span class="i-lucide-plus h-4 w-4 text-[var(--fg-secondary)]" />
              {{ t('settings.addAccount') }}
            </button>

            <button
              type="button"
              class="w-full flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-sm text-[var(--status-danger-fg)] font-medium hover:bg-[var(--status-danger-soft)]"
              @click="handleLoginLogout"
            >
              <span class="i-lucide-log-out h-4 w-4" />
              {{ isReady ? t('settings.logout') : t('login.login') }}
            </button>
          </div>
        </div>
      </DrawerContent>
    </DrawerPortal>
  </Drawer>

  <!-- Desktop Dropdown -->
  <DropdownMenu v-else>
    <DropdownMenuTrigger as-child>
      <slot>
        <button
          v-if="activeSession?.me?.id != null"
          type="button"
          class="h-7 w-7 cursor-pointer overflow-hidden rounded-full transition-opacity hover:opacity-85"
          :title="username || 'Account'"
        >
          <EntityAvatar
            :id="activeSession.me.id"
            entity="self"
            entity-type="user"
            :name="username"
            size="xs"
          />
        </button>
        <button
          v-else
          type="button"
          class="h-7 w-7 inline-flex cursor-pointer items-center justify-center rounded-full bg-[var(--surface-subtle)] text-[var(--fg-tertiary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--fg-primary)]"
          :title="t('login.login')"
        >
          <span class="i-lucide-user h-3.5 w-3.5" />
        </button>
      </slot>
    </DropdownMenuTrigger>
    <DropdownMenuContent
      class="w-64 p-1.5"
      align="end"
      side="bottom"
      :side-offset="8"
    >
      <div class="mb-1 flex items-center gap-2.5 rounded-[9px] bg-[var(--surface-subtle)] px-2.5 py-2">
        <EntityAvatar
          v-if="activeSession?.me?.id != null"
          :id="activeSession.me.id"
          entity="self"
          entity-type="user"
          :name="username"
          size="sm"
        />
        <div v-else class="h-8 w-8 flex shrink-0 items-center justify-center rounded-full bg-[var(--surface-muted)] text-[var(--fg-tertiary)]">
          <span class="i-lucide-user h-4 w-4" />
        </div>
        <div class="min-w-0 flex-1">
          <p class="truncate text-[13px] text-[var(--fg-primary)] font-semibold">
            {{ username || t('settings.notLoggedIn') }}
          </p>
          <p v-if="activeSession?.me?.id" class="truncate text-[11px] text-[var(--fg-tertiary)] font-mono">
            ID {{ activeSession.me.id }}
          </p>
        </div>
      </div>

      <DropdownMenuGroup v-if="allAccounts.length > 0">
        <DropdownMenuLabel>
          {{ t('settings.switchAccount') }}
        </DropdownMenuLabel>
        <DropdownMenuItem
          v-for="account in allAccounts"
          :key="account.uuid"
          class="justify-between py-2"
          @select="handleSwitchAccount(account.uuid)"
        >
          <div class="min-w-0 flex items-center gap-2.5">
            <EntityAvatar
              v-if="account.me?.id"
              :id="account.me.id"
              entity="other"
              entity-type="user"
              :name="account.me.name"
              size="xs"
            />
            <span class="truncate text-[13px] font-medium">{{ account.me?.name || t('common.unknown') }}</span>
          </div>
          <span
            v-if="account.uuid === activeSessionId"
            class="i-lucide-check h-3.5 w-3.5 shrink-0 text-[var(--accent-soft-fg)]"
          />
        </DropdownMenuItem>
      </DropdownMenuGroup>

      <DropdownMenuSeparator />

      <DropdownMenuGroup>
        <DropdownMenuItem @select="handleAddAccount">
          <span class="i-lucide-plus h-3.5 w-3.5 text-[var(--fg-secondary)]" />
          <span>{{ t('settings.addAccount') }}</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          class="text-[var(--status-danger-fg)] focus:bg-[var(--status-danger-soft)] focus:text-[var(--status-danger-fg)]"
          @select="handleLoginLogout"
        >
          <span class="i-lucide-log-out h-3.5 w-3.5" />
          <span>{{ isReady ? t('settings.logout') : t('login.login') }}</span>
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
