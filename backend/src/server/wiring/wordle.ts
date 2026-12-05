import type { GatewayDeps } from '@backend/gateway'
import type { WordleNotificationService } from '@backend/modules/wordle/wordle-notification.service'
import type { WordlePracticeService } from '@backend/modules/wordle/wordle-practice.service'
import type { WordleService } from '@backend/modules/wordle/wordle.service'

export interface WordleServices {
  wordle: WordleService
  wordlePractice: WordlePracticeService
  wordleNotifications: WordleNotificationService
}

/** Порты Wordle: ежедневный режим, тренировка и уведомления. */
export function wordlePorts({
  wordle,
  wordlePractice,
  wordleNotifications,
}: WordleServices): Pick<GatewayDeps, 'wordle' | 'wordleNotifications'> {
  return {
    wordle: {
      getState: (userId) => wordle.getState(userId),
      makeGuess: (userId, word) => wordle.makeGuess(userId, word),
      getStats: (userId) => wordle.getStats(userId),
      getLeaderboard: () => wordle.getLeaderboard(),
      getPracticeState: (sessionId) => wordlePractice.getState(sessionId),
      startPractice: (sessionId) => wordlePractice.start(sessionId),
      makePracticeGuess: (sessionId, word) => wordlePractice.makeGuess(sessionId, word),
      giveUpPractice: (sessionId) => wordlePractice.giveUp(sessionId),
    },
    wordleNotifications: {
      getStatus: (userId) => wordleNotifications.getStatus(userId),
      updateSettings: (userId, input) =>
        wordleNotifications.updateSettings(userId, {
          ...(input.morningEnabled !== undefined ? { morningEnabled: input.morningEnabled } : {}),
          ...(input.eveningEnabled !== undefined ? { eveningEnabled: input.eveningEnabled } : {}),
          ...(input.morningTime !== undefined ? { morningTime: input.morningTime } : {}),
          ...(input.eveningTime !== undefined ? { eveningTime: input.eveningTime } : {}),
        }),
      createLink: (userId) => wordleNotifications.createLink(userId),
      disconnect: (userId) => wordleNotifications.disconnect(userId),
    },
  }
}
