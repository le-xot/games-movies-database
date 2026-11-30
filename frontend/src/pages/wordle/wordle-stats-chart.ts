import { pluralRu } from '@/utils/plural-ru'

export interface DistributionDatum {
  attempts: number
  count: number
}

/**
 * После f5/unovis#708 Unovis биндит на каждый бар обёртку `{ datum, index, stackIndex, ... }`
 * и отдаёт её в триггер подсказки как есть, поэтому исходная строка лежит в `datum`.
 */
export interface DistributionBarRecord {
  datum: DistributionDatum
}

const ATTEMPT_FORMS = ['попытка', 'попытки', 'попыток'] as const

/** Подсказка столбца распределения: номер попытки и сколько партий им выиграно. */
export function distributionTooltip(record: DistributionBarRecord): string {
  const { attempts, count } = record.datum
  return `<div>${attempts} ${pluralRu(attempts, ATTEMPT_FORMS)}: <b>${count}</b></div>`
}
