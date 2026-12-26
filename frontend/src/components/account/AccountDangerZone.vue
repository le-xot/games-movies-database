<script setup lang="ts">
import { Trash2 } from '@lucide/vue'
import { useMutation } from '@pinia/colada'
import { computed, ref } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { USER_QUERY_KEY } from '@/composables/query-keys'
import { assertOk } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'

const DELETE_PHRASE = 'Да, я хочу удалить свой аккаунт'

const api = useApi()
const userStore = useUser()
const isConfirming = ref(false)
const confirmText = ref('')

const { mutateAsync: deleteAccountMutation, isLoading: isDeleting } = useMutation({
  key: [USER_QUERY_KEY, 'delete'],
  mutation: () => assertOk(api.auth.me.delete()),
})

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
  if (!canDelete.value || isDeleting.value) return

  try {
    await deleteAccountMutation()
    await userStore.userLogout()
    window.location.href = '/'
  } catch (error) {
    toast.error(await parseApiError(error, 'Не удалось удалить аккаунт'))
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
        <h3 class="text-foreground text-sm font-medium">Удаление аккаунта</h3>
        <p class="text-muted-foreground text-xs">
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
      <p class="text-muted-foreground text-xs leading-relaxed">
        Напиши
        <span class="text-foreground font-medium">{{ DELETE_PHRASE }}</span>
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
          class="text-muted-foreground hover:text-foreground hover:bg-white/[0.06]"
          :disabled="isDeleting"
          @click="cancelConfirm"
        >
          Отмена
        </Button>
      </div>
    </div>
  </section>
</template>
