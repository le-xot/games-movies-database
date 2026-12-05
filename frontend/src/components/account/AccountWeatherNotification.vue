<script setup lang="ts">
import { Loader2, MapPin, Send } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { unwrap } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'
import { parseClockTime } from '@/utils/time'
import type { WeatherCity, WeatherNotificationStatus } from '@/lib/api'

const SEARCH_DEBOUNCE_MS = 300
const TIME_INPUT_ID = 'weather-notify-time'
const CITY_INPUT_ID = 'weather-notify-city'

const status = defineModel<WeatherNotificationStatus>('status', { required: true })

const api = useApi()

const cityQuery = ref(status.value.cityName ?? '')
const searchResults = ref<WeatherCity[]>([])
const isSearching = ref(false)
const hasSearched = ref(false)
const showResults = ref(false)
const timeDraft = ref(status.value.sendTime)
const isSaving = ref(false)
const isSendingTest = ref(false)

let searchTimer: ReturnType<typeof setTimeout> | null = null
let searchSeq = 0

const hasCity = computed(() => status.value.cityId !== null && Boolean(status.value.cityName))
const citySubtitle = computed(() => {
  if (!hasCity.value) return 'Выбери город из списка — время подстроится под его часовой пояс'
  const parts = [status.value.region, status.value.utcOffset].filter(Boolean)
  return parts.join(' · ')
})

watch(
  () => status.value,
  (next) => {
    if (!showResults.value) {
      cityQuery.value = next.cityName ?? ''
    }
    timeDraft.value = next.sendTime
  },
)

onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})

function timeInputClass(enabled: boolean) {
  return cn(
    'h-8 w-[6.25rem] rounded-md border border-input bg-transparent px-2 text-sm tabular-nums shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:[color-scheme:dark]',
    !enabled && 'opacity-55',
  )
}

function onCityInput(value: string | number) {
  const next = String(value)
  cityQuery.value = next
  if (searchTimer) clearTimeout(searchTimer)

  const trimmed = next.trim()
  if (trimmed.length < 2) {
    searchResults.value = []
    hasSearched.value = false
    showResults.value = false
    isSearching.value = false
    return
  }

  showResults.value = true
  isSearching.value = true
  const seq = ++searchSeq
  searchTimer = setTimeout(async () => {
    try {
      const results = await unwrap(api.weather.cities.get({ query: { q: trimmed } }))
      if (seq !== searchSeq) return
      searchResults.value = results
      hasSearched.value = true
    } catch {
      if (seq !== searchSeq) return
      searchResults.value = []
      hasSearched.value = true
    } finally {
      if (seq === searchSeq) isSearching.value = false
    }
  }, SEARCH_DEBOUNCE_MS)
}

function onCityBlur() {
  // Даём клику по пункту списка сработать до сворачивания.
  setTimeout(() => {
    showResults.value = false
    cityQuery.value = status.value.cityName ?? ''
  }, 150)
}

async function selectCity(city: WeatherCity) {
  if (isSaving.value) return
  showResults.value = false
  searchResults.value = []
  hasSearched.value = false
  cityQuery.value = city.name

  isSaving.value = true
  try {
    const next = await unwrap(
      api.weather.notifications.patch({
        cityId: city.id,
        enabled: true,
      }),
    )
    status.value = next
    cityQuery.value = next.cityName ?? city.name
    toast.success(`Город сохранён: ${city.name}`)
  } catch (err) {
    cityQuery.value = status.value.cityName ?? ''
    toast.error(await parseApiError(err, 'Не удалось сохранить город'))
  } finally {
    isSaving.value = false
  }
}

async function toggleEnabled(value: boolean) {
  if (!hasCity.value || isSaving.value) return
  const previous = status.value.enabled
  isSaving.value = true
  status.value = { ...status.value, enabled: value }
  try {
    status.value = await unwrap(api.weather.notifications.patch({ enabled: value }))
  } catch (err) {
    status.value = { ...status.value, enabled: previous }
    toast.error(await parseApiError(err, 'Не удалось сохранить настройку'))
  } finally {
    isSaving.value = false
  }
}

function onTimeInput(event: Event) {
  timeDraft.value = (event.target as HTMLInputElement).value
}

function onTimeBlur() {
  if (parseClockTime(timeDraft.value) === null) {
    timeDraft.value = status.value.sendTime
  }
}

