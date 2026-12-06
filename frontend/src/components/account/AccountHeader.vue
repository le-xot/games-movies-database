<script setup lang="ts">
import { Camera } from '@lucide/vue'
import { computed, ref } from 'vue'
import { toast } from 'vue-sonner'
import UserAvatar from '@/components/user/UserAvatar.vue'
import { UserRole, assertOk, unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'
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
    await unwrap(api.auth.me.avatar.post({ file }))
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
    toast.success('Аватар сброшен')
  } catch {
    toast.error('Не удалось сбросить аватар')
  } finally {
    isResetting.value = false
    isConfirmingReset.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex items-center gap-4 min-w-0">
      <div class="relative shrink-0">
        <UserAvatar
          data-testid="account-avatar"
          :profile-image-url="user.profileImageUrl"
          :login="user.login"
          :frame-id="user.avatarFrameId"
          size="size-16"
        />
        <input ref="fileInput" type="file" accept="image/*" class="hidden" @change="onFileChange" />
        <button
          type="button"
          :disabled="isUploading || isResetting"
          :aria-label="user.hasCustomAvatar ? 'Заменить аватар' : 'Загрузить аватар'"
          class="absolute -right-1 -bottom-1 flex size-7 cursor-pointer items-center justify-center rounded-full border border-background bg-black text-foreground ring-1 ring-white/15 transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50"
          @click="triggerFileInput"
        >
          <Camera class="size-3.5" aria-hidden="true" />
        </button>
      </div>

      <div class="flex min-w-0 flex-1 flex-col gap-1.5">
        <div class="flex flex-wrap items-center gap-2 min-w-0">
          <div class="truncate text-base font-semibold tracking-tight text-foreground">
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

        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <button
            type="button"
            :disabled="isUploading || isResetting"
            class="cursor-pointer text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50"
            @click="triggerFileInput"
          >
            {{
              isUploading ? 'Загружаем…' : user.hasCustomAvatar ? 'Заменить фото' : 'Загрузить фото'
            }}
          </button>

          <template v-if="user.hasCustomAvatar">
            <span class="select-none text-white/20" aria-hidden="true">·</span>

            <button
              v-if="!isConfirmingReset"
              type="button"
              :disabled="isUploading || isResetting"
              class="cursor-pointer text-muted-foreground transition-colors hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50"
              @click="isConfirmingReset = true"
            >
              Сбросить аватар
            </button>

            <span v-else class="inline-flex items-center gap-2">
              <span class="text-muted-foreground">Сбросить?</span>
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
                Отмена
              </button>
            </span>
          </template>
        </div>
      </div>
    </div>

    <p v-if="avatarError" class="text-xs text-red-400" role="alert">{{ avatarError }}</p>
  </div>
</template>
