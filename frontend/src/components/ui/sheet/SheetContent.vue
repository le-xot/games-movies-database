<script setup lang="ts">
import { X } from '@lucide/vue'
import { reactiveOmit } from '@vueuse/core'
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  useForwardPropsEmits,
} from 'reka-ui'
import { cn } from '@/lib/utils'
import type { DialogContentEmits, DialogContentProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'

interface SheetContentProps extends DialogContentProps {
  side?: 'top' | 'bottom' | 'left' | 'right'
  class?: HTMLAttributes['class']
}

const props = withDefaults(defineProps<SheetContentProps>(), {
  side: 'right',
})
const emits = defineEmits<DialogContentEmits>()

const delegatedProps = reactiveOmit(props, 'class', 'side')

const forwarded = useForwardPropsEmits(delegatedProps, emits)

const sideClasses: Record<NonNullable<SheetContentProps['side']>, string> = {
  top: 'inset-x-0 top-0 border-b',
  bottom: 'inset-x-0 bottom-0 border-t',
  left: 'inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm',
  right: 'inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm',
}
</script>

<template>
  <DialogPortal>
    <DialogOverlay class="sheet-overlay fixed inset-0 z-50 bg-black/80" />
    <DialogContent
      v-bind="{ ...forwarded, 'aria-describedby': undefined }"
      :data-side="props.side"
      :class="
        cn(
          'sheet-content fixed z-50 gap-4 bg-background p-6 shadow-lg',
          sideClasses[props.side],
          props.class,
        )
      "
    >
      <slot />

      <DialogClose
        class="absolute right-4 top-4 cursor-pointer rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-secondary"
      >
        <X class="h-4 w-4" />
        <span class="sr-only">Close</span>
      </DialogClose>
    </DialogContent>
  </DialogPortal>
</template>

<style>
.sheet-overlay {
  will-change: opacity;
}

.sheet-overlay[data-state='open'] {
  animation: sheet-fade-in 200ms ease-out both;
}

.sheet-overlay[data-state='closed'] {
  animation: sheet-fade-out 160ms ease-in both;
}

.sheet-content {
  will-change: transform;
}

.sheet-content[data-side='left'][data-state='open'] {
  animation: sheet-in-left 240ms cubic-bezier(0.32, 0.72, 0, 1) both;
}
.sheet-content[data-side='left'][data-state='closed'] {
  animation: sheet-out-left 180ms cubic-bezier(0.4, 0, 1, 1) both;
}

.sheet-content[data-side='right'][data-state='open'] {
  animation: sheet-in-right 240ms cubic-bezier(0.32, 0.72, 0, 1) both;
}
.sheet-content[data-side='right'][data-state='closed'] {
  animation: sheet-out-right 180ms cubic-bezier(0.4, 0, 1, 1) both;
}

.sheet-content[data-side='top'][data-state='open'] {
  animation: sheet-in-top 240ms cubic-bezier(0.32, 0.72, 0, 1) both;
}
.sheet-content[data-side='top'][data-state='closed'] {
  animation: sheet-out-top 180ms cubic-bezier(0.4, 0, 1, 1) both;
}

.sheet-content[data-side='bottom'][data-state='open'] {
  animation: sheet-in-bottom 240ms cubic-bezier(0.32, 0.72, 0, 1) both;
}
.sheet-content[data-side='bottom'][data-state='closed'] {
  animation: sheet-out-bottom 180ms cubic-bezier(0.4, 0, 1, 1) both;
}

@keyframes sheet-fade-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes sheet-fade-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

@keyframes sheet-in-left {
  from {
    transform: translate3d(-100%, 0, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}

@keyframes sheet-out-left {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(-100%, 0, 0);
  }
}

@keyframes sheet-in-right {
  from {
    transform: translate3d(100%, 0, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}

@keyframes sheet-out-right {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(100%, 0, 0);
  }
}

@keyframes sheet-in-top {
  from {
    transform: translate3d(0, -100%, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}

@keyframes sheet-out-top {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(0, -100%, 0);
  }
}

@keyframes sheet-in-bottom {
  from {
    transform: translate3d(0, 100%, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}

@keyframes sheet-out-bottom {
  from {
    transform: translate3d(0, 0, 0);
  }
  to {
    transform: translate3d(0, 100%, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .sheet-overlay,
  .sheet-content {
    animation: none !important;
  }
}
</style>
