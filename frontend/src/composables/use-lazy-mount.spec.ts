import { describe, expect, it } from 'bun:test'
import { nextTick, ref } from 'vue'
import { useLazyMount } from '@/composables/use-lazy-mount'

describe('useLazyMount', () => {
  it('stays false until first open, then latches true across close', async () => {
    const isOpen = ref(false)
    const mounted = useLazyMount(() => isOpen.value)

    expect(mounted.value).toBe(false)

    isOpen.value = true
    await nextTick()
    expect(mounted.value).toBe(true)

    isOpen.value = false
    await nextTick()
    expect(mounted.value).toBe(true)
  })

  it('starts true when source is already open', () => {
    const isOpen = ref(true)
    const mounted = useLazyMount(() => isOpen.value)

    expect(mounted.value).toBe(true)
  })
})
