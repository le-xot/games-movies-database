# FRONTEND KNOWLEDGE BASE

**Updated:** 2026-12-26
**Root:** frontend/src/

## OVERVIEW

Vue 3 SPA using Vite, Tailwind 4, shadcn-vue, Pinia, and an Eden Treaty API client (types come from the backend's Elysia routes, no codegen).

## STRUCTURE

```
frontend/src/
├── app.vue        # Корневой компонент (подключает CommandPalette)
├── main.ts        # createApp + pinia + router
├── assets/        # Global styles, OKLCH colors, dark mode, autofill hacks
├── components/    # Shared components (PascalCase .vue) + ui/ (shadcn-vue, DO NOT EDIT)
│   ├── account/   # AccountDialog, AccountMergeDialog, AccountHeader, AccountNickname, AccountCustomization, ConnectedAccounts, AccountDangerZone, AccountNotifications, AccountWeatherNotification, TimeInput24
│   ├── dialog/    # Dialog (подключён к useConfirmDialog)
│   ├── feedback/  # EmptyState, ErrorRetry
│   ├── form/      # LoginForm, LoginDialog
│   ├── layout/    # app/ (AppLayout, AppTopBar, AppSidebar, AppBody, AppNavItem, use-app-navigation) + home/ (LayoutHome)
│   ├── media/     # DataCards, MediaCard, MediaCardFriendsRating, filters, search, badge/ (статический use-badge-select)
│   ├── palette/   # CommandPalette + composables/ + constants/
│   ├── prints/    # PrintsSidebarNav, PrintsSidebarTreeNode, PrintEditSheet, PrintFolderDialog
│   ├── studio/    # RecordEditSheet
│   ├── suggestion/# SuggestionCard, SuggestionItemCard (общие для pages/suggestion и pages/studio)
│   ├── ui/        # shadcn-vue primitives (managed, do not edit)
│   └── user/      # UserAvatar
├── composables/   # Plain composables (useWebSocket, ws-handlers, websocket-resync, useTelegramLink, useWordleNotification, useStats, useSuggestion, suggestion-groups, media-prefetch, prints-prefetch, print-tree, use-prints-data, useRecordMutations, useScrollContainer, useLazyMount, query-keys, factories/)
├── lib/           # Eden API client (api.ts), реестры (genre-keys, genre-registry, platform-registry, workspaces, record-vocabulary, storage-keys, user-customization), cn()
├── pages/         # Route components (изолированные feature-папки, PascalCase .vue; админка — pages/studio/*, жанры — pages/media/MediaPage.vue + genre-stores.ts)
├── router/        # Vue Router config + route paths
├── stores/        # Pinia stores (user, owner, rating, like, confirm-dialog, record-editor, print-editor, dialogs, title, new-records) + plain useApi helper
├── types/         # RouteMeta / RouteNamedMap augmentation (vue-router.d.ts)
└── utils/         # Image proxy, watch link generation, optimistic-sync, friends-rating, plural-ru, time, api-error
```

## WHERE TO LOOK

| Task             | Location                      | Pattern                                                                                                                                            |
| ---------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Add Page         | `pages/{name}/`               | `{Name}Page.vue` + `composables/` if complex; страницы изолированы (не импортируют другие `pages/*`); админка живёт в `pages/studio/`              |
| Update API       | `lib/api.ts`                  | Eden Treaty; типы из `App` (`@backend/gateway`), реэкспорт из `@backend/api-types`                                                                 |
| Route            | `router/`                     | Add to `ROUTE_TABLE` (`router-paths.ts`) then `router.ts`; `RouteNamedMap` выводится сам, жанры — из реестра                                       |
| Styling          | `assets/index.css`            | Tailwind 4 CSS variables + global overrides                                                                                                        |
| Utils            | `lib/utils.ts`                | Primary `cn()` helper (clsx + tailwind-merge)                                                                                                      |
| Status/grade     | `lib/record-vocabulary.ts`    | Имена, цвета и классы статусов/оценок; порядки — тоже оттуда; статические опции в `components/media/badge/composables/use-badge-select.ts`         |
| Storage          | `lib/storage-keys.ts`         | Все ключи localStorage/sessionStorage; сброс по версии — из того же списка                                                                         |
| Auth platforms   | `lib/platform-registry.ts`    | Реестр OAuth-провайдеров (Twitch, Kick, Telegram, GitHub): подписи, цвета, иконки                                                                  |
| Add media genre  | `pages/media/genre-stores.ts` | Общий `pages/media/MediaPage.vue` + `pages/media/genre-stores.ts` (отдельных `pages/{genre}/composables/` нет); фабрики в `composables/factories/` |
| Studio / admin   | `pages/studio/`               | Записи, разбор советов, пользователи, Steam Sync, артефакты (папки `pages/admin/` нет)                                                             |
| Account UI       | `components/account/`         | Modal sections; opened via `use-account-dialog` store                                                                                              |
| Login modal      | `components/form/`            | `LoginDialog.vue`; opened via `use-login-dialog` store                                                                                             |
| Command palette  | `components/palette/`         | Hotkey + поиск; открытие через `use-command-palette` store                                                                                         |
| App shell / nav  | `components/layout/app/`      | `AppLayout.vue`, `AppTopBar.vue`, `AppSidebar.vue`, `use-app-navigation.ts`, реестр в `lib/workspaces.ts`                                          |
| Pinia stores     | `stores/`                     | `defineStore` только в `stores/` и `composables/factories/`, импорт через `@/stores/use-{name}`                                                    |
| Image/link utils | `utils/`                      | `getImageUrl()`, `generateWatchLink()`                                                                                                             |

## STORES (Pinia — `stores/`)

| Name                    | Purpose                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------ |
| `useUser`               | Auth state, login/logout, /auth/me data, admin/login getters                         |
| `useOwner`              | Публичный профиль владельца сайта (`defineQuery`, для карточек коллекции)            |
| `useRating`             | Оптимистичная мутация оценки записи (PUT/DELETE `/ratings` via Eden)                 |
| `useLike`               | Оптимистичные лайки записей в предложке (PUT/DELETE `/likes` via Eden)               |
| `useConfirmDialog`      | Глобальный confirm-диалог (`Dialog.vue`), один владелец подтверждений                |
| `useRecordEditor`       | Состояние `RecordEditSheet` в Студии (открытие, текущая запись, lastChange)          |
| `usePrintEditor`        | Состояние `PrintEditSheet` и `PrintFolderDialog` (создание/правка принтов и папок)   |
| `useAccountDialog`      | Account modal open state (`ACCOUNT_DIALOG_ON_LOAD_KEY`); из `createDialogStore`      |
| `useAccountMergeDialog` | Self-service merge modal state (`ACCOUNT_MERGE_ON_LOAD_KEY`); из `createDialogStore` |
| `useLoginDialog`        | Login modal open state; из `createDialogStore`                                       |
| `useCommandPalette`     | Command palette open state; из `createDialogStore`                                   |
| `useNewRecords`         | localStorage tracking for "new" record badges                                        |
| `useTitle`              | Единственный владелец `document.title`; ставится роутером из `meta.title`            |

`createDialogStore` (`stores/create-dialog-store.ts`) — общая фабрика boolean-модалок:
`isOpen` + `open/close/toggle`.

`useApi` (`stores/use-api.ts`) — **не** Pinia store, а обычная функция, возвращающая Eden-клиент из `lib/api.ts`: клиент — `Proxy`, и `reactive()` ломает его ловушки.

## COMPOSABLES (Plain — `composables/`)

| Name                    | Purpose                                                                         |
| ----------------------- | ------------------------------------------------------------------------------- |
| `useWebSocket`          | Native WebSocket (`/ws`), кадры `{event, payload}`; рефетчит по событиям        |
| `ws-handlers`           | Диспетчер WS-событий по реестру жанров и кэш-ключам                             |
| `useScrollContainer`    | `provide`/`inject` для scroll-контейнера медиа-страниц                          |
| `useLazyMount`          | Отложенный маунт тяжёлых модалок/шитов до первого открытия                      |
| `useRecordMutations`    | Общие мутации записей (обновление/удаление + синхронизация кэша)                |
| `useTelegramLink`       | Общая привязка/отвязка Telegram и OAuth-аккаунтов (поллинг + кэш)               |
| `useAccountMerge`       | Превью, подтверждение и отмена самостоятельного объединения двух аккаунтов      |
| `useWordleNotification` | Общее состояние и мутации Telegram-напоминаний Вордли                           |
| `useStats`              | Разделяемый `defineQuery` статистики записей (Stats + Studio)                   |
| `useSuggestion`         | Разделяемый `defineQuery` предложки и её мутаций (Suggestion + Studio)          |
| `suggestion-groups`     | Чистая группировка и сортировка ленты советов                                   |
| `media-prefetch`        | Прогрев записей и первых постеров жанра до клика                                |
| `prints-prefetch`       | Прогрев папок, списков и первых обложек 3D-мастерской до клика                  |
| `print-tree`            | Дерево папок, крошки, форматирование файлов/размеров и состояния 3D-мастерской  |
| `use-prints-data`       | Общие запросы и мутации `@pinia/colada` для папок и карточек 3D-мастерской      |
| `createEventCoalescer`  | Debounced event batching for WebSocket updates                                  |
| `websocket-resync`      | Догоняющий рефетч после реконнекта                                              |
| `query-keys`            | Канонические корни ключей кэша `@pinia/colada`                                  |
| `factories/`            | `create-params-store`, `create-records-store`, `records-list` для медиа-страниц |

## STATE & DATA OWNERSHIP

Один владелец на понятие; второй список заводить нельзя (см. корневой `AGENTS.md`).

- Жанры, меню и пути — `lib/genre-registry.ts`; статусы/оценки — `lib/record-vocabulary.ts`.
- Ключи localStorage/sessionStorage — `lib/storage-keys.ts`; `document.title` — `stores/use-title.ts`.
- Маршруты — `ROUTE_TABLE` (`router/router-paths.ts`), `RouteNamedMap` выводится типами,
  заголовок ставится из `meta.title` в `router.afterEach`.
- Кэш — `@pinia/colada`: ключи из `composables/query-keys.ts`; если задаёшь `staleTime`, ставь
  `gcTime >= staleTime`; сетевую ошибку не кэшируй как успешный `null`.
- Списки записей с пагинацией и их мутации — фабрики `composables/factories/`
  (`useRecordsList`, `useRecordMutations`), а не своя копия в странице. Прочие данные
  (статистика, друзья, погода, бар) живут в своих `pages/*/composables`.
- WS-события — `composables/ws-handlers.ts`; модалки — `createDialogStore`.
- Сторы и composables — данные и мутации; `.vue` и диалоги собирает страница или компонент.

## COMPONENT PATTERNS

- **Setup**: Always use `<script setup lang="ts">`.
- **Naming**: `.vue` files use PascalCase (e.g., `AnimePage.vue`, `DataCards.vue`). `.ts` files use kebab-case (e.g., `use-api.ts`). Exception: `app.vue` (root component).
- **Import paths**: `@/` alias for all internal paths. Feature directories import by file (`@/components/media/DataCards.vue`); barrels (`index.ts`) exist only for `components/ui/*` primitives. Directories without barrels: `components/{account,form,palette,prints,media,layout,dialog,suggestion}`, `composables/`, `stores/`, `utils/`.
- **Imports**: `.vue` imports MUST keep extension; `.ts` imports MUST NOT have extension.
- **UI Primitives**: shadcn-vue + reka-ui. Import via barrel: `import { Button } from '@/components/ui/button'`.
- **Toasts**: vue-sonner (wrapper in `components/ui/sonner`).
- **Clipboard**: use `useClipboard` from `@vueuse/core` instead of `navigator.clipboard`.
- **Events**: custom events are kebab-case (соглашение, правилом линтера не проверяется).
- **Loading states**: don't render empty states while `isLoading`; keep previous data with colada `placeholderData`; skeletons come from `@/components/ui/skeleton` and render immediately only on initial load (`isLoading && data === undefined`).
- **Order**: `<template>` or `<script>` first, `<style>` last.

## ANTI-PATTERNS

Все архитектурные ловушки фронта проверяет `src/__tests__/architecture.spec.ts`.

- **Don't** хардкодить ключи localStorage/sessionStorage — только `STORAGE_KEYS`
- **Don't** хардкодить строковые корни query-ключей в `useQuery`/`defineQuery`/`useInfiniteQuery` — только константы из `composables/query-keys.ts` или `lib/genre-keys.ts`
- **Don't** объявлять Pinia `defineStore` вне `stores/` и `composables/factories/`
- **Don't** импортировать `pages/<pageB>` из `pages/<pageA>` — общий код выноси в `components/`, `composables/`, `stores/` или `lib/`
- **Don't** обращаться к `navigator.clipboard` напрямую — используй `useClipboard` из `@vueuse/core`
- **Don't** использовать `waitForTimeout` в `e2e/` — только детерминированные `expect(...)`
- **Don't** заводить второй реестр жанров/статусов/маршрутов — расширяй владельца
- **Don't** писать в `document.title` напрямую — только через `useTitle`; по умолчанию
  заголовок ставит роутер из `meta.title`
- **Don't** дублировать пагинацию/список записей мимо `composables/factories/`
- **NEVER** заводить кодоген контракта: типы идут из Eden (`App`) и `@backend/api-types` (статические `export type` из `gateway/*`); файлов `openapi.json` и `src/lib/api-types.ts` в проекте нет. Импортировать `@backend/*` разрешено **только** в `src/lib/api.ts` (и только type-only `@backend/gateway` и `@backend/api-types`); нарушение ловят `.oxlintrc.json` и `src/lib/api.spec.ts`.
- **Don't** remove the autofill hack in `index.css` (9999s transition delay).
- **Don't** use icon libraries other than @lucide/vue or vue3-simple-icons.
- **Don't** bypass `useUser` guards for auth-protected routes.
- **Don't** import stores from `@/composables/` — use `@/stores/` instead
- **Don't** rename `.vue` files to kebab-case — PascalCase is the convention
