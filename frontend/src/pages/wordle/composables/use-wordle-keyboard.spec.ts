import { describe, expect, it } from 'bun:test'
import {
  isEditableTarget,
  isNonKeyboardInteractiveTarget,
  resolveWordleLetter,
} from './use-wordle-keyboard'

describe('isEditableTarget', () => {
  it('treats inputs as editable', () => {
    expect(isEditableTarget({ tagName: 'INPUT', isContentEditable: false })).toBe(true)
  })

  it('treats textareas as editable', () => {
    expect(isEditableTarget({ tagName: 'TEXTAREA', isContentEditable: false })).toBe(true)
  })

  it('treats contenteditable elements as editable', () => {
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)
  })

  it('keeps regular elements non-editable', () => {
    expect(isEditableTarget({ tagName: 'BODY', isContentEditable: false })).toBe(false)
  })

  it('handles a missing target', () => {
    expect(isEditableTarget(null)).toBe(false)
    expect(isEditableTarget(undefined)).toBe(false)
  })
})

describe('resolveWordleLetter', () => {
  it('accepts cyrillic letters including yo in any case', () => {
    expect(resolveWordleLetter({ key: 'ё', code: 'Backquote' })).toBe('ё')
    expect(resolveWordleLetter({ key: 'Ё', code: 'Backquote' })).toBe('ё')
    expect(resolveWordleLetter({ key: 'А', code: 'KeyF' })).toBe('а')
  })

  it('maps physical Backquote to yo when latin or dead layout is active', () => {
    expect(resolveWordleLetter({ key: '`', code: 'Backquote' })).toBe('ё')
    expect(resolveWordleLetter({ key: '~', code: 'Backquote' })).toBe('ё')
    expect(resolveWordleLetter({ key: 'Dead', code: 'Backquote' })).toBe('ё')
  })

  it('maps physical latin key codes to russian letters', () => {
    expect(resolveWordleLetter({ key: 't', code: 'KeyT' })).toBe('е')
    expect(resolveWordleLetter({ key: 'f', code: 'KeyF' })).toBe('а')
  })

  it('returns null for non-letter keys', () => {
    expect(resolveWordleLetter({ key: ' ', code: 'Space' })).toBeNull()
    expect(resolveWordleLetter({ key: 'Escape', code: 'Escape' })).toBeNull()
  })
})

describe('isNonKeyboardInteractiveTarget', () => {
  it('returns true for buttons and tabs outside the virtual keyboard', () => {
    const uiTab = {
      closest: (selector: string) => (selector.includes('[role="tab"]') ? ({} as Element) : null),
    }
    expect(isNonKeyboardInteractiveTarget(uiTab)).toBe(true)
  })

  it('returns false for keys inside the virtual keyboard', () => {
    const keyboardKey = {
      closest: (selector: string) =>
        selector.includes('[aria-label="Клавиатура"]') || selector.includes('button')
          ? ({} as Element)
          : null,
    }
    expect(isNonKeyboardInteractiveTarget(keyboardKey)).toBe(false)
  })

  it('returns false for body or non-interactive targets', () => {
    const body = { closest: () => null }
    expect(isNonKeyboardInteractiveTarget(body)).toBe(false)
    expect(isNonKeyboardInteractiveTarget(null)).toBe(false)
  })
})
