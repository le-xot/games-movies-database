<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatFolderOptions } from '@/pages/prints/composables/print-tree'
import type { PrintFolderDto, PrintItemDto } from '@/lib/api'

const ROOT_VALUE = '__root__'

const props = defineProps<{
  open: boolean
  item: PrintItemDto | null
  defaultFolderId: string | null
  folders: PrintFolderDto[]
  isSubmitting: boolean
  errorMessage: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  submit: [
    payload: {
      title: string
      description: string | null
      sourceUrl: string | null
      folderId: string | null
    },
  ]
}>()

const title = ref('')
const description = ref('')
const sourceUrl = ref('')
const folderValue = ref<string>(ROOT_VALUE)

const isEditing = computed(() => props.item !== null)
const folderOptions = computed(() => formatFolderOptions(props.folders))

watch(
  () => [props.open, props.item, props.defaultFolderId] as const,
  ([isOpen]) => {
    if (!isOpen) return
    if (props.item) {
      title.value = props.item.title
      description.value = props.item.description ?? ''
      sourceUrl.value = props.item.sourceUrl ?? ''
      folderValue.value = props.item.folderId ?? ROOT_VALUE
    } else {
      title.value = ''
      description.value = ''
      sourceUrl.value = ''
      folderValue.value = props.defaultFolderId ?? ROOT_VALUE
    }
  },
  { immediate: true },
)

function handleFolderChange(value: unknown) {
  if (typeof value === 'string') folderValue.value = value
}

function onSubmit() {
  const trimmedTitle = title.value.trim()
  if (!trimmedTitle || props.isSubmitting) return

  emit('submit', {
    title: trimmedTitle,
    description: description.value.trim() || null,
    sourceUrl: sourceUrl.value.trim() || null,
    folderId: folderValue.value === ROOT_VALUE ? null : folderValue.value,
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{
          isEditing ? 'Редактировать карточку' : 'Новая карточка принта'
        }}</DialogTitle>
        <DialogDescription>
          {{
            isEditing
              ? 'Обновите название, заметку, ссылку на источник или перенесите карточку в другую папку.'
              : 'Создайте карточку — обложки 4:3 и билд-файлы можно будет загрузить сразу после создания.'
          }}
        </DialogDescription>
      </DialogHeader>

      <form class="flex flex-col gap-4" @submit.prevent="onSubmit">
        <div class="flex flex-col gap-1.5">
          <Label for="print-title">Название</Label>
          <Input
            id="print-title"
            v-model="title"
            placeholder="Например: Держатель наушников под стол"
            maxlength="200"
            required
            autofocus
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <Label for="print-folder">Папка</Label>
          <Select :model-value="folderValue" @update:model-value="handleFolderChange">
            <SelectTrigger id="print-folder">
              <SelectValue placeholder="Выберите папку" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem :value="ROOT_VALUE">Корень</SelectItem>
              <SelectItem v-for="opt in folderOptions" :key="opt.id" :value="opt.id">
                {{ `${'— '.repeat(opt.depth)}${opt.label}` }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="flex flex-col gap-1.5">
          <Label for="print-source">Ссылка на источник (опционально)</Label>
          <Input
            id="print-source"
            v-model="sourceUrl"
            type="url"
            placeholder="https://makerworld.com/en/models/..."
            maxlength="2048"
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <Label for="print-description">Заметка (опционально)</Label>
          <textarea
            id="print-description"
            v-model="description"
            rows="4"
            maxlength="5000"
            placeholder="Филамент, сопло, заполнение, поддержки или особенности сборки..."
            class="border-input bg-background ring-offset-background placeholder:text-muted-foreground focus-visible:ring-ring flex w-full rounded-md border px-3 py-2 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
        </div>

        <p v-if="errorMessage" class="text-sm text-red-400" role="alert">
          {{ errorMessage }}
        </p>

        <DialogFooter class="gap-2">
          <Button
            type="button"
            variant="ghost"
            :disabled="isSubmitting"
            @click="emit('update:open', false)"
          >
            Отмена
          </Button>
          <Button type="submit" :disabled="isSubmitting || !title.trim()">
            <Loader2 v-if="isSubmitting" class="mr-2 size-4 animate-spin" aria-hidden="true" />
            {{ isEditing ? 'Сохранить' : 'Создать' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
