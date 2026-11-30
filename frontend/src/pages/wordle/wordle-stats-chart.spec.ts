import { describe, expect, it } from 'bun:test'
import { distributionTooltip } from './wordle-stats-chart'

describe('distributionTooltip', () => {
  // f5/unovis#708: в триггер приходит StackedBarDataRecord, а не исходная строка
  it('берёт данные из datum обёртки, которую биндит Unovis', () => {
    expect(distributionTooltip({ datum: { attempts: 4, count: 12 } })).toBe(
      '<div>4 попытки: <b>12</b></div>',
    )
  })

  it('склоняет слово «попытка» под число', () => {
    expect(distributionTooltip({ datum: { attempts: 1, count: 3 } })).toBe(
      '<div>1 попытка: <b>3</b></div>',
    )
    expect(distributionTooltip({ datum: { attempts: 5, count: 7 } })).toBe(
      '<div>5 попыток: <b>7</b></div>',
    )
  })
})
