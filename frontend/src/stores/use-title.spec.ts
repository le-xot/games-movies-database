import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { createPinia, setActivePinia } from 'pinia'
import { APP_TITLE_SUFFIX, formatTitle, useTitle } from '@/stores/use-title'

describe('formatTitle', () => {
  it('добавляет суффикс по умолчанию', () => {
    expect(formatTitle('Игры')).toBe(`Игры ${APP_TITLE_SUFFIX}`)
  })

  it('не добавляет суффикс, если заголовок уже полный', () => {
    expect(formatTitle('Лешот — сайт Лешота', { suffix: false })).toBe('Лешот — сайт Лешота')
  })

  it('добавляет суффикс при suffix: true', () => {
    expect(formatTitle('Советы', { suffix: true })).toBe(`Советы ${APP_TITLE_SUFFIX}`)
  })
})

describe('useTitle', () => {
  const originalDocument = globalThis.document

  beforeEach(() => {
    setActivePinia(createPinia())
    ;(globalThis as { document: { title: string } }).document = { title: '' }
  })

  afterEach(() => {
    ;(globalThis as { document: Document }).document = originalDocument
  })

  it('обновляет document.title через setTitle с суффиксом и без', () => {
    const titleStore = useTitle()

    titleStore.setTitle('Мои оценки')
    expect(document.title).toBe(`Мои оценки ${APP_TITLE_SUFFIX}`)

    titleStore.setTitle('Оценки alex', { suffix: false })
    expect(document.title).toBe('Оценки alex')
  })
})
