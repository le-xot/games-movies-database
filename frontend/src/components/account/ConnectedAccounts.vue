<script setup lang="ts">
import { Plus, Unlink } from '@lucide/vue'
import { computed, onMounted, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AccountPlatform, assertOk, unwrap } from '@/lib/api'
import { LOGIN_PLATFORMS, PLATFORM_REGISTRY, type PlatformSlug } from '@/lib/platform-registry'
import { STORAGE_KEYS } from '@/lib/storage-keys'
import { ACCOUNT_DIALOG_ON_LOAD_KEY } from '@/stores/use-account-dialog'
import { useApi } from '@/stores/use-api'
import type { UserAccountEntity } from '@/lib/api'

const api = useApi()
const accounts = ref<UserAccountEntity[]>([])
const isLoading = ref(true)
const confirmingUnlink = ref<AccountPlatform | null>(null)
const isUnlinking = ref(false)

const linkedPlatforms = computed(() => new Set(accounts.value.map((a) => a.platform)))
const unconnectedPlatforms = computed(() =>
  LOGIN_PLATFORMS.filter((item) => !linkedPlatforms.value.has(item.platform)),
)
const canUnlink = computed(() => accounts.value.length > 1)

onMounted(loadAccounts)

async function loadAccounts() {
  try {
    const data = await unwrap(api.auth.accounts.get())
    accounts.value = data
  } catch (error) {
    console.error('Failed to fetch linked accounts:', error)
  } finally {
    isLoading.value = false
  }
}

function connectAccount(platform: PlatformSlug) {
  localStorage.setItem(STORAGE_KEYS.loginReturnUrl, window.location.pathname)
  sessionStorage.setItem(ACCOUNT_DIALOG_ON_LOAD_KEY, '1')
  window.location.href = `${window.location.origin}/api/auth/${platform}/link`
}

async function unlinkAccount(platform: AccountPlatform) {
  isUnlinking.value = true
  try {
    await assertOk(api.auth.accounts({ platform }).delete())
    accounts.value = accounts.value.filter((a) => a.platform !== platform)
    toast.success('Аккаунт отвязан', {
      description: `${PLATFORM_REGISTRY[platform].label} отвязан от профиля`,
    })
  } catch (error) {
    console.error('Failed to unlink account:', error)
    toast.error('Не удалось отвязать аккаунт')
  } finally {
    isUnlinking.value = false
    confirmingUnlink.value = null
  }
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <div>
      <h3 class="text-sm font-medium text-foreground">Сервисы входа</h3>
      <p class="text-xs text-muted-foreground">Привяжи несколько, чтобы заходить с любого</p>
    </div>

    <div v-if="isLoading" class="flex items-center gap-3 py-2">
      <Skeleton class="size-8 shrink-0 rounded-lg" />
      <div class="flex flex-col gap-1.5">
        <Skeleton class="h-3.5 w-32" />
        <Skeleton class="h-3 w-20" />
      </div>
    </div>

    <p v-else-if="!accounts.length" class="py-1 text-sm text-muted-foreground">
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
          <div class="truncate text-sm font-medium text-foreground">
            {{ account.platformLogin }}
          </div>
          <div class="text-xs text-muted-foreground">
            {{ PLATFORM_REGISTRY[account.platform].label }}
          </div>
        </div>

        <div v-if="canUnlink" class="ml-auto flex shrink-0 items-center gap-1.5">
          <template v-if="confirmingUnlink === account.platform">
            <span class="text-xs text-muted-foreground">Отвязать?</span>
            <Button
              variant="destructive"
              size="sm"
              class="h-7 px-2.5 text-xs"
              :disabled="isUnlinking"
              @click="unlinkAccount(account.platform)"
            >
              Да
            </Button>
            <Button
              variant="ghost"
              size="sm"
              class="h-7 px-2 text-xs text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
              :disabled="isUnlinking"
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
            class="size-8 text-muted-foreground hover:bg-red-500/10 hover:text-red-400"
            @click="confirmingUnlink = account.platform"
          >
            <Unlink class="size-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>

    <div v-if="!isLoading && unconnectedPlatforms.length" class="flex flex-wrap gap-2 pt-1">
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
