<script setup lang="ts">
import { computed, ref, toRefs, watch } from 'vue'
import WordleLeaderboardPanel from '@/pages/wordle/components/WordleLeaderboardPanel.vue'
import WordleStatsPanel from '@/pages/wordle/components/WordleStatsPanel.vue'
import WordleTodayPanel from '@/pages/wordle/components/WordleTodayPanel.vue'
import { useWordle } from '@/pages/wordle/composables/use-wordle'
import { computeDailySummary } from '@/pages/wordle/constants/wordle-constants'
import type { WordleRailTab } from '@/pages/wordle/constants/wordle-constants'

const props = withDefaults(
  defineProps<{
    modelValue?: WordleRailTab
    previewMode?: 'popover' | 'inline'
    inSheet?: boolean
  }>(),
  {
    modelValue: 'today',
    previewMode: 'popover',
    inSheet: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [tab: WordleRailTab]
}>()

const wordle = useWordle()
const { isGuest, leaderboard } = toRefs(wordle)

const activeTab = ref<WordleRailTab>(props.modelValue)

watch(
  () => props.modelValue,
  (next) => {
    activeTab.value = next
  },
)

watch(isGuest, (guest) => {
  if (guest && activeTab.value === 'stats') {
    setTab('today')
  }
})

function setTab(tab: WordleRailTab) {
  activeTab.value = tab
  emit('update:modelValue', tab)
}

const dailySummary = computed(() => computeDailySummary(leaderboard.value?.today?.entries ?? []))
</script>

<template>
  <div
    class="flex min-h-0 flex-col"
    :class="inSheet ? 'max-h-[75dvh]' : 'h-full border-l border-white/[0.08] bg-white/[0.01]'"
  >
    <!-- Тонкие текстовые вкладки без коробок -->
    <div
      role="tablist"
      aria-label="Сводка Вордли"
      class="flex h-11 shrink-0 items-center gap-5 border-b border-white/[0.08] pl-5"
      :class="inSheet ? 'pr-12' : 'pr-5'"
    >
      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'today'"
        class="focus-visible:ring-ring relative flex h-full cursor-pointer items-center gap-1.5 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
        :class="
          activeTab === 'today'
            ? 'text-foreground font-semibold'
            : 'text-muted-foreground hover:text-foreground/80 font-medium'
        "
        @click="setTab('today')"
      >
        <span>Сегодня</span>
        <span class="text-muted-foreground font-mono text-[0.6875rem] tabular-nums">
          {{ dailySummary.total }}
        </span>
        <span
          v-if="activeTab === 'today'"
          class="bg-foreground absolute inset-x-0 -bottom-px h-0.5"
        />
      </button>

      <button
        v-if="!isGuest"
        type="button"
        role="tab"
        :aria-selected="activeTab === 'stats'"
        class="focus-visible:ring-ring relative flex h-full cursor-pointer items-center text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
        :class="
          activeTab === 'stats'
            ? 'text-foreground font-semibold'
            : 'text-muted-foreground hover:text-foreground/80 font-medium'
        "
        @click="setTab('stats')"
      >
        <span>Статистика</span>
        <span
          v-if="activeTab === 'stats'"
          class="bg-foreground absolute inset-x-0 -bottom-px h-0.5"
        />
      </button>

      <button
        type="button"
        role="tab"
        :aria-selected="activeTab === 'leaders'"
        class="focus-visible:ring-ring relative flex h-full cursor-pointer items-center text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
        :class="
          activeTab === 'leaders'
            ? 'text-foreground font-semibold'
            : 'text-muted-foreground hover:text-foreground/80 font-medium'
        "
        @click="setTab('leaders')"
      >
        <span>Лидеры</span>
        <span
          v-if="activeTab === 'leaders'"
          class="bg-foreground absolute inset-x-0 -bottom-px h-0.5"
        />
      </button>
    </div>

    <WordleTodayPanel v-if="activeTab === 'today'" :preview-mode="previewMode" />
    <WordleStatsPanel v-else-if="activeTab === 'stats' && !isGuest" />
    <WordleLeaderboardPanel v-else />
  </div>
</template>
