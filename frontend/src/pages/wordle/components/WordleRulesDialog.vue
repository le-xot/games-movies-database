<script setup lang="ts">
import { HelpCircle } from '@lucide/vue'
import { ref } from 'vue'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { WordleLetterState } from '@/lib/api'
import { LETTER_STATE_CLASS } from '@/pages/wordle/constants/wordle-constants'

const isOpen = ref(false)
</script>

<template>
  <Popover v-model:open="isOpen">
    <PopoverTrigger as-child>
      <Button
        variant="ghost"
        size="icon"
        class="text-muted-foreground hover:text-foreground size-10 hover:bg-white/[0.06] sm:size-8"
        aria-label="Правила игры"
      >
        <HelpCircle class="size-4" aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    <PopoverContent
      align="end"
      :side-offset="8"
      data-slot="popover-content"
      class="bg-popover w-72 rounded-lg border border-white/[0.1] p-4 shadow-md"
    >
      <div class="text-muted-foreground flex flex-col gap-3 text-xs leading-relaxed">
        <p class="text-foreground text-sm font-semibold">Как играть</p>
        <p>Угадай слово из 5 русских букв за 6 попыток. Буква «ё» считается за «е».</p>
        <div class="flex flex-col gap-2">
          <div class="flex items-center gap-2.5">
            <span
              class="flex size-6 shrink-0 items-center justify-center border font-mono text-xs font-bold"
              :class="LETTER_STATE_CLASS[WordleLetterState.CORRECT]"
            >
              Б
            </span>
            <span>Буква есть и стоит на своём месте</span>
          </div>
          <div class="flex items-center gap-2.5">
            <span
              class="flex size-6 shrink-0 items-center justify-center border font-mono text-xs font-bold"
              :class="LETTER_STATE_CLASS[WordleLetterState.PRESENT]"
            >
              А
            </span>
            <span>Буква есть в слове, но в другой клетке</span>
          </div>
          <div class="flex items-center gap-2.5">
            <span
              class="flex size-6 shrink-0 items-center justify-center border font-mono text-xs font-bold"
              :class="LETTER_STATE_CLASS[WordleLetterState.ABSENT]"
            >
              К
            </span>
            <span>Этой буквы в слове нет</span>
          </div>
        </div>
        <div class="flex flex-col gap-1.5 border-t border-white/[0.08] pt-2.5 text-[0.6875rem]">
          <p>
            Серые буквы в активной строке — подсказки на уже угаданных позициях, их нужно ввести
            вручную.
          </p>
          <p>
            Буквы можно перетаскивать с клавиатуры, менять местами в строке или выкидывать за край
            поля.
          </p>
        </div>
      </div>
    </PopoverContent>
  </Popover>
</template>
