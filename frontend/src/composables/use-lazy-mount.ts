import { ref, watch } from 'vue'
import type { Ref } from 'vue'

/**
 * Защёлка для ленивых модалок: не загружает async-компонент до первого открытия,
 * а после оставляет его смонтированным, чтобы отрабатывали анимации закрытия.
 */
export function useLazyMount(isOpen: () => boolean): Readonly<Ref<boolean>> {
  const mounted = ref(isOpen())
  if (mounted.value) return mounted

  const stop = watch(isOpen, (open) => {
    if (!open) return
    mounted.value = true
    stop()
  })

  return mounted
}
