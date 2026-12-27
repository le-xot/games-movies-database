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
import { formatFolderOptions, getDescendantFolderIds } from '@/pages/prints/composables/print-tree'
import type { PrintFolderDto } from '@/lib/api'

const ROOT_VALUE = '__root__'

const props = defineProps<{
  open: boolean
  folder: PrintFolderDto | null
  defaultParentId: string | null
  folders: PrintFolderDto[]
  isSubmitting: boolean
  errorMessage: string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  submit: [payload: { name: string; parentId: string | null; sortOrder: number }]
}>()

const name = ref('')
const parentValue = ref<string>(ROOT_VALUE)
const sortOrder = ref('0')

const isEditing = computed(() => props.folder !== null)

const excludedIds = computed(() =>
  props.folder ? getDescendantFolderIds(props.folders, props.folder.id) : undefined,
)

const parentOptions = computed(() => formatFolderOptions(props.folders, excludedIds.value))

watch(
  () => [props.open, props.folder, props.defaultParentId] as const,
  ([isOpen]) => {
    if (!isOpen) return
    if (props.folder) {
      name.value = props.folder.name
      parentValue.value = props.folder.parentId ?? ROOT_VALUE
      sortOrder.value = String(props.folder.sortOrder)
    } else {
      name.value = ''
      parentValue.value = props.defaultParentId ?? ROOT_VALUE
      sortOrder.value = '0'
    }
  },
  { immediate: true },
)

function handleParentChange(value: unknown) {
  if (typeof value === 'string') parentValue.value = value
}

function onSubmit() {
  const trimmed = name.value.trim()
  if (!trimmed || props.isSubmitting) return
  const parsedOrder = Number.parseInt(sortOrder.value, 10)
  emit('submit', {
    name: trimmed,
    parentId: parentValue.value === ROOT_VALUE ? null : parentValue.value,
    sortOrder: Number.isFinite(parsedOrder) ? parsedOrder : 0,
  })
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{{ isEditing ? 'Редактировать папку' : 'Новая папка' }}</DialogTitle>
        <DialogDescription>
          {{
            isEditing
              ? 'Измените название, расположение или порядок сортировки папки.'
              : 'Создайте папку для группировки 3D-принтов.'
          }}
        </DialogDescription>
      </DialogHeader>

      <form class="flex flex-col gap-4" @submit.prevent="onSubmit">
        <div class="flex flex-col gap-1.5">
          <Label for="print-folder-name">Название</Label>
          <Input
            id="print-folder-name"
            v-model="name"
            placeholder="Например: Органайзеры или Декор"
            maxlength="120"
            required
            autofocus
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <Label for="print-folder-parent">Родительская папка</Label>
          <Select :model-value="parentValue" @update:model-value="handleParentChange">
            <SelectTrigger id="print-folder-parent">
              <SelectValue placeholder="Выберите папку" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem :value="ROOT_VALUE">Корень</SelectItem>
              <SelectItem v-for="opt in parentOptions" :key="opt.id" :value="opt.id">
                {{ `${'— '.repeat(opt.depth)}${opt.label}` }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="flex flex-col gap-1.5">
          <Label for="print-folder-order">Порядок сортировки</Label>
          <Input
            id="print-folder-order"
            v-model="sortOrder"
            type="number"
            min="-100000"
            max="100000"
          />
          <p class="text-muted-foreground text-xs">Меньшее число отображается выше в списке.</p>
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
          <Button type="submit" :disabled="isSubmitting || !name.trim()">
            <Loader2 v-if="isSubmitting" class="mr-2 size-4 animate-spin" aria-hidden="true" />
            {{ isEditing ? 'Сохранить' : 'Создать' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
