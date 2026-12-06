/**
 * Минимальный набор слов для локальной разработки и E2E-тестов.
 *
 * В продакшене словарь живёт напрямую в PostgreSQL (`wordle_words`), поэтому
 * при непустой таблице этот список не используется.
 */
export const DEV_WORDLE_WORDS: readonly { word: string; isAnswer: boolean }[] = [
  { word: 'слово', isAnswer: true },
  { word: 'кокос', isAnswer: true },
  { word: 'ежики', isAnswer: true },
  { word: 'птица', isAnswer: true },
  { word: 'зебра', isAnswer: true },
  { word: 'манго', isAnswer: true },
  { word: 'арбуз', isAnswer: true },
  { word: 'берег', isAnswer: true },
  { word: 'ветер', isAnswer: true },
  { word: 'город', isAnswer: true },
  { word: 'дождь', isAnswer: true },
  { word: 'искра', isAnswer: true },
  { word: 'книга', isAnswer: true },
  { word: 'лимон', isAnswer: true },
  { word: 'мороз', isAnswer: true },
  { word: 'океан', isAnswer: true },
  { word: 'парус', isAnswer: true },
  { word: 'радио', isAnswer: true },
  { word: 'сахар', isAnswer: true },
  { word: 'туман', isAnswer: true },
  { word: 'фокус', isAnswer: true },
  { word: 'холод', isAnswer: true },
  { word: 'цифра', isAnswer: true },
  { word: 'школа', isAnswer: true },
  { word: 'якорь', isAnswer: true },
]
