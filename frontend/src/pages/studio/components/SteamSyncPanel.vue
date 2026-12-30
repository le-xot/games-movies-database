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
      class="mb-4 flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div class="flex items-center gap-3">
        <span
          class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04]"
        >
          <Gamepad2Icon class="text-muted-foreground size-5" aria-hidden="true" />
        </span>
        <div class="flex flex-col">
          <span class="text-sm font-medium">Библиотека Steam</span>
          <span class="text-muted-foreground text-xs">
            {{
              steamLoaded
                ? 'Выбери игры для импорта и укажи статус'
                : 'Нажми, чтобы загрузить список игр из Steam'
            }}
          </span>
        </div>
      </div>
      <Button class="self-start sm:self-auto" :disabled="isLoadingSteam" @click="loadSteamGames">
        <Loader2Icon v-if="isLoadingSteam" class="mr-2 size-4 animate-spin" aria-hidden="true" />
        <DownloadIcon v-else class="mr-2 size-4" aria-hidden="true" />
        Загрузить игры из Steam
      </Button>
    </div>

    <div
      v-if="importResult"
      class="mb-4 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-sm tabular-nums"
    >
      Добавлено: {{ importResult.created }}, Ошибок: {{ importResult.failed }}
    </div>

    <template v-if="steamLoaded">
      <div
        role="tablist"
        aria-label="Фильтр игр Steam"
        class="mb-4 inline-flex w-full flex-wrap gap-1 rounded-lg border border-white/[0.08] bg-white/[0.025] p-1 sm:w-fit"
      >
        <button
          v-for="option in filters"
          :key="option.key"
          type="button"
          role="tab"
          :aria-selected="filter === option.key"
          class="focus-visible:ring-ring inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
          :class="
            filter === option.key
              ? 'text-foreground bg-white/[0.1] ring-1 ring-white/20 ring-inset'
              : 'text-muted-foreground hover:text-foreground hover:bg-white/[0.04]'
          "
          @click="filter = option.key"
        >
          <span>{{ option.label }}</span>
          <span
            class="rounded-full px-1.5 py-0.5 text-[0.6875rem] tabular-nums"
            :class="
              filter === option.key
                ? 'bg-background/70 text-foreground'
                : 'text-muted-foreground bg-white/[0.05]'
            "
          >
            {{ option.count }}
          </span>
        </button>
      </div>

      <div
        v-if="selectedCount > 0"
        class="bg-background sticky top-0 z-10 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.12] px-4 py-3 shadow-sm"
      >
        <span class="text-sm font-medium tabular-nums">Выбрано: {{ selectedCount }}</span>
        <Button :disabled="isImporting" @click="importSelected">
          <Loader2Icon v-if="isImporting" class="mr-2 size-4 animate-spin" aria-hidden="true" />
          <DownloadIcon v-else class="mr-2 size-4" aria-hidden="true" />
          Добавить выбранные
        </Button>
      </div>

      <div
        v-if="filteredGames.length === 0"
        class="flex flex-col items-center justify-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center"
      >
        <span
          class="flex size-11 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04]"
        >
          <Gamepad2Icon class="text-muted-foreground size-5" aria-hidden="true" />
        </span>
        <p class="text-muted-foreground text-sm">В этом разделе игр нет.</p>
      </div>

      <div v-else class="space-y-2">
        <div
          v-for="game in filteredGames"
          :key="game.appid"
          class="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 transition-colors sm:flex-nowrap"
          :class="{
            'bg-white/[0.015] opacity-55': existingAppIds.has(String(game.appid)),
            'cursor-pointer hover:border-white/[0.14] hover:bg-white/[0.04]': !existingAppIds.has(
              String(game.appid),
            ),
          }"
          @click="toggleGame(game.appid)"
        >
          <button
            v-if="!existingAppIds.has(String(game.appid)) && !isHidden(game.appid)"
            type="button"
            class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:outline-none"
            title="Скрыть"
            :aria-label="`Скрыть ${game.name}`"
            @click.stop="hideGame(game.appid)"
          >
            <EyeOffIcon class="size-4" aria-hidden="true" />
          </button>

          <button
            v-if="isHidden(game.appid) && !existingAppIds.has(String(game.appid))"
            type="button"
            class="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded transition-colors hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:outline-none"
            title="Показать"
            :aria-label="`Показать ${game.name}`"
            @click.stop="unhideGame(game.appid)"
          >
            <EyeIcon class="size-4" aria-hidden="true" />
          </button>

          <input
            type="checkbox"
            :checked="selected.has(game.appid)"
            :disabled="existingAppIds.has(String(game.appid))"
            :aria-label="`Выбрать ${game.name}`"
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
            class="text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded border border-white/[0.08] bg-white/[0.04]"
          >
            <Gamepad2Icon class="size-4" aria-hidden="true" />
          </div>

          <div class="min-w-0 flex-1">
            <div class="truncate text-sm font-medium">{{ game.name }}</div>
            <div class="text-muted-foreground text-xs tabular-nums">
              {{ formatPlaytime(game.playtime_forever) }}
            </div>
          </div>

          <Badge v-if="existingAppIds.has(String(game.appid))" variant="secondary" class="shrink-0">
            Уже добавлено
          </Badge>

          <div
            v-if="selected.has(game.appid) && !existingAppIds.has(String(game.appid))"
            class="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap"
            @click.stop
          >
            <!-- reka-ui SelectRoot эмитит AcceptableValue, поэтому нужен узкий каст на границе UI-библиотеки -->
            <Select
              :model-value="selected.get(game.appid)?.status ?? RecordStatus.DONE"
              @update:model-value="(v) => updateStatus(game.appid, v as RecordStatus)"
            >
              <SelectTrigger
                aria-label="Статус игры"
                class="h-8 flex-1 border-white/[0.1] bg-white/[0.03] text-xs sm:w-28 sm:flex-none"
              >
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
              <SelectTrigger
                aria-label="Оценка игры"
                class="h-8 flex-1 border-white/[0.1] bg-white/[0.03] text-xs sm:w-28 sm:flex-none"
              >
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
