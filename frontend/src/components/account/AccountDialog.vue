<script setup lang="ts">
import { Bell, KeyRound, LogOutIcon, User } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import AccountCustomization from '@/components/account/AccountCustomization.vue'
import AccountDangerZone from '@/components/account/AccountDangerZone.vue'
import AccountHeader from '@/components/account/AccountHeader.vue'
import AccountNickname from '@/components/account/AccountNickname.vue'
import AccountNotifications from '@/components/account/AccountNotifications.vue'
import ConnectedAccounts from '@/components/account/ConnectedAccounts.vue'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { WORKSPACE_REGISTRY } from '@/lib/workspaces'
import { ROUTER_PATHS } from '@/router/router-paths'
import { useAccountDialog } from '@/stores/use-account-dialog'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import type { Component } from 'vue'

type AccountTabId = 'profile' | 'notifications' | 'access'

interface AccountTab {
  id: AccountTabId
  label: string
  icon: Component
}

const TABS: readonly AccountTab[] = [
  { id: 'profile', label: 'Профиль', icon: User },
  { id: 'notifications', label: 'Уведомления', icon: Bell },
  { id: 'access', label: 'Доступ', icon: KeyRound },
]

const studioIcon = WORKSPACE_REGISTRY.studio.icon

const accountDialog = useAccountDialog()
const userStore = useUser()
const { user, isRealAdmin } = storeToRefs(userStore)
const router = useRouter()

const activeTab = ref<AccountTabId>('profile')
const visitedTabs = ref<Set<AccountTabId>>(new Set(['profile']))
const contentRef = ref<HTMLElement | null>(null)
const tabButtons = ref<HTMLButtonElement[]>([])
const isLoggingOut = ref(false)

const activeTabMeta = computed(() => TABS.find((tab) => tab.id === activeTab.value) ?? TABS[0]!)

watch(
  () => accountDialog.isOpen,
  (open) => {
    if (!open) return
    activeTab.value = 'profile'
    visitedTabs.value = new Set(['profile'])
    contentRef.value?.scrollTo({ top: 0 })
  },
)

function selectTab(id: AccountTabId) {
  activeTab.value = id
  if (!visitedTabs.value.has(id)) {
    visitedTabs.value = new Set([...visitedTabs.value, id])
  }
  contentRef.value?.scrollTo({ top: 0 })
}

function handleTabKeydown(event: KeyboardEvent, index: number) {
  let nextIndex: number | null = null
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    nextIndex = (index + 1) % TABS.length
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    nextIndex = (index - 1 + TABS.length) % TABS.length
  } else if (event.key === 'Home') {
    nextIndex = 0
  } else if (event.key === 'End') {
    nextIndex = TABS.length - 1
  }

  if (nextIndex === null) return
  event.preventDefault()
  const nextTab = TABS[nextIndex]
  if (!nextTab) return
  selectTab(nextTab.id)
  tabButtons.value[nextIndex]?.focus()
}

function goToStudio() {
  accountDialog.close()
  void router.push(ROUTER_PATHS.studioRecords)
}

