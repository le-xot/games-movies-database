<script setup lang="ts">
import { Loader2 } from '@lucide/vue'
import { ref, watch } from 'vue'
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
import { RecordStatus } from '@/lib/api'
import { STATUS_VOCABULARY } from '@/lib/record-vocabulary'

const CREATE_STATUS_OPTIONS = [
  RecordStatus.QUEUE,
  RecordStatus.PROGRESS,
  RecordStatus.DONE,
  RecordStatus.DROP,
] as const

const props = defineProps<{
  open: boolean
  isCreating: boolean
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  submit: [payload: { link: string; status: RecordStatus }]
}>()

const link = ref('')
const status = ref<RecordStatus>(RecordStatus.QUEUE)

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      link.value = ''
      status.value = RecordStatus.QUEUE
    }
  },
)

function handleStatusChange(value: unknown) {
  if (typeof value === 'string') {
    status.value = value as RecordStatus
  }
}

function submit() {
  if (!link.value.trim() || props.isCreating) return
  emit('submit', { link: link.value, status: status.value })
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Добавить запись по ссылке</DialogTitle>
        <DialogDescription>
          Вставь ссылку на Steam, Кинопоиск, IGDB или IMDb и выбери стартовый статус.
        </DialogDescription>
      </DialogHeader>
      <div class="flex flex-col gap-3.5">
        <div class="flex flex-col gap-1.5">
          <Label for="studio-add-link" class="text-xs">Ссылка на тайтл</Label>
          <Input
            id="studio-add-link"
            v-model="link"
            placeholder="https://store.steampowered.com/app/... или Кинопоиск / IGDB / IMDb"
            class="h-9 border-white/[0.1] bg-white/[0.03] focus-visible:border-white/25"
            @keydown.enter="submit"
          />
        </div>
        <div class="flex flex-col gap-1.5">
          <Label for="studio-add-status" class="text-xs">Статус</Label>
          <Select :model-value="status" @update:model-value="handleStatusChange">
            <SelectTrigger id="studio-add-status" class="h-9 border-white/[0.1] bg-white/[0.03]">
              <SelectValue placeholder="Статус" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem v-for="option in CREATE_STATUS_OPTIONS" :key="option" :value="option">
                {{ STATUS_VOCABULARY[option].name }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">Отмена</Button>
        <Button :disabled="!link.trim() || isCreating" @click="submit">
          <Loader2 v-if="isCreating" class="mr-2 size-4 animate-spin" />
          <span>Добавить</span>
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
