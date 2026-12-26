import { PiniaColada } from '@pinia/colada'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from '@/app.vue'
import { STORAGE_KEYS, VERSIONED_STORAGE_KEYS } from '@/lib/storage-keys'
import { prepareTelegramMiniApp } from '@/lib/telegram-webapp'
import { router } from '@/router/router'
import { AUTH_BOOT_TIMEOUT_MS, useUser } from '@/stores/use-user'
import '@/assets/index.css'
import 'vue-sonner/style.css'

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0'
/** Сколько держим заставку ради баннера главной. Дольше — показываем страницу без него. */
const HERO_IMAGE_TIMEOUT_MS = 800

const storedVersion = localStorage.getItem(STORAGE_KEYS.appVersion)
if (storedVersion !== APP_VERSION) {
  for (const key of VERSIONED_STORAGE_KEYS) {
    localStorage.removeItem(key)
  }
  localStorage.setItem(STORAGE_KEYS.appVersion, APP_VERSION)
}

function isSameOriginPath(targetPath: string): boolean {
  if (!targetPath.startsWith('/') || targetPath.startsWith('//')) return false
  try {
    return new URL(targetPath, window.location.origin).origin === window.location.origin
  } catch {
    return false
  }
}

function tryReloadOnceForStaleChunk(targetPath: string) {
  if (!isSameOriginPath(targetPath)) return
  try {
    if (sessionStorage.getItem(STORAGE_KEYS.chunkReloadPath) === targetPath) return
    sessionStorage.setItem(STORAGE_KEYS.chunkReloadPath, targetPath)
  } catch {
    return
  }
  window.location.assign(targetPath)
}

function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return /Failed to fetch dynamically imported module|Importing a module script failed|Unable to preload CSS|error loading dynamically imported module/i.test(
    error.message,
  )
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  tryReloadOnceForStaleChunk(window.location.pathname + window.location.search)
})

router.onError((error, to) => {
  if (isChunkLoadError(error)) {
    tryReloadOnceForStaleChunk(to.fullPath)
  }
})

router.afterEach(() => {
  try {
    sessionStorage.removeItem(STORAGE_KEYS.chunkReloadPath)
  } catch {
    // ignore storage restrictions
  }
})

async function bootstrap() {
  const app = createApp(App)
  const pinia = createPinia()

  app.use(pinia)
  app.use(PiniaColada, {
    pinia,
    queryOptions: { staleTime: 30_000, refetchOnMount: true, refetchOnWindowFocus: false },
  })

  // Mini App входит сам: подписанный initData меняется на cookie до первого
  // запроса /me — иначе страница успела бы отрисоваться гостем.
  await prepareTelegramMiniApp()

  // Грузим пользователя параллельно с монтированием; заставка не даёт увидеть гостевой кадр.
  const authReady = useUser(pinia).fetchUser()
  const bootTimeout = new Promise((resolve) => setTimeout(resolve, AUTH_BOOT_TIMEOUT_MS))

  app.use(router)
  // Монтируем сразу: заставка непрозрачная и скрывает ещё не готовый интерфейс,
  // зато палитра, хоткеи и сокет живут с первого кадра.
  app.mount('#app')

  await Promise.race([authReady, bootTimeout])
  await Promise.race([
    router.isReady(),
    new Promise((resolve) => setTimeout(resolve, AUTH_BOOT_TIMEOUT_MS)),
  ])

  // Дефолтный экран — советы: прогреваем данные параллельно с монтированием,
  // чтобы первый кадр страницы был уже с контентом.
  if (router.currentRoute.value.name === 'suggestion') {
    void import('@/pages/suggestion/composables/use-suggestion').then(({ useSuggestion }) => {
      useSuggestion()
    })
  }

  await waitForHeroImage()

  hideBootSplash()
}

/**
 * Баннер главной грузится только после монтирования роута, а заставка к этому моменту
 * уже готова уйти. Ждём декод, чтобы не показать пустую ячейку с alt вместо картинки.
 */
async function waitForHeroImage() {
  if (router.currentRoute.value.name !== 'home') return

  const hero = document.querySelector<HTMLImageElement>('img[data-hero]')
  if (!hero || (hero.complete && hero.naturalWidth > 0)) return

  await Promise.race([
    hero.decode().catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, HERO_IMAGE_TIMEOUT_MS)),
  ])
}

/** Гасит инлайновую заставку из index.html уже поверх смонтированного приложения. */
function hideBootSplash() {
  const splash = document.getElementById('boot-splash')
  if (!splash) return

  // Заставка видна с первого кадра. Держим её минимум 200 мс, чтобы на очень быстрой
  // загрузке она не мигнула одним кадром, и плавно гасим поверх уже отрисованного приложения.
  const minVisible = 200
  const wait = Math.max(0, minVisible - performance.now())

  setTimeout(() => {
    splash.classList.add('boot-splash--hidden')
    setTimeout(() => splash.remove(), 200)
  }, wait)
}

void bootstrap()