async function logout() {
  if (isLoggingOut.value) return
  isLoggingOut.value = true
  try {
    await userStore.userLogout()
    accountDialog.close()
    await router.push(ROUTER_PATHS.dbSuggestion)
  } catch (error) {
    toast.error(await parseApiError(error, 'Не удалось выйти из аккаунта'))
  } finally {
    isLoggingOut.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="accountDialog.isOpen">
    <DialogContent
      class="bg-background max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=closed]:zoom-out-100 inset-0 flex h-auto max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:h-[35rem] sm:max-h-[85dvh] sm:w-[calc(100vw-2rem)] sm:max-w-[43.75rem] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:flex-row sm:rounded-xl sm:border sm:border-white/[0.1] sm:shadow-2xl"
    >
      <aside
        class="flex shrink-0 flex-col border-b border-white/[0.08] bg-black sm:w-[200px] sm:border-r sm:border-b-0"
      >
        <div class="flex h-12 shrink-0 items-center px-4 pr-12 sm:pr-4">
          <DialogTitle class="text-foreground text-sm font-semibold tracking-tight">
            Аккаунт
          </DialogTitle>
          <DialogDescription class="sr-only">
            Настройки профиля, уведомлений и сервисов входа
          </DialogDescription>
        </div>

        <div
          role="tablist"
          aria-label="Разделы аккаунта"
          class="flex shrink-0 items-center gap-5 border-t border-white/[0.06] px-4 sm:flex-1 sm:flex-col sm:items-stretch sm:gap-0.5 sm:border-t-0 sm:px-2.5 sm:py-2"
        >
          <button
            v-for="(tab, index) in TABS"
            :key="tab.id"
            :id="`account-tab-${tab.id}`"
            ref="tabButtons"
            type="button"
            role="tab"
            :aria-selected="activeTab === tab.id"
            :aria-controls="`account-panel-${tab.id}`"
            :tabindex="activeTab === tab.id ? 0 : -1"
            class="focus-visible:ring-ring relative flex h-11 cursor-pointer items-center gap-1.5 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none sm:h-9 sm:w-full sm:justify-start sm:gap-2.5 sm:rounded-md sm:px-2.5 sm:text-sm"
            :class="
              activeTab === tab.id
                ? 'text-foreground font-semibold sm:bg-white/12 sm:font-medium'
                : 'text-muted-foreground hover:text-foreground/85 sm:hover:text-foreground font-medium sm:font-normal sm:hover:bg-white/[0.06]'
            "
            @click="selectTab(tab.id)"
            @keydown="handleTabKeydown($event, index)"
          >
            <component :is="tab.icon" class="hidden size-4 shrink-0 sm:block" aria-hidden="true" />
            <span>{{ tab.label }}</span>
            <span
              v-if="activeTab === tab.id"
              class="bg-foreground absolute inset-x-0 -bottom-px h-0.5 sm:hidden"
            />
          </button>
        </div>

        <div class="hidden flex-col gap-0.5 border-t border-white/[0.08] p-2.5 sm:flex">
          <button
            v-if="isRealAdmin"
            type="button"
            class="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:outline-none"
            @click="goToStudio"
          >
            <component :is="studioIcon" class="size-4 shrink-0" aria-hidden="true" />
            <span>Студия</span>
          </button>

          <button
            type="button"
            :disabled="isLoggingOut"
            class="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
            @click="logout"
          >
            <LogOutIcon class="size-4 shrink-0" aria-hidden="true" />
            <span>Выйти</span>
          </button>
        </div>
      </aside>

      <div class="bg-background flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          class="hidden h-12 shrink-0 items-center border-b border-white/[0.08] px-6 pr-12 sm:flex"
        >
          <h2 class="text-foreground text-sm font-semibold tracking-tight">
            {{ activeTabMeta.label }}
          </h2>
        </div>

        <div
          ref="contentRef"
          class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-5 pb-6 sm:px-6 sm:py-5"
        >
          <div
            v-if="accountDialog.isOpen"
            v-show="activeTab === 'profile'"
            id="account-panel-profile"
            role="tabpanel"
            aria-labelledby="account-tab-profile"
            class="flex flex-col gap-5"
          >
            <AccountHeader v-if="user" :user="user" />
            <div v-if="user" class="h-px bg-white/[0.08]" />
            <AccountNickname v-if="user" />
            <div v-if="user" class="h-px bg-white/[0.08]" />
            <AccountCustomization v-if="user" :user="user" />
          </div>

          <div
            v-if="accountDialog.isOpen && visitedTabs.has('notifications')"
            v-show="activeTab === 'notifications'"
            id="account-panel-notifications"
            role="tabpanel"
            aria-labelledby="account-tab-notifications"
            class="flex flex-col gap-5"
          >
            <AccountNotifications v-if="user" />
          </div>

          <div
            v-if="accountDialog.isOpen && visitedTabs.has('access')"
            v-show="activeTab === 'access'"
            id="account-panel-access"
            role="tabpanel"
            aria-labelledby="account-tab-access"
            class="flex flex-col gap-5"
          >
            <ConnectedAccounts />
            <div v-if="user" class="h-px bg-white/[0.08]" />
            <AccountDangerZone v-if="user" />
          </div>
        </div>

        <div
          class="flex shrink-0 items-center gap-2 border-t border-white/[0.08] bg-black px-4 py-3 sm:hidden"
        >
          <button
            v-if="isRealAdmin"
            type="button"
            class="text-foreground focus-visible:ring-ring inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-white/[0.1] bg-white/[0.04] px-3 text-sm font-medium transition-colors hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:outline-none"
            @click="goToStudio"
          >
            <component :is="studioIcon" class="size-4 shrink-0" aria-hidden="true" />
            <span>Студия</span>
          </button>

          <button
            type="button"
            :disabled="isLoggingOut"
            class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-white/[0.1] bg-white/[0.04] px-3 text-sm font-medium transition-colors hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
            @click="logout"
          >
            <LogOutIcon class="size-4 shrink-0" aria-hidden="true" />
            <span>Выйти</span>
          </button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
</template>
