import type { LlmMessage } from '@backend/modules/llm/llm.service'
import type {
  WeatherDailyForecast,
  WeatherDaypartForecast,
} from '@backend/modules/weather/entities/weather-notification.entity'

export const WEATHER_LLM_UNAVAILABLE_TEXT = 'Сервис временно недоступен, обратитесь к @lexot'
export const WEATHER_SOFT_MAX_LENGTH = 160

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

const MONTHS_GENITIVE_RU = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
] as const

const SYSTEM_PROMPT = [
  'Ты пишешь ультракороткий живой комментарий к ежедневной сводке погоды в Telegram-боте.',
  'Шапка с городом, температурой и прогнозом УЖЕ добавлена над твоим текстом — не повторяй её.',
  'Правила:',
  '- Язык: русский. Обычный текст, без markdown, списков и кавычек вокруг ответа.',
  '- Длина: строго до 130 символов, 1–2 коротких предложения.',
  '- Без шаблонных вступлений вроде «Доброе утро!», «Привет!», «Вот прогноз:». Сразу к делу.',
  '- Не упоминай название города и не перечисляй градусы/температуру/проценты — пиши только живой совет, шутку или привязку к празднику.',
  '- Развивай только один заданный акцент (focus).',
  '- Тон: живой, как у знакомого с чувством юмора — дружелюбно-ироничный или слегка дерзкий, без кринжа и канцелярита.',
  '- Максимум 1 уместный эмодзи (можно и без него).',
  '- Если focus=clothing: дай конкретный совет, что надеть или взять с собой (шапка, куртка, зонт, очки от солнца, непромокаемая обувь и т.п.) под главную особенность дня (ветер, осадки, мороз, жара, УФ или перепад между утром и вечером).',
  '- Если focus=holiday: выбери ОДИН самый забавный/бытовой/мемный праздник из переданного списка holidays (игнорируй траурные, религиозные и скучные ведомственные даты) и свяжи с погодой или днём. Никогда не выдумывай праздник, которого нет в списке.',
  '- Если focus=joke: короткий прикол или меткое наблюдение про такую погоду и день недели.',
].join('\n')

function hashString(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function parseIsoDate(localDate: string): {
  month: number
  day: number
  weekday: string
} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  const weekday = WEEKDAYS_RU[date.getUTCDay()] ?? ''
  return { month, day, weekday }
}

function getWeekdayName(localDate: string): string {
  return parseIsoDate(localDate)?.weekday ?? ''
}

function formatDateHeader(localDate: string): string {
  const parsed = parseIsoDate(localDate)
  if (!parsed) return ''
  const monthName = MONTHS_GENITIVE_RU[parsed.month - 1]
  if (!monthName) return parsed.weekday
  return parsed.weekday
    ? `${parsed.day} ${monthName}, ${parsed.weekday}`
    : `${parsed.day} ${monthName}`
}

function formatSignedInt(value: number): string {
  const rounded = Math.round(value)
  if (rounded === 0) return '0'
  return rounded > 0 ? `+${rounded}` : `−${Math.abs(rounded)}`
}

function formatTemp(value: number): string {
  return `${formatSignedInt(value)}°`
}

function formatTempRange(min: number, max: number): string {
  const rMin = Math.round(min)
  const rMax = Math.round(max)
  if (rMin === rMax) return formatTemp(rMin)
  const low = Math.min(rMin, rMax)
  const high = Math.max(rMin, rMax)
  return `${formatSignedInt(low)}…${formatTemp(high)}`
}

function getDaytimeRange(forecast: WeatherDailyForecast): {
  tempMin: number
  tempMax: number
  feelsLikeMin: number
  feelsLikeMax: number
} {
  const parts = [forecast.morning, forecast.afternoon, forecast.evening].filter(
    (part): part is WeatherDaypartForecast => part !== null,
  )
  if (parts.length === 0) {
    return {
      tempMin: forecast.tempMin,
      tempMax: forecast.tempMax,
      feelsLikeMin: forecast.feelsLikeMin,
      feelsLikeMax: forecast.feelsLikeMax,
    }
  }
  const temps = parts.map((p) => p.temp)
  const feels = parts.map((p) => p.feelsLike)
  return {
    tempMin: Math.min(...temps),
    tempMax: Math.max(...temps),
    feelsLikeMin: Math.min(...feels),
    feelsLikeMax: Math.max(...feels),
  }
}

