<script setup lang="ts">
import { useId } from 'vue'
import { Switch } from '@/components/ui/switch'
import { MATCH_MAX_MISSING } from '@/pages/cocktails/composables/use-cocktail-match'
import { pluralRu } from '@/utils/plural-ru'

const INGREDIENT_FORMS = ['ингредиента', 'ингредиентов', 'ингредиентов'] as const

const STRICT_EXTRAS_HINT = 'Считать необязательные добавки (цедра, биттер, мята) обязательными'
/** Поиск по справочнику идёт мимо этих фильтров, поэтому во время поиска они гаснут. */
const DISABLED_HINT = 'Во время поиска фильтры докупки и допов не применяются'

const STEPS = Array.from({ length: MATCH_MAX_MISSING + 1 }, (_, index) => index)

const disabledNoteId = useId()
const extrasHintId = useId()

function stepLabel(step: number): string {
  return step === 0 ? 'нет' : `+${step}`
}

function stepAriaLabel(step: number): string {
  if (step === 0) return 'нет — только полные совпадения'
  return `+${step} — докупить до ${step} ${pluralRu(step, INGREDIENT_FORMS)}`
}

defineProps<{
  modelValue: number
  strictExtras: boolean
  /** Во время поиска фильтры не применяются: показываем их погашенными. */
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: number]
  'update:strictExtras': [value: boolean]
}>()
</script>

<template>
  <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
    <span :id="disabledNoteId" class="sr-only">{{ DISABLED_HINT }}</span>
    <span :id="extrasHintId" class="sr-only">{{ STRICT_EXTRAS_HINT }}</span>

    <div class="flex items-center gap-2 transition-opacity" :class="disabled && 'opacity-50'">
      <span class="text-muted-foreground text-xs">Докупка</span>
      <div
        class="inline-flex h-9 items-center rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5"
        role="group"
        aria-label="Докупка ингредиентов"
        :title="disabled ? DISABLED_HINT : undefined"
      >
        <button
          v-for="step in STEPS"
          :key="step"
          type="button"
          class="focus-visible:ring-ring inline-flex h-full min-w-10 items-center justify-center rounded-md px-2.5 text-xs font-medium tabular-nums transition-colors focus-visible:ring-2 focus-visible:outline-none"
          :class="[
            disabled ? 'cursor-not-allowed' : 'cursor-pointer',
            modelValue === step
              ? 'text-foreground bg-amber-500/15 ring-1 ring-amber-500/30 ring-inset'
              : 'text-muted-foreground hover:text-foreground',
          ]"
          :aria-pressed="modelValue === step"
          :disabled="disabled"
          :title="disabled ? DISABLED_HINT : stepAriaLabel(step)"
          :aria-label="stepAriaLabel(step)"
          :aria-describedby="disabled ? disabledNoteId : undefined"
          @click="emit('update:modelValue', step)"
        >
          {{ stepLabel(step) }}
        </button>
      </div>
    </div>

    <label
      class="inline-flex min-h-9 items-center gap-2 transition-opacity select-none"
      :class="[disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer']"
      :title="disabled ? DISABLED_HINT : STRICT_EXTRAS_HINT"
    >
      <Switch
        :model-value="strictExtras"
        :disabled="disabled"
        aria-label="Строго с допами"
        :aria-describedby="disabled ? `${extrasHintId} ${disabledNoteId}` : extrasHintId"
        class="data-[state=checked]:bg-amber-400"
        @update:model-value="emit('update:strictExtras', $event)"
      />
      <span class="text-muted-foreground text-xs">Строго с допами</span>
    </label>
  </div>
</template>
