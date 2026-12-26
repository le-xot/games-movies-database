<script setup lang="ts">
import { Loader2, MapPin, Send } from '@lucide/vue'
import { useMutation, useQuery, useQueryCache } from '@pinia/colada'
import { refDebounced } from '@vueuse/core'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import TimeInput24 from '@/components/account/TimeInput24.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { WEATHER_NOTIFICATION_QUERY_KEY } from '@/composables/query-keys'
import { unwrap } from '@/lib/api'
import { useApi } from '@/stores/use-api'
import { useUser } from '@/stores/use-user'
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

interface WeatherNotificationPatch {
  cityId?: number
  enabled?: boolean
  extended?: boolean
  sendTime?: string
}

const api = useApi()
const queryCache = useQueryCache()
const userStore = useUser()

const weatherQueryKey = () =>
  [WEATHER_NOTIFICATION_QUERY_KEY, userStore.currentUserId ?? 'guest'] as const

const { data: status, isLoading: isStatusLoading } = useQuery<WeatherNotificationStatus>({
  key: weatherQueryKey,
  query: () => unwrap(api.weather.notifications.get()),
  enabled: () => userStore.isLoggedIn,
  placeholderData: (prev) => prev,
})

const isInitialLoading = computed(() => isStatusLoading.value && status.value === undefined)

const cityQuery = ref(status.value?.cityName ?? '')
const debouncedCityQuery = refDebounced(cityQuery, SEARCH_DEBOUNCE_MS)
const showResults = ref(false)
const timeDraft = ref(status.value?.sendTime ?? '08:00')

let blurTimer: ReturnType<typeof setTimeout> | null = null

const trimmedCityQuery = computed(() => cityQuery.value.trim())
const trimmedDebouncedQuery = computed(() => debouncedCityQuery.value.trim())

const {
  data: citiesData,
  isLoading: isCitiesLoading,
  status: citiesQueryStatus,
} = useQuery<WeatherCity[]>({
  key: () => [WEATHER_NOTIFICATION_QUERY_KEY, 'cities', trimmedDebouncedQuery.value] as const,
  query: () => unwrap(api.weather.cities.get({ query: { q: trimmedDebouncedQuery.value } })),
  enabled: () => showResults.value && trimmedDebouncedQuery.value.length >= 2,
  placeholderData: (prev) => prev,
})

const searchResults = computed(() =>
  trimmedCityQuery.value.length >= 2 ? (citiesData.value ?? []) : [],
)
const isSearching = computed(
  () =>
    showResults.value &&
    trimmedCityQuery.value.length >= 2 &&
    (isCitiesLoading.value || trimmedCityQuery.value !== trimmedDebouncedQuery.value),
)
const hasSearched = computed(
  () =>
    showResults.value &&
    trimmedDebouncedQuery.value.length >= 2 &&
    trimmedCityQuery.value === trimmedDebouncedQuery.value &&
    citiesQueryStatus.value !== 'pending',
)

const { mutateAsync: patchWeather, isLoading: isSaving } = useMutation({
  key: [WEATHER_NOTIFICATION_QUERY_KEY, 'update'],
  mutation: (payload: WeatherNotificationPatch) => unwrap(api.weather.notifications.patch(payload)),
  onSuccess: (next) => {
    queryCache.setQueryData(weatherQueryKey(), next)
  },
})

const { mutateAsync: sendTestMutation, isLoading: isSendingTest } = useMutation({
  key: [WEATHER_NOTIFICATION_QUERY_KEY, 'test'],
  mutation: () => unwrap(api.weather.notifications.test.post()),
})

const localUtcOffsetMinutes = getLocalUtcOffsetMinutes()

const hasCity = computed(() => status.value?.cityId !== null && Boolean(status.value?.cityName))
const citySubtitle = computed(() => {
  if (!hasCity.value) return 'Выбери город из списка — время подстроится под его часовой пояс'
  return status.value?.region ?? ''
})
const localTimeHint = computed(() =>
  formatTimeInLocalHint(
    timeDraft.value,
    parseUtcOffsetMinutes(status.value?.utcOffset ?? null),
    localUtcOffsetMinutes,
  ),
)

watch(
  status,
  (next) => {
    if (!next) return
    if (!showResults.value) {
      cityQuery.value = next.cityName ?? ''
    }
    timeDraft.value = next.sendTime
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (blurTimer) clearTimeout(blurTimer)
})

function onCityInput(value: string | number) {
  const next = String(value)
  cityQuery.value = next
  showResults.value = next.trim().length >= 2
}

function onCityBlur() {
  if (blurTimer) clearTimeout(blurTimer)
  // Даём клику по пункту списка сработать до сворачивания.
  blurTimer = setTimeout(() => {
    showResults.value = false
    cityQuery.value = status.value?.cityName ?? ''
  }, 150)
}

