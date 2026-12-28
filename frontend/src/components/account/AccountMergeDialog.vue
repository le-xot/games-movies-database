<script setup lang="ts">
import { CheckIcon, Loader2Icon, MergeIcon, TriangleAlertIcon } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import ErrorRetry from '@/components/feedback/ErrorRetry.vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { useAccountMerge } from '@/composables/use-account-merge'
import { PLATFORM_REGISTRY } from '@/lib/platform-registry'
import { useAccountMergeDialog } from '@/stores/use-account-merge-dialog'
import { pluralRu } from '@/utils/plural-ru'
import type { MergeAccountSummary } from '@/lib/api'

const mergeDialog = useAccountMergeDialog()

const {
  pending,
  isInitialLoading,
  pendingError,
  isConfirming,
  isCancelling,
  refetchPending,
  confirmMerge,
  cancelMerge,
} = useAccountMerge({
  enabled: () => mergeDialog.isOpen,
})

const selectedTargetId = ref<string | null>(null)

watch(
  pending,
  (value) => {
    if (!value) {
      selectedTargetId.value = null
      return
    }
    if (selectedTargetId.value !== value.current.id && selectedTargetId.value !== value.other.id) {
      selectedTargetId.value = value.current.id
    }
  },
  { immediate: true },
)

const accountOptions = computed(() => {
  if (!pending.value) return []
  return [
    { roleLabel: 'Текущий аккаунт', account: pending.value.current },
    {
      roleLabel: `Найден через ${PLATFORM_REGISTRY[pending.value.triggerPlatform].label}`,
      account: pending.value.other,
    },
  ]
})

const targetAccount = computed<MergeAccountSummary | null>(() => {
  if (!pending.value) return null
  return selectedTargetId.value === pending.value.other.id
    ? pending.value.other
    : pending.value.current
})

const sourceAccount = computed<MergeAccountSummary | null>(() => {
  if (!pending.value) return null
  return selectedTargetId.value === pending.value.other.id
    ? pending.value.current
    : pending.value.other
})

const droppedPlatformLabels = computed(() => {
  if (!pending.value || !sourceAccount.value) return []
  const conflicting = new Set(pending.value.conflicts.platforms)
  return sourceAccount.value.accounts
    .filter((account) => conflicting.has(account.platform))
    .map((account) => `${PLATFORM_REGISTRY[account.platform].label} (${account.platformLogin})`)
})

const overlapSummary = computed(() => {
  if (!pending.value) return []
  const { overlappingRatings, overlappingLikes, overlappingWordleGames } = pending.value.conflicts
  const items: string[] = []
  if (overlappingRatings > 0) {
    items.push(
      `${overlappingRatings} ${pluralRu(overlappingRatings, ['оценка', 'оценки', 'оценок'])}`,
    )
  }
  if (overlappingLikes > 0) {
    items.push(`${overlappingLikes} ${pluralRu(overlappingLikes, ['лайк', 'лайка', 'лайков'])}`)
  }
  if (overlappingWordleGames > 0) {
    items.push(
      `${overlappingWordleGames} ${pluralRu(overlappingWordleGames, ['игра Вордли', 'игры Вордли', 'игр Вордли'])}`,
    )
  }
  return items
})

const isBusy = computed(() => isConfirming.value || isCancelling.value)

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

function summarizeStats(account: MergeAccountSummary): string[] {
  const { stats } = account
  const items: string[] = []
  if (stats.ratingsCount > 0) {
    items.push(
      `${stats.ratingsCount} ${pluralRu(stats.ratingsCount, ['оценка', 'оценки', 'оценок'])}`,
    )
  }
  if (stats.wordleGamesCount > 0) {
    items.push(
      `${stats.wordleGamesCount} ${pluralRu(stats.wordleGamesCount, ['игра Вордли', 'игры Вордли', 'игр Вордли'])}`,
    )
  }
  if (stats.likesCount > 0) {
    items.push(`${stats.likesCount} ${pluralRu(stats.likesCount, ['лайк', 'лайка', 'лайков'])}`)
  }
  if (stats.suggestionsCount > 0) {
    items.push(
      `${stats.suggestionsCount} ${pluralRu(stats.suggestionsCount, ['совет', 'совета', 'советов'])}`,
    )
  }
  if (stats.cocktailBarCount > 0) {
    items.push(
      `${stats.cocktailBarCount} ${pluralRu(stats.cocktailBarCount, ['ингредиент в баре', 'ингредиента в баре', 'ингредиентов в баре'])}`,
    )
  }
  if (stats.unlockedFramesCount > 0) {
    items.push(
      `${stats.unlockedFramesCount} ${pluralRu(stats.unlockedFramesCount, ['рамка аватара', 'рамки аватара', 'рамок аватара'])}`,
    )
  }
  if (stats.hasTelegramNotifications) {
    items.push('уведомления в Telegram')
  }
  return items
}