async function commitTime() {
  if (!hasCity.value || isSaving.value) return
  if (parseClockTime(timeDraft.value) === null) {
    timeDraft.value = status.value.sendTime
    return
  }
  if (timeDraft.value === status.value.sendTime) return

  isSaving.value = true
  try {
    const next = await unwrap(api.weather.notifications.patch({ sendTime: timeDraft.value }))
    status.value = next
    timeDraft.value = next.sendTime
    toast.success('Время прогноза сохранено')
  } catch (err) {
    timeDraft.value = status.value.sendTime
    toast.error(await parseApiError(err, 'Не удалось сохранить время'))
  } finally {
    isSaving.value = false
  }
}

async function sendTest() {
  if (!hasCity.value || isSendingTest.value) return
  isSendingTest.value = true
  try {
    const result = await unwrap(api.weather.notifications.test.post())
    if (result.ok) {
      toast.success('Прогноз отправлен в Telegram')
    } else {
      toast.error('Не удалось доставить сообщение в Telegram')
    }
  } catch (err) {
    toast.error(await parseApiError(err, 'Не удалось отправить прогноз'))
  } finally {
    isSendingTest.value = false
  }
}
</script>

<template>
  <div>
    <div class="flex items-center justify-between gap-3 px-4 py-3">
      <div class="min-w-0">
        <div class="text-sm font-medium">Ежедневная погода</div>
        <div class="text-xs text-muted-foreground">Короткая сводка раз в день</div>
      </div>
      <Switch
        :model-value="status.enabled"
        :disabled="!hasCity || isSaving"
        aria-label="Ежедневная рассылка погоды"
        @update:model-value="toggleEnabled"
      />
    </div>

    <div class="h-px bg-border" />

    <div class="flex flex-col gap-2 px-4 py-3">
      <div class="flex items-center justify-between gap-2">
        <label :for="CITY_INPUT_ID" class="text-sm">Город</label>
        <span v-if="status.utcOffset" class="text-xs text-muted-foreground">
          {{ status.utcOffset }}
        </span>
      </div>

      <div class="relative">
        <Input
          :id="CITY_INPUT_ID"
          :model-value="cityQuery"
          placeholder="Начни вводить название города…"
          autocomplete="off"
          :disabled="isSaving"
          class="h-8 text-sm"
          @update:model-value="onCityInput"
          @blur="onCityBlur"
        />
        <Loader2
          v-if="isSearching"
          class="pointer-events-none absolute right-2.5 top-2 size-4 animate-spin text-muted-foreground"
        />
      </div>

      <div
        v-if="showResults && (searchResults.length > 0 || (hasSearched && !isSearching))"
        class="overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-sm"
      >
        <div v-if="searchResults.length === 0" class="px-3 py-2 text-xs text-muted-foreground">
          Город не найден
        </div>
        <button
          v-for="city in searchResults"
          :key="city.id"
          type="button"
          class="flex w-full items-start gap-2 border-b px-3 py-2 text-left text-xs transition-colors last:border-b-0 hover:bg-accent"
          @mousedown.prevent="selectCity(city)"
        >
          <MapPin class="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          <span class="min-w-0 flex-1">
            <span class="block truncate font-medium text-foreground">{{ city.name }}</span>
            <span class="block truncate text-muted-foreground">
              {{ [city.region, city.utcOffset].filter(Boolean).join(' · ') }}
            </span>
          </span>
        </button>
      </div>

      <p class="text-xs text-muted-foreground">{{ citySubtitle }}</p>
    </div>

    <div class="h-px bg-border" />

    <div class="flex items-center justify-between gap-3 px-4 py-3">
      <div class="min-w-0">
        <label :for="TIME_INPUT_ID" class="block text-sm">Время</label>
        <div class="text-xs text-muted-foreground">
          {{ status.utcOffset ? `По времени города (${status.utcOffset})` : 'По времени города' }}
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <input
          :id="TIME_INPUT_ID"
          :value="timeDraft"
          type="time"
          aria-label="Время рассылки погоды"
          :disabled="!hasCity || isSaving"
          :class="timeInputClass(hasCity && status.enabled)"
          @input="onTimeInput"
          @blur="onTimeBlur"
          @change="commitTime"
        />
        <Button
          variant="outline"
          size="sm"
          class="h-8 gap-1.5 px-2.5 text-xs"
          :disabled="!hasCity || isSendingTest"
          @click="sendTest"
        >
          <Loader2 v-if="isSendingTest" class="size-3.5 animate-spin" />
          <Send v-else class="size-3.5" />
          Тест
        </Button>
      </div>
    </div>
  </div>
</template>
