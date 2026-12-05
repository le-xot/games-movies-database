<script setup lang="ts">
import { Trash2 } from '@lucide/vue'
import { computed, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { assertOk } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'

const DELETE_PHRASE = 'Да, я хочу удалить свой аккаунт'

const api = useApi()
const userStore = useUser()
const isConfirming = ref(false)
const confirmText = ref('')
const isDeleting = ref(false)

const canDelete = computed(() => confirmText.value.trim() === DELETE_PHRASE)

function startConfirm() {
  isConfirming.value = true
  confirmText.value = ''
}

function cancelConfirm() {
  isConfirming.value = false
  confirmText.value = ''
}

async function deleteAccount() {
  if (!canDelete.value) return

  isDeleting.value = true
  try {
    await assertOk(api.auth.me.delete())
    await userStore.userLogout()
    window.location.href = '/'
  } catch (error) {
    console.error('Failed to delete account:', error)
    toast.error('Не удалось удалить аккаунт')
  } finally {
    isDeleting.value = false
  }
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <div
      v-if="!isConfirming"
      class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="min-w-0">
        <h3 class="text-sm font-medium text-foreground">Удаление аккаунта</h3>
        <p class="text-xs text-muted-foreground">
          Необратимо — удалятся профиль, оценки и настройки.
        </p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        class="h-8 w-fit shrink-0 gap-1.5 border border-red-500/25 bg-red-500/[0.07] px-3 text-xs text-red-400 hover:bg-red-500/15 hover:text-red-300"
        @click="startConfirm"
      >
        <Trash2 class="size-3.5" aria-hidden="true" />
        Удалить аккаунт
      </Button>
    </div>

    <div
      v-else
      class="flex flex-col gap-3 rounded-lg border border-red-500/25 bg-red-500/[0.05] p-3.5"
    >
      <p class="text-xs leading-relaxed text-muted-foreground">
        Напиши
        <span class="font-medium text-foreground">{{ DELETE_PHRASE }}</span>
        , чтобы подтвердить удаление.
      </p>
      <Input
        v-model="confirmText"
        :placeholder="DELETE_PHRASE"
        autocomplete="off"
        class="h-9 border-white/[0.12] bg-black/50 text-sm"
      />
      <div class="flex flex-wrap items-center gap-2">
        <Button
          variant="destructive"
          size="sm"
          :disabled="!canDelete || isDeleting"
          @click="deleteAccount"
        >
          Удалить навсегда
        </Button>
        <Button
          variant="ghost"
          size="sm"
          class="text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          :disabled="isDeleting"
          @click="cancelConfirm"
        >
          Отмена
        </Button>
      </div>
    </div>
  </section>
</template>
