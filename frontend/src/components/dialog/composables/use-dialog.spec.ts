import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { createPinia, setActivePinia } from 'pinia'
import { useDialog } from '@/components/dialog/composables/use-dialog'

let errorSpy: ReturnType<typeof spyOn>

beforeEach(() => {
  setActivePinia(createPinia())
  errorSpy = spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  errorSpy.mockRestore()
})

describe('useDialog', () => {
  it('catches synchronous throws from onSubmit without propagating', async () => {
    const dialog = useDialog()
    const boom = new Error('sync submit failure')

    dialog.openDialog({
      title: 'Confirm',
      onSubmit: () => {
        throw boom
      },
    })

    expect(() => dialog.submitDialog()).not.toThrow()
    expect(dialog.isOpen).toBe(false)
    expect(dialog.dialogState).toBeNull()

    await Promise.resolve()
    expect(errorSpy).toHaveBeenCalledWith('Dialog submit failed:', boom)
  })

  it('catches async rejections from onSubmit', async () => {
    const dialog = useDialog()
    const boom = new Error('async submit failure')

    dialog.openDialog({
      title: 'Confirm async',
      onSubmit: async () => {
        await Promise.resolve()
        throw boom
      },
    })

    dialog.submitDialog('payload')
    expect(dialog.isOpen).toBe(false)
    expect(dialog.dialogState).toBeNull()

    await Bun.sleep(0)
    expect(errorSpy).toHaveBeenCalledWith('Dialog submit failed:', boom)
  })

  it('preserves a chained dialog opened inside onSubmit', () => {
    const dialog = useDialog()

    dialog.openDialog({
      title: 'Step 1',
      onSubmit: () => {
        dialog.openDialog({
          title: 'Step 2',
          onSubmit: () => {},
        })
      },
    })

    dialog.submitDialog()
    expect(dialog.isOpen).toBe(true)
    expect(dialog.dialogState?.title).toBe('Step 2')
  })
})