function formatDaypartLine(label: string, part: WeatherDaypartForecast): string {
  const temp = formatTemp(part.temp)
  const feels =
    Math.round(part.feelsLike) !== Math.round(part.temp)
      ? ` (ощущ. ${formatTemp(part.feelsLike)})`
      : ''
  const precip =
    part.precipitationProbability >= 20 ? ` · осадки ${part.precipitationProbability}%` : ''
  return `${label}: ${temp}${feels}, ${part.condition}${precip}`
}

export function formatWeatherHeader(params: {
  cityName: string
  localDate: string
  forecast: WeatherDailyForecast
  extended: boolean
}): string {
  const { cityName, localDate, forecast, extended } = params
  const range = getDaytimeRange(forecast)
  const tempText = formatTempRange(range.tempMin, range.tempMax)
  const feelsText = formatTempRange(range.feelsLikeMin, range.feelsLikeMax)
  const feelsPart = feelsText !== tempText ? ` (ощущ. ${feelsText})` : ''

  if (!extended) {
    return `${cityName}: ${tempText}${feelsPart}, ${forecast.condition}`
  }

  const dateHeader = formatDateHeader(localDate)
  const lines = [dateHeader ? `${cityName} · ${dateHeader}` : cityName]

  const dayparts: Array<[string, WeatherDaypartForecast | null]> = [
    ['Утро', forecast.morning],
    ['День', forecast.afternoon],
    ['Вечер', forecast.evening],
  ]
  let hasDayparts = false
  for (const [label, part] of dayparts) {
    if (!part) continue
    hasDayparts = true
    lines.push(formatDaypartLine(label, part))
  }

  if (!hasDayparts) {
    lines.push(`День: ${tempText}${feelsPart}, ${forecast.condition}`)
  }

  const windMax = Math.round(forecast.windMaxMs)
  const windGusts = Math.round(forecast.windGustsMs)
  const windText =
    windGusts > windMax + 2
      ? `Ветер: до ${windMax} м/с (порывы ${windGusts} м/с)`
      : `Ветер: до ${windMax} м/с`
  const extras = [windText]
  if (forecast.uvIndexMax >= 3) {
    extras.push(`УФ ${Math.round(forecast.uvIndexMax)}`)
  }
  lines.push(extras.join(' · '))

  return lines.join('\n')
}

export function composeWeatherMessage(
  header: string,
  remark: string | null,
  extended: boolean,
): string {
  if (!remark) return header
  return `${header}${extended ? '\n\n' : '\n'}${remark}`
}

export function pickDailyFocus(
  forecast: WeatherDailyForecast,
  holidays: string[],
  localDate: string,
  userId: string,
): WeatherMessageFocus {
  const range = getDaytimeRange(forecast)
  const tempSwing = range.tempMax - range.tempMin
  const harshWeather =
    forecast.windGustsMs >= 12 ||
    forecast.precipitationProbability >= 60 ||
    forecast.rainMm >= 3 ||
    forecast.snowCm >= 2 ||
    range.feelsLikeMin <= -12 ||
    range.feelsLikeMax >= 29 ||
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
  localDate: string
  forecast: WeatherDailyForecast
  holidays: string[]
  focus: WeatherMessageFocus
}): LlmMessage[] {
  const range = getDaytimeRange(params.forecast)
  const payload = {
    date: params.localDate,
    weekday: getWeekdayName(params.localDate),
    focus: params.focus,
    weather: {
      condition: params.forecast.condition,
      tempMin: Math.round(range.tempMin),
      tempMax: Math.round(range.tempMax),
      feelsLikeMin: Math.round(range.feelsLikeMin),
      feelsLikeMax: Math.round(range.feelsLikeMax),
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
        'Сократи комментарий к погоде на русском строго до 130 символов, сохранив суть и юмор. Не добавляй город и градусы. Верни только готовый текст без пояснений и кавычек.',
    },
    { role: 'user', content: draft },
  ]
}

export function sanitizeLlmWeatherText(raw: string): string {
  return raw
    .replace(/^["«']+|["»']+$/g, '')
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/\bwww\.\S+/gi, '')
    .replace(/(^|\s)@[a-zA-Z0-9_]{2,}\b/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}
