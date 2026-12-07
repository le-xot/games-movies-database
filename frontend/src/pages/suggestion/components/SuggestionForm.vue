<script setup lang="ts">
import { AlertCircle } from '@lucide/vue'
import { onMounted, ref, watch } from 'vue'
import { useDialog } from '@/components/dialog/composables/use-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useSuggestion } from '@/pages/suggestion/composables/use-suggestion'
import { parseApiError } from '@/utils/api-error'

const dialog = useDialog()
const suggestion = useSuggestion()
const link = ref('')
const isSubmitting = ref(false)
const errorMessage = ref('')

onMounted(() => {
  resetFormData()
})

function resetFormData() {
  link.value = ''
  errorMessage.value = ''
}

watch(
  () => dialog.isOpen,
  (isOpen) => {
    if (!isOpen) {
      setTimeout(resetFormData, 300)
    }
  },
)

function handleCancel() {
  resetFormData()
  dialog.closeDialog()
}

async function submitSuggestion() {
  const value = link.value.trim()
  if (!value) return

  isSubmitting.value = true
  errorMessage.value = ''

  try {
    await suggestion.submitSuggestion(value)
    link.value = ''
    dialog.closeDialog()
  } catch (err) {
    errorMessage.value = await parseApiError(err, 'Ошибка при отправке совета')
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <form @submit.prevent="submitSuggestion">
    <div class="space-y-4">
      <div class="grid gap-2">
        <Label for="suggestion-link">Ссылка</Label>
        <Input
          id="suggestion-link"
          v-model="link"
          name="link"
          placeholder="https://www.imdb.com/title/tt0111161"
        />
      </div>

      <div
        v-if="errorMessage"
        class="flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-2 text-sm text-red-400"
      >
        <AlertCircle class="h-4 w-4" />
        <span>{{ errorMessage }}</span>
      </div>

      <div class="flex justify-end space-x-3">
        <Button type="button" variant="secondary" @click="handleCancel"> Отмена </Button>
        <Button type="submit" :disabled="isSubmitting">
          {{ isSubmitting ? 'Отправка...' : 'Отправить' }}
        </Button>
      </div>
    </div>
  </form>
</template>
