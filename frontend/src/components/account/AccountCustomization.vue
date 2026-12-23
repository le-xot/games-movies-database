<script setup lang="ts">
import { AVATAR_FRAMES } from '@gmdb/contract'
import { Check, Lock } from '@lucide/vue'
import { computed, onMounted, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { assertOk, unwrap } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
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
const userStore = useUser()

const frameId = ref<string | null>(props.user.avatarFrameId ?? null)
const unlockedFrameIds = ref<string[]>([])
const isLoading = ref(true)
const isSaving = ref(false)

const unlockedFrames = computed(() => new Set(unlockedFrameIds.value))

// После `refetchUser()` (в том числе из других мест) превью догоняет сервер.
watch(
  () => props.user.avatarFrameId,
  (frame) => {
    frameId.value = frame ?? null
  },
)

async function loadCustomization() {
  try {
    const state = await unwrap(api.auth.me.customization.get())
    frameId.value = state.avatarFrameId ?? null
    unlockedFrameIds.value = state.unlockedAvatarFrameIds
  } catch {
    toast.error('Не удалось загрузить рамки профиля')
  } finally {
    isLoading.value = false
  }
}

async function selectFrame(next: string | null) {
  if (isSaving.value) return

  const previous = frameId.value
  frameId.value = next
  isSaving.value = true

  try {
    await assertOk(api.auth.me.customization.patch({ avatarFrameId: next }))
    await userStore.refetchUser()
    toast.success(next ? 'Рамка обновлена' : 'Рамка сброшена')
  } catch {
    frameId.value = previous
    toast.error('Не удалось сохранить рамку')
  } finally {
    isSaving.value = false
  }
}

onMounted(loadCustomization)
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex items-baseline justify-between gap-2">
      <span class="text-foreground text-sm font-medium">Рамка аватара</span>
      <span class="text-muted-foreground text-xs">
        {{ AVATAR_FRAMES.find((frame) => frame.id === frameId)?.title ?? 'Без рамки' }}
      </span>
    </div>

    <div class="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
      <button
        type="button"
        data-testid="frame-none"
        :aria-pressed="frameId === null"
        :disabled="isSaving || isLoading"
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
        :disabled="isSaving || isLoading || !unlockedFrames.has(frame.id)"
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