async function handleConfirm() {
  if (!targetAccount.value) return
  const result = await confirmMerge(targetAccount.value.id)
  if (result) {
    mergeDialog.close()
  }
}

async function handleCancel() {
  const cancelled = await cancelMerge()
  if (cancelled) {
    mergeDialog.close()
  }
}
</script>

<template>
  <Dialog v-model:open="mergeDialog.isOpen">
    <DialogContent
      class="bg-background max-h-[90dvh] overflow-y-auto border-white/[0.1] sm:max-w-[40rem]"
    >
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2 text-base">
          <MergeIcon class="size-4 shrink-0" aria-hidden="true" />
          Объединение аккаунтов
        </DialogTitle>
        <DialogDescription>
          <template v-if="pending">
            Сервис {{ PLATFORM_REGISTRY[pending.triggerPlatform].label }} уже привязан к другому
            вашему аккаунту. Выберите, какой аккаунт оставить основным.
          </template>
          <template v-else>
            Выберите основной аккаунт для объединения данных и сервисов входа.
          </template>
        </DialogDescription>
      </DialogHeader>

      <div v-if="isInitialLoading" class="grid gap-3 py-2 sm:grid-cols-2">
        <Skeleton class="h-44 rounded-lg" />
        <Skeleton class="h-44 rounded-lg" />
      </div>

      <ErrorRetry
        v-else-if="pendingError"
        variant="bar"
        message="Не удалось загрузить данные для объединения аккаунтов"
        @retry="refetchPending()"
      />

      <div v-else-if="!pending" class="flex flex-col gap-3 py-2">
        <p class="text-muted-foreground text-sm">
          Сессия объединения истекла или уже была завершена. Чтобы объединить аккаунты, привяжите
          второй сервис в настройках профиля заново.
        </p>
        <DialogFooter>
          <Button variant="secondary" @click="mergeDialog.close()">Закрыть</Button>
        </DialogFooter>
      </div>

      <div v-else class="flex flex-col gap-4">
        <div
          role="radiogroup"
          aria-label="Выбор основного аккаунта"
          class="grid gap-3 sm:grid-cols-2"
        >
          <button
            v-for="option in accountOptions"
            :key="option.account.id"
            type="button"
            role="radio"
            :aria-checked="selectedTargetId === option.account.id"
            class="focus-visible:ring-ring flex cursor-pointer flex-col gap-3 rounded-lg border p-3.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none"
            :class="
              selectedTargetId === option.account.id
                ? 'border-primary bg-primary/[0.08]'
                : 'border-white/[0.08] bg-white/[0.02] hover:border-white/[0.16] hover:bg-white/[0.04]'
            "
            @click="selectedTargetId = option.account.id"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-muted-foreground text-[11px] font-medium">
                {{ option.roleLabel }}
              </span>
              <span
                class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                :class="
                  selectedTargetId === option.account.id
                    ? 'bg-primary/20 text-primary'
                    : 'bg-destructive/15 text-destructive'
                "
              >
                <CheckIcon
                  v-if="selectedTargetId === option.account.id"
                  class="size-3"
                  aria-hidden="true"
                />
                {{ selectedTargetId === option.account.id ? 'Основной' : 'Будет удалён' }}
              </span>
            </div>

            <div class="flex items-center gap-2.5">
              <UserAvatar
                :profile-image-url="option.account.profileImageUrl"
                :login="option.account.login"
                :frame-id="option.account.avatarFrameId"
                size="size-10"
              />
              <div class="min-w-0 flex-1">
                <div class="text-foreground truncate text-sm font-semibold">
                  {{ option.account.login }}
                </div>
                <div
                  v-if="formatDate(option.account.createdAt)"
                  class="text-muted-foreground text-xs"
                >
                  с {{ formatDate(option.account.createdAt) }}
                </div>
              </div>
            </div>

            <div class="flex flex-wrap gap-1.5">
              <span
                v-for="linked in option.account.accounts"
                :key="`${option.account.id}-${linked.platform}`"
                class="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs"
                :class="PLATFORM_REGISTRY[linked.platform].badgeClass"
              >
                <component
                  :is="PLATFORM_REGISTRY[linked.platform].icon"
                  class="size-3 shrink-0"
                  aria-hidden="true"
                />
                <span class="max-w-28 truncate">{{ linked.platformLogin }}</span>
              </span>
            </div>

            <div class="text-muted-foreground text-xs leading-relaxed">
              <template v-if="summarizeStats(option.account).length">
                {{ summarizeStats(option.account).join(' · ') }}
              </template>
              <template v-else>Пока без сохранённой активности</template>
            </div>
          </button>
        </div>

        <div
          v-if="targetAccount && sourceAccount"
          class="flex flex-col gap-2.5 rounded-lg border border-white/[0.08] bg-white/[0.02] p-3.5 text-xs leading-relaxed"
        >
          <p class="text-foreground font-medium">Что произойдёт после объединения:</p>
          <ul class="text-muted-foreground list-disc space-y-1 pl-4">
            <li>
              <strong class="text-foreground">Сохранится от «{{ targetAccount.login }}»:</strong>
              ник, аватар, выбранная рамка и приоритет при совпадении оценок, лайков и партий
              Вордли.
            </li>
            <li>
              <strong class="text-foreground">Перенесётся из «{{ sourceAccount.login }}»:</strong>
              уникальные сервисы входа, оценки, лайки, советы, партии Вордли, ингредиенты бара,
              открытые рамки аватара{{
                !targetAccount.stats.hasTelegramNotifications &&
                sourceAccount.stats.hasTelegramNotifications
                  ? ' и привязка Telegram-бота уведомлений'
                  : ''
              }}.
            </li>
            <li>
              <strong class="text-destructive">Удалится безвозвратно:</strong>
              аккаунт «{{ sourceAccount.login }}». Все старые сессии на других устройствах будут
              завершены.
            </li>
          </ul>
        </div>

        <div
          v-if="
            droppedPlatformLabels.length ||
            overlapSummary.length ||
            pending.conflicts.bothHaveTelegramNotifications
          "
          class="border-destructive/40 bg-destructive/5 flex gap-2.5 rounded-lg border p-3 text-xs leading-relaxed"
        >
          <TriangleAlertIcon class="text-destructive mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div class="flex flex-col gap-1">
            <div class="text-foreground font-medium">Обратите внимание на совпадения</div>
            <p v-if="droppedPlatformLabels.length" class="text-muted-foreground">
              Привязки {{ droppedPlatformLabels.join(', ') }} у удаляемого аккаунта будут отброшены,
              так как эти сервисы уже подключены к основному.
            </p>
            <p v-if="overlapSummary.length" class="text-muted-foreground">
              Есть совпадающие записи ({{ overlapSummary.join(', ') }}) — останется версия аккаунта
              «{{ targetAccount?.login }}».
            </p>
            <p v-if="pending.conflicts.bothHaveTelegramNotifications" class="text-muted-foreground">
              У обоих аккаунтов подключён бот уведомлений — сохранятся настройки аккаунта «{{
                targetAccount?.login
              }}».
            </p>
          </div>
        </div>

        <DialogFooter class="gap-2">
          <Button variant="ghost" :disabled="isBusy" @click="handleCancel">
            <Loader2Icon v-if="isCancelling" class="mr-2 size-4 animate-spin" aria-hidden="true" />
            Отмена
          </Button>
          <Button variant="destructive" :disabled="isBusy || !targetAccount" @click="handleConfirm">
            <Loader2Icon v-if="isConfirming" class="mr-2 size-4 animate-spin" aria-hidden="true" />
            <MergeIcon v-else class="mr-2 size-4" aria-hidden="true" />
            Объединить и удалить «{{ sourceAccount?.login }}»
          </Button>
        </DialogFooter>
      </div>
    </DialogContent>
  </Dialog>
</template>