async function selectCity(city: WeatherCity) {
  if (isSaving.value) return
  showResults.value = false
  cityQuery.value = city.name

  try {
    const next = await patchWeather({
      cityId: city.id,
      enabled: true,
    })
    cityQuery.value = next.cityName ?? city.name
    toast.success(`Город сохранён: ${city.name}`)
  } catch (err) {
    cityQuery.value = status.value?.cityName ?? ''
    toast.error(await parseApiError(err, 'Не удалось сохранить город'))
  }
}

async function toggleFlag(key: 'enabled' | 'extended', value: boolean) {
  if (!status.value || !hasCity.value || isSaving.value) return
  const previous = status.value
  const cacheKey = weatherQueryKey()
  queryCache.setQueryData<WeatherNotificationStatus>(cacheKey, {
    ...previous,
    [key]: value,
  })
  try {
    await patchWeather(key === 'enabled' ? { enabled: value } : { extended: value })
  } catch (err) {
    queryCache.setQueryData<WeatherNotificationStatus>(cacheKey, previous)
    toast.error(await parseApiError(err, 'Не удалось сохранить настройку'))
  }
}

async function commitTime() {
  if (!status.value || !hasCity.value || isSaving.value) return
  if (parseClockTime(timeDraft.value) === null) {
    timeDraft.value = status.value.sendTime
    return
  }
  if (timeDraft.value === status.value.sendTime) return

  try {
    const next = await patchWeather({ sendTime: timeDraft.value })
    timeDraft.value = next.sendTime
    toast.success('Время прогноза сохранено')
  } catch (err) {
    timeDraft.value = status.value.sendTime
    toast.error(await parseApiError(err, 'Не удалось сохранить время'))
  }
}

async function sendTest() {
  if (!hasCity.value || isSendingTest.value) return
  try {
    const result = await sendTestMutation()
    if (result.ok) {
      toast.success('Прогноз отправлен в Telegram')
    } else {
      toast.error('Не удалось доставить сообщение в Telegram')
    }
  } catch (err) {
    toast.error(await parseApiError(err, 'Не удалось отправить прогноз'))
  }
}
</script>

<template>
  <div v-if="isInitialLoading" class="flex flex-col gap-3">
    <Skeleton class="h-4 w-36" />
    <Skeleton class="h-9 w-full rounded-md" />
  </div>

  <section v-else-if="status" class="flex flex-col gap-4">
    <div class="flex items-center justify-between gap-3">
      <label
        :for="ENABLED_SWITCH_ID"
        class="min-w-0 flex-1 select-none"
        :class="hasCity ? 'cursor-pointer' : 'cursor-default'"
      >
        <h3 class="text-foreground text-sm font-medium">Ежедневная погода</h3>
        <div class="text-muted-foreground text-xs">Прогноз погоды раз в день</div>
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
        <label :for="CITY_INPUT_ID" class="text-muted-foreground text-xs font-medium">Город</label>
        <span v-if="status.utcOffset" class="text-muted-foreground font-mono text-xs tabular-nums">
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
          class="text-muted-foreground pointer-events-none absolute top-2.5 right-2.5 size-4 animate-spin"
        />
      </div>

      <div
        v-if="showResults && (searchResults.length > 0 || (hasSearched && !isSearching))"
        class="divide-y divide-white/[0.06] overflow-hidden rounded-lg border border-white/[0.12] bg-black shadow-lg"
      >
        <div v-if="searchResults.length === 0" class="text-muted-foreground px-3 py-2 text-xs">
          Город не найден
        </div>
        <button
          v-for="city in searchResults"
          :key="city.id"
          type="button"
          class="flex w-full cursor-pointer items-start gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-white/[0.07]"
          @mousedown.prevent="selectCity(city)"
        >
          <MapPin class="text-muted-foreground mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <span class="text-foreground block truncate font-medium">{{ city.name }}</span>
            <span class="text-muted-foreground block truncate">
              {{ [city.region, city.utcOffset].filter(Boolean).join(' · ') }}
            </span>
          </span>
        </button>
      </div>

      <p v-if="citySubtitle" class="text-muted-foreground text-xs">{{ citySubtitle }}</p>
    </div>

    <div
      class="flex flex-col gap-2.5 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between"
    >
      <div class="min-w-0">
        <label :for="TIME_INPUT_ID" class="text-foreground block text-sm">Время отправки</label>
        <div class="text-muted-foreground text-xs tabular-nums">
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
        <div class="text-foreground text-sm">Расширенный прогноз</div>
        <div class="text-muted-foreground text-xs">Утро, день, вечер, осадки и ветер</div>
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
