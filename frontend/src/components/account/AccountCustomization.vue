<script setup lang="ts">
import { AVATAR_FRAMES } from '@gmdb/contract'
import { Check, Lock } from '@lucide/vue'
import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Skeleton } from '@/components/ui/skeleton'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { USER_QUERY_KEY } from '@/composables/query-keys'
import { assertOk, unwrap } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import type { UserEntity } from '@/lib/api'

/**
 * Выбор рамки аватара.
 *
 * Рамки — чекпоинты: условие достаточно выполнить один раз, после этого рамка
 * открыта навсегда. Список открытых отдаёт `GET /auth/me/customization` (он же
 * досчитывает только что заработанное), у заблокированных показываем условие.
 */
const props = defineProps<{
  user: UserEntity
}>()

const api = useApi()
const queryCache = useQueryCache()
const userStore = useUser()

const customizationQueryKey = () =>
  [USER_QUERY_KEY, 'customization', userStore.currentUserId ?? 'guest'] as const

const {
  data: customization,
  isLoading,
  error: customizationError,
} = useQuery({
  key: customizationQueryKey,
  query: () => unwrap(api.auth.me.customization.get()),
  enabled: () => userStore.isLoggedIn,
  staleTime: 0,
  placeholderData: (prev) => prev,
})

const isInitialLoading = computed(() => isLoading.value && customization.value === undefined)

const frameId = ref<string | null>(
  customization.value?.avatarFrameId ?? props.user.avatarFrameId ?? null,
)
const unlockedFrames = computed(() => new Set(customization.value?.unlockedAvatarFrameIds ?? []))

const { mutateAsync: updateFrameMutation, isLoading: isSaving } = useMutation({
  key: [USER_QUERY_KEY, 'customization', 'update'],
  mutation: (avatarFrameId: string | null) =>
    assertOk(api.auth.me.customization.patch({ avatarFrameId })),
})

watch(
  () => customization.value?.avatarFrameId,
  (frame) => {
    if (frame !== undefined) {
      frameId.value = frame ?? null
    }
  },
)

// После `refetchUser()` (в том числе из других мест) превью догоняет сервер.
watch(
  () => props.user.avatarFrameId,
  (frame) => {
    frameId.value = frame ?? null
  },
)

watch(customizationError, (err, prev) => {
  if (err && err !== prev) {
    toast.error('Не удалось загрузить рамки профиля')
  }
})

async function selectFrame(next: string | null) {
  if (isSaving.value) return

  const previous = frameId.value
  const previousCache = customization.value
  const cacheKey = customizationQueryKey()
  frameId.value = next

  if (previousCache) {
    queryCache.setQueryData(cacheKey, {
      ...previousCache,
      avatarFrameId: next,
    })
  }

  try {
    await updateFrameMutation(next)
    await userStore.refetchUser()
    toast.success(next ? 'Рамка обновлена' : 'Рамка сброшена')
  } catch (error) {
    frameId.value = previous
    if (previousCache) {
      queryCache.setQueryData(cacheKey, previousCache)
    }
    toast.error(await parseApiError(error, 'Не удалось сохранить рамку'))
  }
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex items-baseline justify-between gap-2">
      <span class="text-foreground text-sm font-medium">Рамка аватара</span>
      <span class="text-muted-foreground text-xs">
        {{ AVATAR_FRAMES.find((frame) => frame.id === frameId)?.title ?? 'Без рамки' }}
      </span>
    </div>

    <div v-if="isInitialLoading" class="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
      <div
        v-for="idx in AVATAR_FRAMES.length + 1"
        :key="idx"
        class="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-2.5"
      >
        <Skeleton class="size-8 shrink-0 rounded-full" />
        <div class="flex flex-1 flex-col gap-1.5">
          <Skeleton class="h-3 w-20" />
          <Skeleton class="h-2.5 w-28" />
        </div>
      </div>
    </div>

    <div v-else class="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
      <button
        type="button"
        data-testid="frame-none"
        :aria-pressed="frameId === null"
        :disabled="isSaving"
        :class="
          cn(
            'focus-visible:ring-ring flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-default disabled:opacity-60',
            frameId === null
              ? 'border-white/30 bg-white/[0.09]'
              : 'border-white/[0.08] bg-white/[0.02] hover:border-white/[0.16] hover:bg-white/[0.05]',
          )
        "
        @click="selectFrame(null)"
      >
        <UserAvatar :profile-image-url="user.profileImageUrl" :login="user.login" size="size-8" />
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="text-foreground text-xs leading-tight font-medium">Без рамки</span>
          <span class="text-muted-foreground text-[0.6875rem] leading-tight">Аватар как есть</span>
        </span>
        <Check
          v-if="frameId === null"
          class="text-foreground size-3.5 shrink-0"
          aria-hidden="true"
        />
      </button>

      <button
        v-for="frame in AVATAR_FRAMES"
        :key="frame.id"
        type="button"
        :data-testid="`frame-${frame.id}`"
        :aria-pressed="frameId === frame.id"
        :aria-disabled="!unlockedFrames.has(frame.id)"
        :disabled="isSaving || !unlockedFrames.has(frame.id)"
        :title="unlockedFrames.has(frame.id) ? frame.description : frame.requirement"
        :class="
          cn(
            'focus-visible:ring-ring flex items-center gap-2 rounded-lg border px-2.5 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none',
            unlockedFrames.has(frame.id)
              ? frameId === frame.id
                ? 'cursor-pointer border-white/30 bg-white/[0.09] disabled:opacity-60'
                : 'cursor-pointer border-white/[0.08] bg-white/[0.02] hover:border-white/[0.16] hover:bg-white/[0.05] disabled:opacity-60'
              : 'cursor-default border-white/[0.05] bg-transparent opacity-45',
          )
        "
        @click="selectFrame(frame.id)"
      >
        <span class="relative shrink-0">
          <UserAvatar
            :profile-image-url="user.profileImageUrl"
            :login="user.login"
            :frame-id="frame.id"
            size="size-8"
          />
          <Lock
            v-if="!unlockedFrames.has(frame.id)"
            class="bg-background text-muted-foreground absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full p-[1px]"
            aria-hidden="true"
          />
        </span>
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="text-foreground text-xs leading-tight font-medium">{{ frame.title }}</span>
          <span class="text-muted-foreground line-clamp-2 text-[0.6875rem] leading-tight">
            {{ unlockedFrames.has(frame.id) ? frame.description : frame.requirement }}
          </span>
        </span>
        <Check
          v-if="frameId === frame.id"
          class="text-foreground size-3.5 shrink-0"
          aria-hidden="true"
        />
      </button>
    </div>
  </div>
</template>
