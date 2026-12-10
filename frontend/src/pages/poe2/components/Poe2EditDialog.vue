<script setup lang="ts">
import { resolvePoe2AscendancyLabel, resolvePoe2ClassLabel } from '@gmdb/contract'
import { Check, Copy, Trash2 } from '@lucide/vue'
import { onUnmounted, ref, watch } from 'vue'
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
import { datetimeLocalToIso, isoToDatetimeLocal } from '@/pages/poe2/utils/format-poe2'
import type { Poe2OverviewDTO, Poe2ProfilePatchDTO } from '@/lib/api'

const props = defineProps<{
  open: boolean
  profile: Poe2OverviewDTO['profile']
  isSaving: boolean
  isResetting: boolean
  error: string | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  save: [patch: Poe2ProfilePatchDTO]
  reset: []
}>()

const leagueName = ref('')
const releaseAtLocal = ref('')
const initialReleaseAtLocal = ref('')
const characterName = ref('')
const characterClass = ref('')
const ascendancy = ref('')
const buildName = ref('')
const buildUrl = ref('')
const poeNinjaUrl = ref('')
const note = ref('')
const confirmReset = ref(false)
const copied = ref(false)
let copyTimerId: ReturnType<typeof setTimeout> | null = null

onUnmounted(() => {
  if (copyTimerId !== null) clearTimeout(copyTimerId)
})

const WATCHER_CMD = 'systemctl --user enable --now poe2-watcher.service'

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      confirmReset.value = false
      return
    }
    leagueName.value = props.profile.leagueName
    const formattedRelease = isoToDatetimeLocal(props.profile.releaseAt)
    releaseAtLocal.value = formattedRelease
    initialReleaseAtLocal.value = formattedRelease
    characterName.value = props.profile.characterName
    characterClass.value = resolvePoe2ClassLabel(props.profile.characterClass)
    ascendancy.value = resolvePoe2AscendancyLabel(props.profile.ascendancy)
    buildName.value = props.profile.buildName
    buildUrl.value = props.profile.buildUrl ?? ''
    poeNinjaUrl.value = props.profile.poeNinjaUrl ?? ''
    note.value = props.profile.note ?? ''
  },
  { immediate: true },
)

function submit() {
  const releaseAtChanged = releaseAtLocal.value !== initialReleaseAtLocal.value
  const releaseAtIso = releaseAtChanged ? datetimeLocalToIso(releaseAtLocal.value) : null
  emit('save', {
    leagueName: leagueName.value.trim() || props.profile.leagueName,
    ...(releaseAtIso ? { releaseAt: releaseAtIso } : {}),
    characterName: characterName.value.trim(),
    characterClass: characterClass.value.trim(),
    ascendancy: ascendancy.value.trim(),
    buildName: buildName.value.trim(),
    buildUrl: buildUrl.value.trim() || null,
    poeNinjaUrl: poeNinjaUrl.value.trim() || null,
    note: note.value.trim() || null,
  })
}

async function copyWatcherCommand() {
  try {
    await navigator.clipboard.writeText(WATCHER_CMD)
    copied.value = true
    if (copyTimerId !== null) clearTimeout(copyTimerId)
    copyTimerId = setTimeout(() => {
      copied.value = false
      copyTimerId = null
    }, 1500)
  } catch {
    // Буфер обмена может быть недоступен в небезопасном контексте.
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Настройки PoE 2</DialogTitle>
        <DialogDescription>
          Персонаж, уровень, локация и смерти обновляются автоматически из Client.txt.
        </DialogDescription>
      </DialogHeader>

      <form class="flex flex-col gap-3.5" @submit.prevent="submit">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="flex flex-col gap-1.5">
            <Label for="poe2-league">Лига</Label>
            <Input
              id="poe2-league"
              v-model="leagueName"
              placeholder="Conquerors of Wraeclast (1.0)"
            />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label for="poe2-release-at">Старт лиги</Label>
            <Input id="poe2-release-at" v-model="releaseAtLocal" type="datetime-local" />
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <Label for="poe2-character">Персонаж</Label>
          <Input id="poe2-character" v-model="characterName" placeholder="Имя персонажа" />
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="flex flex-col gap-1.5">
            <Label for="poe2-class">Класс</Label>
            <Input
              id="poe2-class"
              v-model="characterClass"
              placeholder="Duelist / Shadow / Monk…"
            />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label for="poe2-ascendancy">Восхождение</Label>
            <Input id="poe2-ascendancy" v-model="ascendancy" placeholder="Необязательно" />
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <Label for="poe2-build-name">Название билда</Label>
          <Input id="poe2-build-name" v-model="buildName" placeholder="Например, Bleed Cyclone" />
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="flex flex-col gap-1.5">
            <Label for="poe2-build-url">Ссылка на билд / PoB</Label>
            <Input
              id="poe2-build-url"
              v-model="buildUrl"
              type="url"
              placeholder="https://pobb.in/..."
            />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label for="poe2-ninja-url">Ссылка на poe.ninja</Label>
            <Input
              id="poe2-ninja-url"
              v-model="poeNinjaUrl"
              type="url"
              placeholder="https://poe.ninja/poe2/..."
            />
          </div>
        </div>

        <div class="flex flex-col gap-1.5">
          <Label for="poe2-note">Заметка</Label>
          <Input id="poe2-note" v-model="note" placeholder="Короткая заметка о билде или лиге" />
        </div>

        <div class="rounded-md border border-border bg-secondary/40 p-3">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-medium text-muted-foreground">Запуск вотчера</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              class="h-6 gap-1 px-2 text-xs"
              @click="copyWatcherCommand"
            >
              <Check v-if="copied" class="size-3 text-foreground" />
              <Copy v-else class="size-3" />
              {{ copied ? 'Скопировано' : 'Копировать' }}
            </Button>
          </div>
          <code class="mt-1.5 block break-all font-mono text-xs text-foreground">
            {{ WATCHER_CMD }}
          </code>
        </div>

        <p v-if="error" class="text-xs text-destructive">{{ error }}</p>

        <DialogFooter class="flex-col gap-2 pt-2 sm:flex-row sm:justify-between">
          <div class="flex items-center gap-2">
            <Button
              v-if="!confirmReset"
              type="button"
              variant="outline"
              size="sm"
              class="gap-1.5 border-rose-500/30 text-xs text-rose-300 hover:bg-rose-500/10"
              :disabled="isResetting || isSaving"
              @click="confirmReset = true"
            >
              <Trash2 class="size-3.5" />
              Сбросить события
            </Button>
            <template v-else>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                class="text-xs"
                :disabled="isResetting || isSaving"
                @click="emit('reset')"
              >
                {{ isResetting ? 'Сбрасываем…' : 'Подтвердить сброс' }}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="text-xs"
                @click="confirmReset = false"
              >
                Отмена
              </Button>
            </template>
          </div>

          <div class="flex items-center justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" @click="emit('update:open', false)">
              Закрыть
            </Button>
            <Button type="submit" size="sm" :disabled="isSaving || isResetting">
              {{ isSaving ? 'Сохраняем…' : 'Сохранить' }}
            </Button>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
