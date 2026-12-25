/**
 * Погодный снимок для виджета на главной. Форма ответа сохраняется стабильной
 * для фронтенда, данные приходят из Open-Meteo через `OpenMeteoService`.
 */
export interface WeatherMain {
  temp: number
  feels_like: number
  humidity: number
  pressure: number
}

export interface WeatherCondition {
  main: string
  description: string
}

export interface WeatherWind {
  speed: number
}

export interface WeatherClouds {
  all: number
}

export interface WeatherSys {
  sunrise: number
  sunset: number
}

export interface WeatherSnapshot {
  main: WeatherMain
  weather: WeatherCondition[]
  wind: WeatherWind
  visibility: number
  clouds: WeatherClouds
  sys: WeatherSys
  name: string
}
