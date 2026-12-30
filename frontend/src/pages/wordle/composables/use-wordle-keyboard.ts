import { onMounted, onUnmounted } from 'vue'
import { KEYBOARD_CODE_MAP } from '@/pages/wordle/constants/wordle-constants'

export interface WordleKeyboardHandlers {
  onLetter: (letter: string) => void
  onEnter: () => void
  onBackspace: () => void
}

interface EditableTargetLike {
  tagName?: string
  isContentEditable?: boolean
  closest?: (selector: string) => Element | null
}

/** Глобальные клавиши вордли не должны перехватываться, пока пользователь печатает в поле ввода. */
export function isEditableTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false

  const element = target as EditableTargetLike
  return (
    element.tagName === 'INPUT' ||
    element.tagName === 'TEXTAREA' ||
    element.isContentEditable === true
  )
}

/**
 * Не перехватываем `Enter`, когда фокус на обычной кнопке/вкладке/ссылке UI
 * (кроме клавиш самой экранной клавиатуры — после клика мышкой по букве
 * физический Enter всё равно должен отправлять слово).
 */
export function isNonKeyboardInteractiveTarget(target: unknown): boolean {
  if (typeof target !== 'object' || target === null) return false
  const element = target as EditableTargetLike
  if (typeof element.closest !== 'function') return false
  if (element.closest('[aria-label="Клавиатура"]')) return false
  return Boolean(
    element.closest('button, a, [role="tab"], [role="button"], [role="switch"], [role="menuitem"]'),
  )
}

export interface OverlayQueryRoot {
  querySelector: (selector: string) => Element | null
}

export const BLOCKING_OVERLAY_SELECTOR =
  '[role="dialog"]:not([data-state="closed"]):not([data-wordle-nonblocking]):not(dialog:not([open])), [role="alertdialog"]:not([data-state="closed"]):not(dialog:not([open]))'

export function hasOpenOverlay(
  root: OverlayQueryRoot | undefined = typeof document !== 'undefined' ? document : undefined,
): boolean {
  return Boolean(root?.querySelector(BLOCKING_OVERLAY_SELECTOR))
}

export function resolveWordleLetter(event: Pick<KeyboardEvent, 'key' | 'code'>): string | null {
  const key = event.key.toLowerCase()
  if (/^[а-яё]$/.test(key)) return key

  return KEYBOARD_CODE_MAP[event.code] ?? null
}

export function useWordleKeyboard(handlers: WordleKeyboardHandlers) {
  function handleKeydown(event: KeyboardEvent) {
    if (isEditableTarget(event.target)) return
    if (hasOpenOverlay()) return
    if (event.ctrlKey || event.metaKey || event.altKey) return

    if (event.key === 'Enter') {
      if (isNonKeyboardInteractiveTarget(event.target)) return
      event.preventDefault()
      handlers.onEnter()
      return
    }

    if (event.key === 'Backspace') {
      event.preventDefault()
      handlers.onBackspace()
      return
    }

    const letter = resolveWordleLetter(event)
    if (letter) handlers.onLetter(letter)
  }

  onMounted(() => window.addEventListener('keydown', handleKeydown))
  onUnmounted(() => window.removeEventListener('keydown', handleKeydown))
}
