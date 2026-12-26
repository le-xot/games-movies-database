<script lang="ts" setup>
import { Cpu, Gamepad2, Monitor, ShieldCheck } from '@lucide/vue'
import { useClipboard } from '@vueuse/core'
import { computed } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import { hardware } from '@/pages/pc/constants/parts-links'
import { ROUTER_PATHS } from '@/router/router-paths'

const router = useRouter()

/** Внутренний предыдущий маршрут Vue Router (`history.state.back`), если пришли не с главной. */
const rawBack = typeof window !== 'undefined' ? window.history.state?.back : null
const canGoBack = typeof rawBack === 'string' && rawBack.length > 0 && rawBack !== ROUTER_PATHS.home

function goBack() {
  router.back()
}

const softwareParts = hardware['Софт']
const systemParts = hardware.Железки
const monitorParts = hardware.Мониторы
const deviceParts = hardware.Девайсы

const gadgetParts = deviceParts.filter((part) => /Pixel|Switch|8BitDo/i.test(part.name))
const workspaceParts = [
  ...monitorParts,
  ...deviceParts.filter((part) => !/Pixel|Switch|8BitDo/i.test(part.name)),
]

const categoryCards = computed(() => [
  {
    name: 'ПК',
    kicker: 'MAIN SETUP',
    icon: Cpu,
    parts: systemParts,
  },
  {
    name: 'Рабочее место',
    kicker: 'DESK SETUP',
    icon: Monitor,
    parts: workspaceParts,
  },
  {
    name: 'Гаджеты',
    kicker: 'PORTABLE',
    icon: Gamepad2,
    parts: gadgetParts,
  },
  {
    name: 'Софт',
    kicker: 'SOFTWARE',
    icon: ShieldCheck,
    parts: softwareParts,
  },
])

const { copy, isSupported } = useClipboard({ legacy: true })

async function copyText(text: string) {
  if (!isSupported.value) {
    toast.error('Не удалось скопировать', { description: text })
    return
  }

  try {
    await copy(text)
    toast('Скопировано', { description: text })
  } catch {
    toast.error('Не удалось скопировать', { description: text })
  }
}
</script>

<template>
  <div class="bg-background text-foreground min-h-screen font-mono">
    <div
      class="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-4 sm:gap-8 sm:px-6 sm:py-6 lg:px-8"
    >
      <button
        v-if="canGoBack"
        type="button"
        class="text-muted-foreground hover:text-foreground inline-flex w-fit cursor-pointer items-center gap-2 text-sm transition-colors"
        @click="goBack"
      >
        <span class="text-primary">←</span>
        Назад
      </button>
      <RouterLink
        v-else
        :to="ROUTER_PATHS.home"
        class="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-2 text-sm transition-colors"
      >
        <span class="text-primary">←</span>
        На главную
      </RouterLink>

      <header class="text-2xl font-semibold tracking-tight sm:text-5xl">
        <span class="text-muted-foreground">~/$</span> setup
      </header>

      <section class="grid gap-4 sm:gap-6 md:grid-cols-2">
        <article
          v-for="card in categoryCards"
          :key="card.name"
          class="border-border/50 bg-muted/30 flex flex-col rounded-md border"
        >
          <div class="border-border/50 border-b px-3 py-3 sm:px-5 sm:py-4">
            <div class="flex items-baseline gap-3">
              <span class="text-primary text-lg font-semibold sm:text-xl"
                >&gt; {{ card.name }}_</span
              >
              <span class="text-muted-foreground text-xs tracking-widest uppercase sm:text-sm">
                {{ card.kicker }}
              </span>
            </div>
          </div>

          <div class="px-2 py-2 sm:px-3 sm:py-3">
            <button
              v-for="(part, index) in card.parts"
              :key="part.name"
              type="button"
              class="group hover:bg-accent/30 focus-visible:ring-ring flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none sm:gap-3 sm:px-3 sm:py-2 sm:text-base"
              :aria-label="`Скопировать ${part.name}`"
              @click="copyText(part.name)"
            >
              <span class="text-muted-foreground hidden w-7 shrink-0 text-center text-lg sm:inline">
                {{ index === card.parts.length - 1 ? '└──' : '├──' }}
              </span>
              <component
                :is="typeof part.icon === 'string' ? 'img' : part.icon"
                :src="typeof part.icon === 'string' ? part.icon : undefined"
                class="text-muted-foreground size-4 shrink-0 sm:size-5"
              />
              <span class="truncate">{{ part.name }}</span>
            </button>
          </div>
        </article>
      </section>
    </div>
  </div>
</template>
