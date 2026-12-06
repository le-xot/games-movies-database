<script setup lang="ts">
import { Loader2, MapPin, Send } from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import TimeInput24 from '@/components/account/TimeInput24.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { parseApiError } from '@/utils/api-error'
import {
  formatTimeInLocalHint,
  getLocalUtcOffsetMinutes,
  parseClockTime,
  parseUtcOffsetMinutes,
} from '@/utils/time'
import type { WeatherCity, WeatherNotificationStatus } from '@/lib/api'

const SEARCH_DEBOUNCE_MS = 300
const ENABLED_SWITCH_ID = 'weather-notify-enabled'
const EXTENDED_SWITCH_ID = 'weather-notify-extended'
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

const localUtcOffsetMinutes = getLocalUtcOffsetMinutes()

const hasCity = computed(() => status.value.cityId !== null && Boolean(status.value.cityName))
const citySubtitle = computed(() => {
  if (!hasCity.value) return 'Выбери город из списка — время подстроится под его часовой пояс'
  return status.value.region ?? ''
})
const localTimeHint = computed(() =>
  formatTimeInLocalHint(
    timeDraft.value,
    parseUtcOffsetMinutes(status.value.utcOffset),
    localUtcOffsetMinutes,
  ),
)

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

async function toggleFlag(key: 'enabled' | 'extended', value: boolean) {
  if (!hasCity.value || isSaving.value) return
  const previous = status.value[key]
  isSaving.value = true
  status.value = { ...status.value, [key]: value }
  try {
    status.value = await unwrap(
      api.weather.notifications.patch(key === 'enabled' ? { enabled: value } : { extended: value }),
    )
  } catch (err) {
    status.value = { ...status.value, [key]: previous }
    toast.error(await parseApiError(err, 'Не удалось сохранить настройку'))
  } finally {
    isSaving.value = false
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
  <section class="flex flex-col gap-4">
    <div class="flex items-center justify-between gap-3">
      <label
        :for="ENABLED_SWITCH_ID"
        class="min-w-0 flex-1 select-none"
        :class="hasCity ? 'cursor-pointer' : 'cursor-default'"
      >
        <h3 class="text-sm font-medium text-foreground">Ежедневная погода</h3>
        <div class="text-xs text-muted-foreground">Прогноз погоды раз в день</div>
      </label>
      <Switch
        :id="ENABLED_SWITCH_ID"
        :model-value="status.enabled"
        :disabled="!hasCity || isSaving"
        aria-label="Ежедневная рассылка погоды"
        @update:model-value="toggleFlag('enabled', $event)"
      />
    </div>

    <div class="flex flex-col gap-1.5">
      <div class="flex items-baseline justify-between gap-2">
        <label :for="CITY_INPUT_ID" class="text-xs font-medium text-muted-foreground">Город</label>
        <span v-if="status.utcOffset" class="font-mono text-xs tabular-nums text-muted-foreground">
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
          class="h-9 border-white/[0.12] bg-white/[0.03] text-sm"
          @update:model-value="onCityInput"
          @blur="onCityBlur"
        />
        <Loader2
          v-if="isSearching"
          class="pointer-events-none absolute right-2.5 top-2.5 size-4 animate-spin text-muted-foreground"
        />
      </div>

      <div
        v-if="showResults && (searchResults.length > 0 || (hasSearched && !isSearching))"
        class="divide-y divide-white/[0.06] overflow-hidden rounded-lg border border-white/[0.12] bg-black shadow-lg"
      >
        <div v-if="searchResults.length === 0" class="px-3 py-2 text-xs text-muted-foreground">
          Город не найден
        </div>
        <button
          v-for="city in searchResults"
          :key="city.id"
          type="button"
          class="flex w-full cursor-pointer items-start gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-white/[0.07]"
          @mousedown.prevent="selectCity(city)"
        >
          <MapPin class="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <span class="block truncate font-medium text-foreground">{{ city.name }}</span>
            <span class="block truncate text-muted-foreground">
              {{ [city.region, city.utcOffset].filter(Boolean).join(' · ') }}
            </span>
          </span>
        </button>
      </div>

      <p v-if="citySubtitle" class="text-xs text-muted-foreground">{{ citySubtitle }}</p>
    </div>

    <div
      class="flex flex-col gap-2.5 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between"
    >
      <div class="min-w-0">
        <label :for="TIME_INPUT_ID" class="block text-sm text-foreground">Время отправки</label>
        <div class="text-xs tabular-nums text-muted-foreground">
          {{ localTimeHint ? `По времени города · ${localTimeHint}` : 'По времени города' }}
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <TimeInput24
          :id="TIME_INPUT_ID"
          v-model="timeDraft"
          label="Время рассылки погоды"
          :disabled="!hasCity || isSaving"
          :dimmed="!hasCity || !status.enabled"
          @commit="commitTime"
        />
        <Button
          variant="outline"
          size="sm"
          class="h-8 gap-1.5 border-white/[0.12] bg-white/[0.03] px-2.5 text-xs hover:bg-white/[0.08]"
          :disabled="!hasCity || isSendingTest"
          @click="sendTest"
        >
          <Loader2 v-if="isSendingTest" class="size-3.5 animate-spin" aria-hidden="true" />
          <Send v-else class="size-3.5" aria-hidden="true" />
          Тест
        </Button>
      </div>
    </div>

    <div class="flex items-center justify-between gap-3">
      <label
        :for="EXTENDED_SWITCH_ID"
        class="min-w-0 flex-1 select-none"
        :class="hasCity ? 'cursor-pointer' : 'cursor-default'"
      >
        <div class="text-sm text-foreground">Расширенный прогноз</div>
        <div class="text-xs text-muted-foreground">Утро, день, вечер, осадки и ветер</div>
      </label>
      <Switch
        :id="EXTENDED_SWITCH_ID"
        :model-value="status.extended"
        :disabled="!hasCity || isSaving"
        aria-label="Расширенный прогноз погоды"
        @update:model-value="toggleFlag('extended', $event)"
      />
    </div>
  </section>
</template>
