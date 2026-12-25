/**
 * Доменные типы уведомлений Wordle. Тело PATCH принимает частичный набор настроек;
 * ответы гейтвея типизированы этими же формами.
 */
export interface WordleNotificationStatus {
  available: boolean
  connected: boolean
  telegramUsername: string | null
  morningEnabled: boolean
  eveningEnabled: boolean
  morningTime: string
  eveningTime: string
}

export interface WordleNotificationUpdate {
  morningEnabled?: boolean | undefined
  eveningEnabled?: boolean | undefined
  morningTime?: string | undefined
  eveningTime?: string | undefined
}
