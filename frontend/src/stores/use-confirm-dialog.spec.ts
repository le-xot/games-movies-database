import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
import { createPinia, setActivePinia } from 'pinia'
import { useConfirmDialog } from '@/stores/use-confirm-dialog'

let errorSpy: ReturnType<typeof spyOn>

beforeEach(() => {
  setActivePinia(createPinia())
  errorSpy = spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  errorSpy.mockRestore()
})

describe('useConfirmDialog', () => {
  it('stays open and pending until async onConfirm resolves, then closes', async () => {
    const dialog = useConfirmDialog()
    let resolveConfirm!: () => void
    const onConfirm = mock(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve
        }),
    )

    dialog.openConfirm({
      title: 'Удалить?',
      description: 'Это действие нельзя отменить',
      destructive: true,
      onConfirm,
    })

    expect(dialog.isOpen).toBe(true)
    expect(dialog.isPending).toBe(false)

    const pendingPromise = dialog.confirm()

    expect(dialog.isPending).toBe(true)
    expect(dialog.isOpen).toBe(true)
    expect(dialog.dialogState?.title).toBe('Удалить?')
    expect(onConfirm).toHaveBeenCalledTimes(1)

    // Повторный клик во время pending игнорируется.
    await dialog.confirm()
    expect(onConfirm).toHaveBeenCalledTimes(1)

    resolveConfirm()
    await pendingPromise

    expect(dialog.isPending).toBe(false)
    expect(dialog.isOpen).toBe(false)
    // Содержимое остаётся для 200ms анимации закрытия, но повторные вызовы игнорируются.
    expect(dialog.dialogState?.title).toBe('Удалить?')
    expect(dialog.dialogState?.destructive).toBe(true)

    await dialog.confirm()
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('ignores closeConfirm while pending', async () => {
    const dialog = useConfirmDialog()
    const onCancel = mock(() => {})
    let resolveConfirm!: () => void

    dialog.openConfirm({
      title: 'Подтверждение',
      onConfirm: () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve
        }),
      onCancel,
    })

    const pendingPromise = dialog.confirm()
    expect(dialog.isPending).toBe(true)

    dialog.closeConfirm()
    expect(dialog.isOpen).toBe(true)
    expect(dialog.dialogState?.title).toBe('Подтверждение')
    expect(onCancel).not.toHaveBeenCalled()

    resolveConfirm()
    await pendingPromise

    expect(dialog.isPending).toBe(false)
    expect(dialog.isOpen).toBe(false)
    expect(dialog.dialogState?.title).toBe('Подтверждение')

    // После успешного подтверждения closeConfirm не должен дергать onCancel.
    dialog.closeConfirm()
    expect(onCancel).not.toHaveBeenCalled()
  })

  it('stays open and resets isPending when onConfirm rejects asynchronously', async () => {
    const dialog = useConfirmDialog()
    const boom = new Error('network failed')

    dialog.openConfirm({
      title: 'Удалить?',
      onConfirm: async () => {
        await Promise.resolve()
        throw boom
      },
    })

    await dialog.confirm()

    expect(dialog.isPending).toBe(false)
    expect(dialog.isOpen).toBe(true)
    expect(dialog.dialogState?.title).toBe('Удалить?')
    expect(errorSpy).toHaveBeenCalledWith('Confirm dialog action failed:', boom)

    // После ошибки диалог можно закрыть вручную.
    dialog.closeConfirm()
    expect(dialog.isOpen).toBe(false)
    expect(dialog.dialogState?.title).toBe('Удалить?')
  })

  it('stays open and does not propagate when onConfirm throws synchronously', async () => {
    const dialog = useConfirmDialog()
    const boom = new Error('sync failure')

    dialog.openConfirm({
      title: 'Sync action',
      onConfirm: () => {
        throw boom
      },
    })

    await dialog.confirm()

    expect(dialog.isPending).toBe(false)
    expect(dialog.isOpen).toBe(true)
    expect(dialog.dialogState?.title).toBe('Sync action')
    expect(errorSpy).toHaveBeenCalledWith('Confirm dialog action failed:', boom)
  })

  it('invokes onCancel when closed while idle and preserves chained dialogs', async () => {
    const dialog = useConfirmDialog()
    const onCancel = mock(() => {})

    const onConfirm = mock(() => {})

    dialog.openConfirm({
      title: 'Cancelable',
      onConfirm,
      onCancel,
    })

    dialog.closeConfirm()
    expect(dialog.isOpen).toBe(false)
    expect(dialog.dialogState?.title).toBe('Cancelable')
    expect(onCancel).toHaveBeenCalledTimes(1)

    // Повторное закрытие или подтверждение уже закрытого диалога — no-op.
    dialog.closeConfirm()
    await dialog.confirm()
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()

    dialog.openConfirm({
      title: 'Step 1',
      onConfirm: () => {
        dialog.openConfirm({
          title: 'Step 2',
          onConfirm: () => {},
        })
      },
    })

    await dialog.confirm()
    expect(dialog.isOpen).toBe(true)
    expect(dialog.dialogState?.title).toBe('Step 2')
  })

  it('scopes isPending to activeSession when overlapping dialogs open and settle', async () => {
    const dialog = useConfirmDialog()
    let resolveFirst!: () => void
    let resolveSecond!: () => void

    dialog.openConfirm({
      title: 'Session 1',
      onConfirm: () =>
        new Promise<void>((resolve) => {
          resolveFirst = resolve
        }),
    })

    const firstConfirm = dialog.confirm()
    expect(dialog.isOpen).toBe(true)
    expect(dialog.isPending).toBe(true)

    // Открывается второй диалог, пока первый ещё выполняется: состояние pending сбрасывается.
    dialog.openConfirm({
      title: 'Session 2',
      onConfirm: () =>
        new Promise<void>((resolve) => {
          resolveSecond = resolve
        }),
    })

    expect(dialog.isOpen).toBe(true)
    expect(dialog.isPending).toBe(false)
    expect(dialog.dialogState?.title).toBe('Session 2')

    const secondConfirm = dialog.confirm()
    expect(dialog.isPending).toBe(true)

    // Завершение первого промиса не должно закрывать второй диалог и сбрасывать его isPending.
    resolveFirst()
    await firstConfirm

    expect(dialog.isOpen).toBe(true)
    expect(dialog.isPending).toBe(true)
    expect(dialog.dialogState?.title).toBe('Session 2')

    // Завершение второго промиса закрывает диалог и снимает isPending.
    resolveSecond()
    await secondConfirm

    expect(dialog.isOpen).toBe(false)
    expect(dialog.isPending).toBe(false)
  })
})
