<script setup lang="ts">
import { MergeIcon, Plus, Unlink } from '@lucide/vue'
import { computed, ref } from 'vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccountMerge } from '@/composables/use-account-merge'
import { useTelegramLink } from '@/composables/use-telegram-link'
import { LOGIN_PLATFORMS, PLATFORM_REGISTRY, type PlatformSlug } from '@/lib/platform-registry'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { ACCOUNT_DIALOG_ON_LOAD_KEY, useAccountDialog } from '@/stores/use-account-dialog'
import { useAccountMergeDialog } from '@/stores/use-account-merge-dialog'
import type { AccountPlatform } from '@/lib/api'

const accountDialog = useAccountDialog()
const accountMergeDialog = useAccountMergeDialog()

const { pending: pendingMerge, isCancelling: isCancellingMerge, cancelMerge } = useAccountMerge()

const {
  accounts,
  isAccountsInitialLoading,
  accountsError,
  refetchAccounts,
  isUnlinkingAccount,
  unlinkAccount: unlinkAccountMutation,
} = useTelegramLink()

const confirmingUnlink = ref<AccountPlatform | null>(null)

const linkedPlatforms = computed(() => new Set(accounts.value.map((a) => a.platform)))
const unconnectedPlatforms = computed(() =>
  LOGIN_PLATFORMS.filter((item) => !linkedPlatforms.value.has(item.platform)),
)
const canUnlink = computed(() => accounts.value.length > 1)

function connectAccount(platform: PlatformSlug) {
  localStorage.setItem(STORAGE_KEYS.loginReturnUrl, window.location.pathname)
  sessionStorage.setItem(ACCOUNT_DIALOG_ON_LOAD_KEY, '1')
  window.location.href = `${window.location.origin}/api/auth/${platform}/link`
}

async function unlinkAccount(platform: AccountPlatform) {
  await unlinkAccountMutation(platform)
  confirmingUnlink.value = null
}

function resumePendingMerge() {
  accountDialog.close()
  accountMergeDialog.open()
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <div>
      <h3 class="text-foreground text-sm font-medium">Сервисы входа</h3>
      <p class="text-muted-foreground text-xs">
        Привяжи несколько, чтобы заходить с любого. Если сервис уже используется в другом вашем
        аккаунте — их можно объединить.
      </p>
    </div>

    <div
      v-if="pendingMerge"
      class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/[0.08] p-3 text-xs"
    >
      <div class="flex min-w-0 items-center gap-2">
        <MergeIcon class="size-4 shrink-0 text-amber-400" aria-hidden="true" />
        <span class="text-foreground">
          Незавершённое объединение с «{{ pendingMerge.other.login }}»
        </span>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <Button size="sm" class="h-7 px-2.5 text-xs" @click="resumePendingMerge">
          Продолжить
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="text-muted-foreground hover:text-foreground h-7 px-2 text-xs hover:bg-white/[0.06]"
          :disabled="isCancellingMerge"
          @click="cancelMerge()"
        >
          Отменить
        </Button>
      </div>
    </div>

    <div v-if="isAccountsInitialLoading" class="flex items-center gap-3 py-2">
      <Skeleton class="size-8 shrink-0 rounded-lg" />
      <div class="flex flex-col gap-1.5">
        <Skeleton class="h-3.5 w-32" />
        <Skeleton class="h-3 w-20" />
      </div>
    </div>

    <ErrorRetry
      v-else-if="accountsError && accounts.length === 0"
      variant="bar"
      message="Не удалось загрузить привязанные аккаунты"
      @retry="refetchAccounts()"
    />

    <p v-else-if="!accounts.length" class="text-muted-foreground py-1 text-sm">
      Нет привязанных аккаунтов
    </p>

    <div v-else class="divide-y divide-white/[0.06]">
      <div
        v-for="account in accounts"
        :key="account.platform"
        class="flex flex-wrap items-center gap-3 py-2.5 first:pt-1"
      >
        <div
          class="flex size-8 shrink-0 items-center justify-center rounded-lg"
          :class="PLATFORM_REGISTRY[account.platform].badgeClass"
          aria-hidden="true"
        >
          <component
            :is="PLATFORM_REGISTRY[account.platform].icon"
            :class="PLATFORM_REGISTRY[account.platform].iconClass"
          />
        </div>

        <div class="min-w-0 flex-1">
          <div class="text-foreground truncate text-sm font-medium">
            {{ account.platformLogin }}
          </div>
          <div class="text-muted-foreground text-xs">
            {{ PLATFORM_REGISTRY[account.platform].label }}
          </div>
        </div>

        <div v-if="canUnlink" class="ml-auto flex shrink-0 items-center gap-1.5">
          <template v-if="confirmingUnlink === account.platform">
            <span class="text-muted-foreground text-xs">Отвязать?</span>
            <Button
              variant="destructive"
              size="sm"
              class="h-7 px-2.5 text-xs"
              :disabled="isUnlinkingAccount"
              @click="unlinkAccount(account.platform)"
            >
              Да
            </Button>
            <Button
              variant="ghost"
              size="sm"
              class="text-muted-foreground hover:text-foreground h-7 px-2 text-xs hover:bg-white/[0.06]"
              :disabled="isUnlinkingAccount"
              @click="confirmingUnlink = null"
            >
              Отмена
            </Button>
          </template>
          <Button
            v-else
            variant="ghost"
            size="icon"
            :aria-label="`Отвязать ${PLATFORM_REGISTRY[account.platform].label}`"
            class="text-muted-foreground size-8 hover:bg-red-500/10 hover:text-red-400"
            @click="confirmingUnlink = account.platform"
          >
            <Unlink class="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>

    <div
      v-if="
        !isAccountsInitialLoading &&
        !(accountsError && accounts.length === 0) &&
        unconnectedPlatforms.length
      "
      class="flex flex-wrap gap-2 pt-1"
    >
      <Button
        v-for="item in unconnectedPlatforms"
        :key="item.slug"
        variant="outline"
        size="sm"
        class="h-8 gap-1.5 border-white/[0.12] bg-white/[0.03] text-xs hover:bg-white/[0.08]"
        @click="connectAccount(item.slug)"
      >
        <Plus class="size-3.5" aria-hidden="true" />
        {{ item.label }}
      </Button>
    </div>
  </section>
</template>
