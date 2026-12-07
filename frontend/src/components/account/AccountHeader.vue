<script setup lang="ts">
import { Camera, Loader2, Trash2 } from '@lucide/vue'
import { computed, ref } from 'vue'
import { toast } from 'vue-sonner'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { UserRole, assertOk, unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
import { cropAvatarToSquare } from '@/utils/crop-avatar'
import type { UserEntity } from '@/lib/api'

const props = defineProps<{
  user: UserEntity
}>()

const api = useApi()
const userStore = useUser()
const fileInput = ref<HTMLInputElement>()
const isUploading = ref(false)
const isConfirmingReset = ref(false)
const isResetting = ref(false)
const avatarError = ref('')

const isAdmin = computed(() => props.user.role === UserRole.ADMIN)
const roleLabel = computed(() => (isAdmin.value ? 'Админ' : 'Пользователь'))

function triggerFileInput() {
  if (isUploading.value || isResetting.value) return
  fileInput.value?.click()
}

async function onFileChange(event: Event) {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return

  isUploading.value = true
  avatarError.value = ''

  try {
    const prepared = await cropAvatarToSquare(file)
    await unwrap(api.auth.me.avatar.post({ file: prepared }))
    await userStore.refetchUser()
  } catch (error) {
    avatarError.value = await parseApiError(error, 'Ошибка при загрузке аватарки')
  } finally {
    isUploading.value = false
    if (fileInput.value) fileInput.value.value = ''
  }
}

async function resetAvatar() {
  isResetting.value = true
  avatarError.value = ''

  try {
    await assertOk(api.auth.me.avatar.delete())
    await userStore.refetchUser()
    toast.success('Аватар удалён')
  } catch {
    toast.error('Не удалось удалить аватар')
  } finally {
    isResetting.value = false
    isConfirmingReset.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div
      class="flex flex-col gap-3 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between"
    >
      <div class="flex min-w-0 items-center gap-3.5">
        <div class="shrink-0">
          <UserAvatar
            data-testid="account-avatar"
            :profile-image-url="user.profileImageUrl"
            :login="user.login"
            :frame-id="user.avatarFrameId"
            size="size-14"
          />
          <input
            ref="fileInput"
            type="file"
            accept="image/*"
            class="hidden"
            @change="onFileChange"
          />
        </div>

        <div class="flex min-w-0 flex-col items-start gap-1">
          <div class="max-w-full truncate text-base font-semibold tracking-tight text-foreground">
            {{ user.login }}
          </div>
          <span
            class="inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[0.6875rem] font-medium"
            :class="
              isAdmin ? 'bg-red-500/15 text-red-300' : 'bg-white/[0.07] text-muted-foreground'
            "
          >
            {{ roleLabel }}
          </span>
        </div>
      </div>

      <div class="flex min-h-8 shrink-0 items-center gap-1.5 text-xs">
        <template v-if="!isConfirmingReset">
          <button
            type="button"
            :disabled="isUploading || isResetting"
            class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5 font-medium text-foreground/85 transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50"
            @click="triggerFileInput"
          >
            <Loader2 v-if="isUploading" class="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
            <Camera v-else class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>
              {{
                isUploading ? 'Загружаем…' : user.hasCustomAvatar ? 'Заменить' : 'Загрузить фото'
              }}
            </span>
          </button>

          <button
            v-if="user.hasCustomAvatar"
            type="button"
            title="Удалить аватар"
            aria-label="Удалить аватар"
            :disabled="isUploading || isResetting"
            class="inline-flex size-8 cursor-pointer items-center justify-center rounded-md border border-white/[0.08] bg-white/[0.03] text-muted-foreground transition-colors hover:border-red-500/25 hover:bg-red-500/[0.08] hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50"
            @click="isConfirmingReset = true"
          >
            <Trash2 class="size-3.5" aria-hidden="true" />
          </button>
        </template>

        <div
          v-else
          class="inline-flex h-8 items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] px-2.5"
        >
          <span class="text-muted-foreground">Удалить аватар?</span>
          <button
            type="button"
            :disabled="isResetting"
            class="cursor-pointer font-medium text-red-400 transition-colors hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            @click="resetAvatar"
          >
            Да
          </button>
          <button
            type="button"
            :disabled="isResetting"
            class="cursor-pointer text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            @click="isConfirmingReset = false"
          >
            Нет
          </button>
        </div>
      </div>
    </div>

    <p v-if="avatarError" class="text-xs text-red-400" role="alert">{{ avatarError }}</p>
  </div>
</template>
