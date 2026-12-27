import { describe, expect, it, mock } from 'bun:test'
import { PiniaColada } from '@pinia/colada'
import { createPinia, setActivePinia } from 'pinia'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory } from 'vue-router'
import { GENRES } from '@/lib/genre-registry'
import { EXPECTED_ROUTE_NAMES, createAppRouter } from '@/router/router'
import { ROUTE_TABLE } from '@/router/router-paths'
import { useTitle } from '@/stores/use-title'

const build = () => createAppRouter(createMemoryHistory())

function withRouterEnv<T>(run: () => Promise<T>): Promise<T> {
  const realFetch = globalThis.fetch
  const realDocument = (globalThis as { document?: unknown }).document
  const pinia = createPinia()
  const app = createApp({ render: () => h('div') })
  app.use(pinia)
  app.use(PiniaColada)
  setActivePinia(pinia)
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ message: 'Unauthorized' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    })) as unknown as typeof fetch
  ;(globalThis as { document?: { title: string } }).document = { title: '' }

  return app.runWithContext(run).finally(() => {
    globalThis.fetch = realFetch
    if (realDocument === undefined) {
      delete (globalThis as { document?: unknown }).document
    } else {
      ;(globalThis as { document?: unknown }).document = realDocument
    }
  })
}

const registeredNames = (router: ReturnType<typeof build>) =>
  router
    .getRoutes()
    .map((route) => route.name)
    .filter((name): name is string => typeof name === 'string')
    .sort()

describe('router', () => {
  it('регистрирует ровно ожидаемые имена (таблица + реестр жанров)', () => {
    expect(registeredNames(build())).toEqual([...EXPECTED_ROUTE_NAMES].sort())
  })

  it('пути обычных маршрутов совпадают с ROUTE_TABLE', () => {
    const byName = new Map(
      build()
        .getRoutes()
        .map((route) => [route.name, route]),
    )

    for (const [name, path] of Object.entries(ROUTE_TABLE)) {
      expect(byName.get(name)?.path).toBe(path)
    }
  })

  it('жанровые маршруты приходят из реестра вместе с meta', () => {
    const byName = new Map(
      build()
        .getRoutes()
        .map((route) => [route.name, route]),
    )

    for (const entry of GENRES) {
      const route = byName.get(entry.routeName)
      expect(route?.path).toBe(entry.path)
      expect(route?.meta.genre).toBe(entry.genre)
      expect(route?.meta.pageKey).toBe('media')
    }
  })

  it('у каждого не-redirect маршрута есть meta.title', () => {
    const untitled = build()
      .getRoutes()
      .filter((route) => !route.redirect && !route.meta.title)
      .map((route) => route.name)

    expect(untitled).toEqual([])
  })

  it('сохраняет редиректы со старых адресов пространств и резолвит главную', () => {
    const router = build()

    expect(router.resolve('/').name).toBe('home')
    expect(router.resolve('/prints').name).toBe('prints')
    expect(router.resolve('/bar').name).toBe('bar')
    expect(router.resolve('/wordle').name).toBe('wordle')
    expect(router.resolve('/studio/records').name).toBe('studio-records')
    expect(router.resolve('/studio/suggestions').name).toBe('studio-suggestions')
    expect(router.resolve('/studio/users').name).toBe('studio-users')
    expect(router.resolve('/studio/artifacts').name).toBe('studio-artifacts')
    expect(router.resolve('/db/wordle').matched.at(-1)?.redirect).toBe('/wordle')
    expect(router.resolve('/db/cocktails').matched.at(-1)?.redirect).toBe('/bar')
    expect(router.resolve('/cocktails').matched.at(-1)?.redirect).toBe('/bar')
    expect(router.resolve('/db/admin').matched.at(-1)?.redirect).toBe('/studio/records')
    expect(router.resolve('/admin').matched.at(-1)?.redirect).toBe('/studio/records')
    expect(router.resolve('/admin/users').matched.at(-1)?.redirect).toBe('/studio/users')
    expect(router.resolve('/admin/artifacts').matched.at(-1)?.redirect).toBe('/studio/artifacts')
  })

  it('держит общую оболочку AppLayout смонтированной между пространствами', () => {
    const router = build()
    const parents = ['/db/games', '/prints', '/bar', '/wordle', '/studio/records'].map(
      (path) => router.resolve(path).matched[0],
    )

    expect(new Set(parents).size).toBe(1)
  })

  it('navigates safely without window (SSR / tests)', async () => {
    await withRouterEnv(async () => {
      const router = build()
      await router.push('/pc')
      expect(router.currentRoute.value.path).toBe('/pc')
      expect(document.title).toBe('Сетап Лешота')
    })
  })

  it('sets manual scrollRestoration and scrolls to top after successful navigation', async () => {
    await withRouterEnv(async () => {
      const realWindow = (globalThis as { window?: unknown }).window
      const scrollTo = mock(() => {})
      const history = { scrollRestoration: 'auto' }
      ;(globalThis as { window?: unknown }).window = { history, scrollTo }
      try {
        const router = build()
        const dummyComponent = { render: () => h('div') }
        for (const record of router.getRoutes()) {
          if (record.components) record.components = { default: dummyComponent }
        }
        expect(history.scrollRestoration).toBe('manual')

        await router.push('/pc')
        await nextTick()
        expect(scrollTo).toHaveBeenCalledTimes(1)
        expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0 })
        expect(document.title).toBe('Сетап Лешота')

        // Смена только query на том же пути (например, ?print= в 3D-мастерской) не сбрасывает скролл.
        await router.push('/prints')
        await nextTick()
        expect(scrollTo).toHaveBeenCalledTimes(2)
        await router.replace({ path: '/prints', query: { print: 'p1' } })
        await nextTick()
        expect(scrollTo).toHaveBeenCalledTimes(2)
      } finally {
        if (realWindow === undefined) {
          delete (globalThis as { window?: unknown }).window
        } else {
          ;(globalThis as { window?: unknown }).window = realWindow
        }
      }
    })
  })

  it('does not scroll or update title when navigation is aborted', async () => {
    await withRouterEnv(async () => {
      const realWindow = (globalThis as { window?: unknown }).window
      const scrollTo = mock(() => {})
      const history = { scrollRestoration: 'auto' }
      ;(globalThis as { window?: unknown }).window = { history, scrollTo }
      try {
        const router = build()
        const titleStore = useTitle()
        titleStore.setTitle('Исходный заголовок', { suffix: false })
        const setTitleSpy = mock(titleStore.setTitle)
        titleStore.setTitle = setTitleSpy

        router.beforeEach((to) => (to.path === '/pc' ? false : undefined))
        await router.push('/pc')
        await nextTick()

        expect(router.currentRoute.value.path).toBe('/')
        expect(scrollTo).not.toHaveBeenCalled()
        expect(setTitleSpy).not.toHaveBeenCalled()
        expect(document.title).toBe('Исходный заголовок')
      } finally {
        if (realWindow === undefined) {
          delete (globalThis as { window?: unknown }).window
        } else {
          ;(globalThis as { window?: unknown }).window = realWindow
        }
      }
    })
  })
})
