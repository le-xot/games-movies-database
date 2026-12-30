<script setup lang="ts">
import { computed, nextTick, ref, toRefs, useId, watch } from 'vue'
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

const idPrefix = useId()
const activeTab = ref<WordleRailTab>(props.modelValue)
const tabRefs = ref<Partial<Record<WordleRailTab, HTMLButtonElement | null>>>({})

const availableTabs = computed<WordleRailTab[]>(() =>
  isGuest.value ? ['today', 'leaders'] : ['today', 'stats', 'leaders'],
)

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

function tabId(tab: WordleRailTab): string {
  return `${idPrefix}-tab-${tab}`
}

function panelId(tab: WordleRailTab): string {
  return `${idPrefix}-panel-${tab}`
}

function setTabRef(tab: WordleRailTab, el: unknown) {
  tabRefs.value[tab] = el instanceof HTMLButtonElement ? el : null
}

function onTablistKeydown(event: KeyboardEvent) {
  const tabs = availableTabs.value
  const currentIndex = tabs.indexOf(activeTab.value)
  if (currentIndex === -1) return

  let nextIndex: number | null = null
  if (event.key === 'ArrowRight') {
    nextIndex = (currentIndex + 1) % tabs.length
  } else if (event.key === 'ArrowLeft') {
    nextIndex = (currentIndex - 1 + tabs.length) % tabs.length
  } else if (event.key === 'Home') {
    nextIndex = 0
  } else if (event.key === 'End') {
    nextIndex = tabs.length - 1
  }
  if (nextIndex === null) return

  const nextTab = tabs[nextIndex]
  if (!nextTab) return
  event.preventDefault()
  setTab(nextTab)
  void nextTick(() => {
    tabRefs.value[nextTab]?.focus()
  })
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
      @keydown="onTablistKeydown"
    >
      <button
        :id="tabId('today')"
        :ref="(el) => setTabRef('today', el)"
        type="button"
        role="tab"
        :aria-controls="panelId('today')"
        :aria-selected="activeTab === 'today'"
        :tabindex="activeTab === 'today' ? 0 : -1"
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
          class="absolute inset-x-0 -bottom-px h-0.5 bg-violet-400"
        />
      </button>

      <button
        v-if="!isGuest"
        :id="tabId('stats')"
        :ref="(el) => setTabRef('stats', el)"
        type="button"
        role="tab"
        :aria-controls="panelId('stats')"
        :aria-selected="activeTab === 'stats'"
        :tabindex="activeTab === 'stats' ? 0 : -1"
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
          class="absolute inset-x-0 -bottom-px h-0.5 bg-violet-400"
        />
      </button>

      <button
        :id="tabId('leaders')"
        :ref="(el) => setTabRef('leaders', el)"
        type="button"
        role="tab"
        :aria-controls="panelId('leaders')"
        :aria-selected="activeTab === 'leaders'"
        :tabindex="activeTab === 'leaders' ? 0 : -1"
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
          class="absolute inset-x-0 -bottom-px h-0.5 bg-violet-400"
        />
      </button>
    </div>

    <WordleTodayPanel
      v-if="activeTab === 'today'"
      :id="panelId('today')"
      :aria-labelledby="tabId('today')"
      :preview-mode="previewMode"
    />
    <WordleStatsPanel
      v-else-if="activeTab === 'stats' && !isGuest"
      :id="panelId('stats')"
      :aria-labelledby="tabId('stats')"
    />
    <WordleLeaderboardPanel v-else :id="panelId('leaders')" :aria-labelledby="tabId('leaders')" />
  </div>
</template>
