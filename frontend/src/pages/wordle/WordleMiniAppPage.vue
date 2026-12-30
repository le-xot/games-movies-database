<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { ref } from 'vue'
import { Button } from '@/components/ui/button'
import { prepareTelegramMiniApp } from '@/lib/telegram-webapp'
import WordleLoadingSkeleton from '@/pages/wordle/components/WordleLoadingSkeleton.vue'
import WordlePlay from '@/pages/wordle/components/WordlePlay.vue'
import { ROUTER_PATHS } from '@/router/router-paths'
import { useUser } from '@/stores/use-user'

// Прямой заход без данных Telegram отсекает guard маршрута: сюда попадают
// только открытые из бота, но не прошедшие вход.
const user = useUser()
const { isLoggedIn, isPending } = storeToRefs(user)

const isRetrying = ref(false)

/**
 * Повторный вход после неудачи.
 *
 * `initData` от повтора не портится: Telegram разрешает проверять одну и ту же
 * строку до истечения её срока, так что достаточно ещё раз обменять её на cookie.
 */
async function retry() {
  if (isRetrying.value) return

  isRetrying.value = true
  try {
    await prepareTelegramMiniApp()
    await user.refetchUser()
  } finally {
    isRetrying.value = false
  }
}
</script>

<template>
  <div class="wordle-miniapp">
    <WordlePlay v-if="isLoggedIn" mini-app />

    <WordleLoadingSkeleton v-else-if="isPending" mini-app />

    <div v-else class="wordle-fallback">
      <h1 class="text-base font-semibold">Не удалось подтвердить вход через Telegram</h1>
      <p class="text-muted-foreground text-sm">
        Открой игру из бота — или продолжи на сайте, там всё то же самое.
      </p>
      <div class="flex flex-wrap justify-center gap-2">
        <Button :disabled="isRetrying" @click="retry">
          {{ isRetrying ? 'Проверяю…' : 'Повторить' }}
        </Button>
        <Button variant="secondary" as-child>
          <a :href="ROUTER_PATHS.wordle">Открыть на сайте</a>
        </Button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Mini App сам себе оболочка: ни шапки, ни сайдбара, только доска и клавиатура.
   Отступы учитывают безопасные зоны сверху (Telegram content inset / notch) и снизу. */
.wordle-miniapp {
  display: flex;
  flex-direction: column;
  height: var(--tg-viewport-stable-height, 100dvh);
  padding: calc(8px + var(--tg-content-safe-area-inset-top, env(safe-area-inset-top, 0px))) 10px
    calc(8px + env(safe-area-inset-bottom));
}

.wordle-fallback {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
}
</style>
