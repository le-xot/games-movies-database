<script setup lang="ts">
import { DownloadIcon, EyeIcon, EyeOffIcon, Gamepad2Icon, Loader2Icon } from '@lucide/vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { RecordGrade, RecordStatus } from '@/lib/api'
import { useSteamSync } from '@/pages/studio/composables/use-steam-sync'
import { getImageUrl } from '@/utils/image'

const {
  existingAppIds,
  selected,
  isLoadingSteam,
  isImporting,
  steamLoaded,
  importResult,
  filter,
  filters,
  filteredGames,
  selectedCount,
  statusOptions,
  gradeOptions,
  isHidden,
  loadSteamGames,
  toggleGame,
  updateStatus,
  updateGrade,
  importSelected,
  formatPlaytime,
  hideGame,
  unhideGame,
} = useSteamSync()
</script>

<template>
  <div class="flex flex-col">
    <div
      class="border-border mb-4 flex items-center justify-between gap-4 rounded-xl border bg-white/[0.02] p-4"
    >
      <div class="flex items-center gap-3">
        <span class="bg-secondary flex size-9 shrink-0 items-center justify-center rounded-lg">
          <Gamepad2Icon class="text-muted-foreground size-5" />
        </span>
        <div class="flex flex-col">
          <span class="text-sm font-medium">Библиотека Steam</span>
          <span class="text-muted-foreground text-xs">
            {{
              steamLoaded
                ? 'Выберите игры для импорта и укажите статус'
                : 'Нажмите, чтобы загрузить список игр из Steam'
            }}
          </span>
        </div>
      </div>
      <Button :disabled="isLoadingSteam" @click="loadSteamGames">
        <Loader2Icon v-if="isLoadingSteam" class="mr-2 size-4 animate-spin" />
        <DownloadIcon v-else class="mr-2 size-4" />
        Загрузить игры из Steam
      </Button>
    </div>

    <div v-if="importResult" class="bg-muted mb-4 rounded-md p-3 text-sm">
      Добавлено: {{ importResult.created }}, Ошибок: {{ importResult.failed }}
    </div>

    <template v-if="steamLoaded">
      <div class="mb-4 flex gap-2">
        <button
          v-for="option in filters"
          :key="option.key"
          class="rounded-md px-3 py-1.5 text-sm transition-colors"
          :class="
            filter === option.key
              ? 'bg-primary text-primary-foreground'
              : 'bg-muted hover:bg-muted/80'
          "
          @click="filter = option.key"
        >
          {{ option.label }} ({{ option.count }})
        </button>
      </div>

      <div
        v-if="selectedCount > 0"
        class="bg-background sticky top-0 z-10 mb-4 flex items-center justify-between rounded-lg border p-3 shadow-sm"
      >
        <span class="text-sm font-medium">Выбрано: {{ selectedCount }}</span>
        <Button :disabled="isImporting" @click="importSelected">
          <Loader2Icon v-if="isImporting" class="mr-2 size-4 animate-spin" />
          <DownloadIcon v-else class="mr-2 size-4" />
          Добавить выбранные
        </Button>
      </div>

      <div class="space-y-2">
        <div
          v-for="game in filteredGames"
          :key="game.appid"
          class="flex min-w-0 items-center gap-3 rounded-lg border p-3 transition-colors"
          :class="{
            'bg-muted/50 opacity-50': existingAppIds.has(String(game.appid)),
            'hover:bg-accent/50 cursor-pointer': !existingAppIds.has(String(game.appid)),
          }"
          @click="toggleGame(game.appid)"
        >
          <button
            v-if="!existingAppIds.has(String(game.appid)) && !isHidden(game.appid)"
            class="hover:bg-muted text-muted-foreground hover:text-foreground shrink-0 rounded p-1 transition-colors"
            title="Скрыть"
            @click.stop="hideGame(game.appid)"
          >
            <EyeOffIcon class="size-4" />
          </button>

          <button
            v-if="isHidden(game.appid) && !existingAppIds.has(String(game.appid))"
            class="hover:bg-muted text-muted-foreground hover:text-foreground shrink-0 rounded p-1 transition-colors"
            title="Показать"
            @click.stop="unhideGame(game.appid)"
          >
            <EyeIcon class="size-4" />
          </button>

          <input
            type="checkbox"
            :checked="selected.has(game.appid)"
            :disabled="existingAppIds.has(String(game.appid))"
            class="size-4 shrink-0 cursor-pointer disabled:cursor-not-allowed"
          />

          <img
            v-if="game.img_icon_url"
            :src="getImageUrl(game.img_icon_url, 'avatar')"
            :alt="game.name"
            class="size-8 shrink-0 rounded object-cover"
          />
          <div
            v-else
            class="bg-muted text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded"
          >
            <Gamepad2Icon class="size-4" />
          </div>

          <div class="min-w-0 flex-1">
            <div class="truncate font-medium">{{ game.name }}</div>
            <div class="text-muted-foreground text-xs">
              {{ formatPlaytime(game.playtime_forever) }}
            </div>
          </div>

          <Badge v-if="existingAppIds.has(String(game.appid))" variant="secondary" class="shrink-0">
            Уже добавлено
          </Badge>

          <div
            v-if="selected.has(game.appid) && !existingAppIds.has(String(game.appid))"
            class="flex shrink-0 items-center gap-2"
            @click.stop
          >
            <!-- reka-ui SelectRoot эмитит AcceptableValue, поэтому нужен узкий каст на границе UI-библиотеки -->
            <Select
              :model-value="selected.get(game.appid)?.status ?? RecordStatus.DONE"
              @update:model-value="(v) => updateStatus(game.appid, v as RecordStatus)"
            >
              <SelectTrigger class="h-8 w-28 shrink-0 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="option in statusOptions"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </SelectItem>
              </SelectContent>
            </Select>

            <!-- reka-ui SelectRoot эмитит AcceptableValue, поэтому нужен узкий каст на границе UI-библиотеки -->
            <Select
              :model-value="selected.get(game.appid)?.grade ?? '__none__'"
              @update:model-value="(v) => updateGrade(game.appid, v as RecordGrade | '__none__')"
            >
              <SelectTrigger class="h-8 w-28 shrink-0 text-xs">
                <SelectValue placeholder="Нет оценки" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="option in gradeOptions"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
