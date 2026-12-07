<script setup lang="ts">
import { Check, Pencil, X } from '@lucide/vue'
import { ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { assertOk } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'

const api = useApi()
const userStore = useUser()
const isEditing = ref(false)
const nicknameInput = ref('')
const nicknameError = ref('')
const isSaving = ref(false)

function startEdit() {
  nicknameInput.value = userStore.user?.login ?? ''
  nicknameError.value = ''
  isEditing.value = true
}

function cancelEdit() {
  isEditing.value = false
  nicknameError.value = ''
}

async function saveNickname() {
  const login = nicknameInput.value.trim()
  if (!login || login.length < 2 || login.length > 32) {
    nicknameError.value = 'Ник должен быть от 2 до 32 символов'
    return
  }

  isSaving.value = true
  nicknameError.value = ''

  try {
    await assertOk(api.auth.me.patch({ login }))
    await userStore.refetchUser()
    isEditing.value = false
    toast.success('Ник сохранён')
  } catch {
    nicknameError.value = 'Ошибка при сохранении'
  } finally {
    isSaving.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-1.5">
    <div
      :class="
        isEditing
          ? 'flex flex-col gap-2 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between'
          : 'flex items-center justify-between gap-3'
      "
    >
      <div class="min-w-0">
        <div class="text-sm font-medium text-foreground">Никнейм</div>
        <div class="text-xs text-muted-foreground">В советах, оценках и Вордли</div>
      </div>

      <div v-if="!isEditing" class="flex min-w-0 shrink-0 items-center gap-1">
        <span class="max-w-36 truncate text-sm text-muted-foreground sm:max-w-44">
          {{ userStore.user?.login }}
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Изменить никнейм"
          class="size-8 shrink-0 text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          @click="startEdit"
        >
          <Pencil class="size-3.5" aria-hidden="true" />
        </Button>
      </div>

      <div v-else class="flex items-center gap-1.5">
        <Input
          v-model="nicknameInput"
          aria-label="Новый никнейм"
          class="h-8 flex-1 border-white/[0.12] bg-white/[0.03] text-sm min-[420px]:w-44"
          maxlength="32"
          @keydown.enter="saveNickname"
          @keydown.escape.stop="cancelEdit"
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label="Сохранить никнейм"
          class="size-8 shrink-0 hover:bg-white/[0.08]"
          :disabled="isSaving"
          @click="saveNickname"
        >
          <Check class="size-3.5" aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Отменить"
          class="size-8 shrink-0 text-muted-foreground hover:bg-white/[0.08] hover:text-foreground"
          :disabled="isSaving"
          @click="cancelEdit"
        >
          <X class="size-3.5" aria-hidden="true" />
        </Button>
      </div>
    </div>

    <p v-if="nicknameError" class="text-xs text-red-400" role="alert">{{ nicknameError }}</p>
  </div>
</template>
