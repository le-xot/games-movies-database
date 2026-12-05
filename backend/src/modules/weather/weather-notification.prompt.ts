import type { LlmMessage } from '@backend/modules/llm/llm.service'
import type { WeatherDailyForecast } from '@backend/modules/weather/entities/weather-notification.entity'

export const WEATHER_LLM_UNAVAILABLE_TEXT = 'Сервис временно недоступен, обратитесь к @lexot'
export const WEATHER_SOFT_MAX_LENGTH = 180

export type WeatherMessageFocus = 'clothing' | 'holiday' | 'joke'

const WEEKDAYS_RU = [
  'воскресенье',
  'понедельник',
  'вторник',
  'среда',
  'четверг',
  'пятница',
  'суббота',
] as const

const SYSTEM_PROMPT = [
  'Ты пишешь ультракороткую ежедневную сводку погоды для Telegram-бота.',
  'Правила:',
  '- Язык: русский. Обычный текст, без markdown, списков и кавычек вокруг ответа.',
  '- Длина: строго до 140 символов, 1–2 коротких предложения.',
  '- Без шаблонных вступлений вроде «Доброе утро!», «Привет!», «Вот прогноз:». Сразу к делу.',
  '- Обязательно упомяни город, ключевую температуру (округлённо) и главную погоду (дождь/снег/ветер/ясно).',
  '- Не пихай всё сразу: развивай только один заданный акцент (focus).',
  '- Тон: живой, как у знакомого с чувством юмора — дружелюбно-ироничный или слегка дерзкий, без кринжа и канцелярита.',
  '- Максимум 1 уместный эмодзи (можно и без него).',
  '- Если focus=holiday: выбери ОДИН самый забавный/бытовой/мемный праздник из переданного списка holidays (игнорируй траурные, религиозные и скучные ведомственные даты) и свяжи с погодой. Никогда не выдумывай праздник, которого нет в списке.',
  '- Если focus=clothing: дай конкретный совет, как одеться под главную особенность дня (ветер, осадки, мороз, жара или перепад температуры).',
  '- Если focus=joke: короткий прикол или меткое наблюдение про погоду и день недели.',
].join('\n')

function hashString(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function getWeekdayName(localDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate)
  if (!match) return ''
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
  return WEEKDAYS_RU[date.getUTCDay()] ?? ''
}

export function pickDailyFocus(
  forecast: WeatherDailyForecast,
  holidays: string[],
  localDate: string,
  userId: string,
): WeatherMessageFocus {
  const tempSwing = forecast.tempMax - forecast.tempMin
  const harshWeather =
    forecast.windGustsMs >= 12 ||
    forecast.precipitationProbability >= 60 ||
    forecast.rainMm >= 3 ||
    forecast.snowCm >= 2 ||
    forecast.feelsLikeMin <= -12 ||
    forecast.feelsLikeMax >= 29 ||
    tempSwing >= 10

  const roll = hashString(`${localDate}:${userId}`) % 10

  if (harshWeather) {
    if (holidays.length > 0 && roll < 2) return 'holiday'
    return 'clothing'
  }

  if (holidays.length > 0 && roll < 5) return 'holiday'
  if (roll < 8) return 'joke'
  return 'clothing'
}

export function buildWeatherPromptMessages(params: {
  cityName: string
  localDate: string
  forecast: WeatherDailyForecast
  holidays: string[]
  focus: WeatherMessageFocus
}): LlmMessage[] {
  const payload = {
    city: params.cityName,
    date: params.localDate,
    weekday: getWeekdayName(params.localDate),
    focus: params.focus,
    weather: {
      condition: params.forecast.condition,
      tempMin: Math.round(params.forecast.tempMin),
      tempMax: Math.round(params.forecast.tempMax),
      feelsLikeMin: Math.round(params.forecast.feelsLikeMin),
      feelsLikeMax: Math.round(params.forecast.feelsLikeMax),
      precipitationProbabilityPct: params.forecast.precipitationProbability,
      rainMm: params.forecast.rainMm,
      snowCm: params.forecast.snowCm,
      windMaxMs: Math.round(params.forecast.windMaxMs),
      windGustsMs: Math.round(params.forecast.windGustsMs),
      uvIndexMax: params.forecast.uvIndexMax,
      morning: params.forecast.morning,
      afternoon: params.forecast.afternoon,
      evening: params.forecast.evening,
    },
    ...(params.focus === 'holiday' && params.holidays.length > 0
      ? { holidays: params.holidays }
      : {}),
  }

  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(payload) },
  ]
}

export function buildShortenMessages(draft: string): LlmMessage[] {
  return [
    {
      role: 'system',
      content:
        'Сократи погодную сводку на русском строго до 140 символов, сохранив город, температуру, суть и юмор. Верни только готовый текст без пояснений и кавычек.',
    },
    { role: 'user', content: draft },
  ]
}

export function sanitizeLlmWeatherText(raw: string): string {
  return raw
    .replace(/^["«']+|["»']+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}
