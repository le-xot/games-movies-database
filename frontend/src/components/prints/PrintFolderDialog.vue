<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import { storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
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
import {
  formatFolderOptions,
  getDescendantFolderIds,
  getNextSiblingSortOrder,
} from '@/composables/print-tree'
import { usePrintsFolders, usePrintsMutations } from '@/composables/use-prints-data'
import { usePrintEditor } from '@/stores/use-print-editor'
import { useUser } from '@/stores/use-user'
import { parseApiError } from '@/utils/api-error'

const ROOT_VALUE = '__root__'

const user = useUser()
const printEditor = usePrintEditor()
const { folderDialogOpen, editingFolder, folderDialogParentId } = storeToRefs(printEditor)
const { folders } = usePrintsFolders()
const mutations = usePrintsMutations()

const name = ref('')
const parentValue = ref<string>(ROOT_VALUE)
const errorMessage = ref('')

const isEditing = computed(() => editingFolder.value !== null)
const isSubmitting = computed(
  () => mutations.createFolder.isLoading.value || mutations.updateFolder.isLoading.value,
)

const excludedIds = computed(() =>
  editingFolder.value ? getDescendantFolderIds(folders.value, editingFolder.value.id) : undefined,
)

const parentOptions = computed(() => formatFolderOptions(folders.value, excludedIds.value))

watch(
  [folderDialogOpen, editingFolder, folderDialogParentId],
  ([isOpen, folder, defaultParent]) => {
    if (!isOpen) return
    errorMessage.value = ''
    if (folder) {
      name.value = folder.name
      parentValue.value = folder.parentId ?? ROOT_VALUE
    } else {
      name.value = ''
      parentValue.value = defaultParent ?? ROOT_VALUE
    }
  },
  { immediate: true },
)

function handleOpenChange(open: boolean) {
  if (!open) printEditor.closeFolderDialog()
}

function handleParentChange(value: unknown) {
  if (typeof value === 'string') parentValue.value = value
}

async function onSubmit() {
  const trimmed = name.value.trim()
  if (!trimmed || isSubmitting.value) return

  const targetParentId = parentValue.value === ROOT_VALUE ? null : parentValue.value
  errorMessage.value = ''

  try {
    if (editingFolder.value) {
      const keepSortOrder =
        editingFolder.value.parentId === targetParentId
          ? editingFolder.value.sortOrder
          : getNextSiblingSortOrder(folders.value, targetParentId)
      await mutations.updateFolder.mutateAsync({
        id: editingFolder.value.id,
        name: trimmed,
        parentId: targetParentId,
        sortOrder: keepSortOrder,
      })
      toast.success('Папка обновлена')
    } else {
      await mutations.createFolder.mutateAsync({
        name: trimmed,
        parentId: targetParentId,
        sortOrder: getNextSiblingSortOrder(folders.value, targetParentId),
      })
      toast.success('Папка создана')
    }
    printEditor.closeFolderDialog()
  } catch (error) {
    errorMessage.value = await parseApiError(error, 'Не удалось сохранить папку')
  }
}
</script>

<template>
  <Dialog v-if="user.isRealAdmin" :open="folderDialogOpen" @update:open="handleOpenChange">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{{ isEditing ? 'Переименовать папку' : 'Новая папка' }}</DialogTitle>
        <DialogDescription>
          {{
            isEditing
              ? 'Обнови название или перенеси папку в другое место дерева.'
              : 'Создай папку для группировки моделей — порядок настраивается прямо в меню папок.'
          }}
        </DialogDescription>
      </DialogHeader>

      <form class="flex flex-col gap-4" @submit.prevent="onSubmit">
        <div class="flex flex-col gap-1.5">
          <Label for="print-folder-name">Название</Label>
          <Input
            id="print-folder-name"
            v-model="name"
            placeholder="Например: Инструменты или Вязание"
            maxlength="120"
            required
            autofocus
          />
        </div>

        <div class="flex flex-col gap-1.5">
          <Label for="print-folder-parent">Расположение</Label>
          <Select :model-value="parentValue" @update:model-value="handleParentChange">
            <SelectTrigger id="print-folder-parent">
              <SelectValue placeholder="Выбери папку" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem :value="ROOT_VALUE">Верхний уровень</SelectItem>
              <SelectItem v-for="opt in parentOptions" :key="opt.id" :value="opt.id">
                {{ `${'— '.repeat(opt.depth)}${opt.label}` }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <p
          v-if="errorMessage"
          class="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-400"
          role="alert"
        >
          {{ errorMessage }}
        </p>

        <DialogFooter class="gap-2">
          <Button
            type="button"
            variant="ghost"
            :disabled="isSubmitting"
            @click="printEditor.closeFolderDialog()"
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
