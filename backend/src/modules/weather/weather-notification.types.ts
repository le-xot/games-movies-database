export interface WeatherCity {
  id: number
  name: string
  region: string | null
  country: string | null
  latitude: number
  longitude: number
  timezone: string
  utcOffset: string
  population: number
}

export interface WeatherDaypartForecast {
  temp: number
  feelsLike: number
  precipitationProbability: number
  condition: string
}

export interface WeatherDailyForecast {
  date: string
  timezone: string
  tempMin: number
  tempMax: number
  feelsLikeMin: number
  feelsLikeMax: number
  condition: string
  precipitationProbability: number
  rainMm: number
  snowCm: number
  windMaxMs: number
  windGustsMs: number
  uvIndexMax: number
  morning: WeatherDaypartForecast | null
  afternoon: WeatherDaypartForecast | null
  evening: WeatherDaypartForecast | null
}

export interface WeatherNotificationStatus {
  available: boolean
  connected: boolean
  telegramUsername: string | null
  enabled: boolean
  extended: boolean
  cityId: number | null
  cityName: string | null
  region: string | null
  timezone: string | null
  utcOffset: string | null
  sendTime: string
}

export interface WeatherNotificationUpdate {
  enabled?: boolean | undefined
  extended?: boolean | undefined
  cityId?: number | undefined
  sendTime?: string | undefined
}

export type WeatherPreviewFocus = 'clothing' | 'holiday' | 'joke'

export interface WeatherPreviewInput {
  city?: string | undefined
  cityId?: number | undefined
  date?: string | undefined
  focus?: WeatherPreviewFocus | undefined
  extended?: boolean | undefined
  send?: boolean | undefined
}

export interface WeatherPreviewResult {
  city: string
  date: string
  focus: WeatherPreviewFocus
  extended: boolean
  text: string
  length: number
  llmUsed: boolean
  holidays: string[]
  sent: boolean
}
