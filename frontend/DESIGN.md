---
name: 'le-xot.dev — Internal Workspaces'
description: 'Тёмная оболочка и единая визуальная система внутренних разделов le-xot.dev.'
colors:
  obsidian-canvas: 'oklch(0.145 0 0)'
  action-ink: 'oklch(0.205 0 0)'
  graphite-border: 'oklch(0.269 0 0)'
  focus-ring: 'oklch(0.439 0 0)'
  danger-signal: 'oklch(0.396 0.141 25.723)'
  ink-secondary: 'oklch(0.708 0 0)'
  ink-primary: 'oklch(0.985 0 0)'
  shelf-emerald: 'oklch(0.696 0.17 162.48)'
  bar-amber: 'oklch(0.769 0.188 70.08)'
typography:
  display-kpi:
    fontFamily: 'JetBrains Mono Variable, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
    fontSize: '2.625rem'
    fontWeight: 700
    lineHeight: 1
    letterSpacing: '-0.025em'
  page-title:
    fontFamily: 'Inter Variable, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Helvetica Neue, Arial, sans-serif'
    fontSize: '1.5rem'
    fontWeight: 600
    lineHeight: 1.333
    letterSpacing: '-0.025em'
  section-heading:
    fontFamily: 'Inter Variable, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Helvetica Neue, Arial, sans-serif'
    fontSize: '0.9375rem'
    fontWeight: 600
    lineHeight: 1.375
    letterSpacing: '-0.025em'
  card-title:
    fontFamily: 'Inter Variable, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Helvetica Neue, Arial, sans-serif'
    fontSize: '0.9375rem'
    fontWeight: 600
    lineHeight: 1.375
    letterSpacing: '-0.01em'
  body:
    fontFamily: 'Inter Variable, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Helvetica Neue, Arial, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: 1.428
    letterSpacing: '0em'
  label:
    fontFamily: 'Inter Variable, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Helvetica Neue, Arial, sans-serif'
    fontSize: '0.75rem'
    fontWeight: 500
    lineHeight: 1.333
    letterSpacing: '0em'
  eyebrow:
    fontFamily: 'Inter Variable, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, Helvetica Neue, Arial, sans-serif'
    fontSize: '0.6875rem'
    fontWeight: 500
    lineHeight: 1.333
    letterSpacing: '0.05em'
  mono-meta:
    fontFamily: 'JetBrains Mono Variable, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
    fontSize: '0.75rem'
    fontWeight: 500
    lineHeight: 1.333
    letterSpacing: '0em'
rounded:
  xs: '4px'
  sm: '6px'
  md: '8px'
  lg: '10px'
  xl: '14px'
  pill: '9999px'
spacing:
  xs: '4px'
  sm: '8px'
  md: '12px'
  base: '16px'
  lg: '20px'
  xl: '24px'
components:
  button-primary:
    backgroundColor: '{colors.ink-primary}'
    textColor: '{colors.action-ink}'
    typography: '{typography.body}'
    rounded: '{rounded.md}'
    padding: '8px 16px'
    height: '36px'
  input-toolbar:
    backgroundColor: '{colors.obsidian-canvas}'
    textColor: '{colors.ink-primary}'
    typography: '{typography.body}'
    rounded: '{rounded.md}'
    padding: '4px 36px'
    height: '36px'
  card-catalog:
    backgroundColor: '{colors.obsidian-canvas}'
    textColor: '{colors.ink-primary}'
    rounded: '{rounded.xl}'
    padding: '12px'
  error-bar:
    backgroundColor: '{colors.obsidian-canvas}'
    textColor: '{colors.ink-primary}'
    typography: '{typography.body}'
    rounded: '{rounded.lg}'
    padding: '12px 16px'
---

# Design System: le-xot.dev — Internal Workspaces

## Overview

**Creative North Star: "Тёмная полка архивариуса"**

Внутренние разделы le-xot.dev — Кладовка (`/db/*`), 3D-мастерская (`/prints`), Бар (`/bar`), Вордли (`/wordle`, `/tg/wordle`) и Студия (`/studio/*`) — работают в режиме **Operate**: скорость, сканируемость и тишина без лишнего декора. Угольно-чёрный хром (`bg-black`) в шапке и сайдбаре отделяет навигацию от обсидианового холста (`oklch(0.145 0 0)`), на котором карточки, тулбары и пустые состояния поднимаются полупрозрачными слоями белого и рамками в `1px`.

Эталон — **Кладовка** и **3D-мастерская** (`frontend/src/components/layout/app/`, `frontend/src/pages/media/`, `frontend/src/pages/prints/`). Главная `/` и `/pc` автономны. Акцент раздела берётся из `frontend/src/lib/workspaces.ts`, а кнопки действий, поля ввода, типографика и фоны остаются ахроматичными.

**Key Characteristics:**

- Постоянная тёмная тема (`<html lang="ru" class="dark">`) без переключателя.
- Плоская иерархия: хром `bg-black`, холст `oklch(0.145 0 0)`, карточки `bg-white/[0.025]`, рамки `1px`.
- Локальные шрифты `Inter Variable` и `JetBrains Mono Variable` с плавным ростом корня шире `1920px`.
- Один акцент на пространство (`emerald`, `sky`, `amber`, `violet`, нейтральный для Студии).
- Табличные цифры (`tabular-nums`) для всех счётчиков, оценок и размеров.

## Colors

Палитра ахроматична; цвет выделяет только активный раздел и семантику статусов/оценок.

### Neutral (`frontend/src/assets/index.css` и Tailwind-слои)

- **Obsidian Canvas** (`oklch(0.145 0 0)`, `--background`): Основной фон, диалоги и шиты. Хром `AppTopBar` и `AppSidebar` — `bg-black`.
- **Tonal White Layers**: `bg-white/[0.02]` пустые состояния и дропзоны; `bg-white/[0.025]` карточки; `bg-white/[0.03]` инпуты и фильтры; `bg-white/[0.08]` ховер; `bg-white/[0.12]` активный пункт меню.
- **Graphite Border** (`oklch(0.269 0 0)`, `--border`, `--input`): Разделители оболочки. На карточках и контролах — `border-white/[0.08]` (ховер `0.16`, фокус/активный фильтр `0.25`, внутренний делитель `0.07`).
- **Ink Primary** (`oklch(0.985 0 0)`, `--foreground`, `--primary`): Основной текст, заголовки, фон основных CTA и акцент Студии.
- **Ink Secondary** (`oklch(0.708 0 0)`, `--muted-foreground`): Вторичный текст, счётчики и неактивная навигация.
- **Action Ink** (`oklch(0.205 0 0)`, `--primary-foreground`): Текст на белой основной кнопке.
- **Focus Ring** (`oklch(0.439 0 0)`, `--ring`): Клавиатурный фокус (`outline-ring/50`).
- **Danger Signal** (`oklch(0.396 0.141 25.723)`, `--destructive`): Удаление и ошибки (алерты форм: `red-500/30` + `red-500/10` + `red-400`).

### Workspace Accents (`frontend/src/lib/workspaces.ts`)

- **Кладовка (`/db/*`)**: `text-emerald-400`, активный слой `bg-emerald-500/15 ring-emerald-500/30` (`oklch(0.696 0.17 162.48)`).
- **3D-мастерская (`/prints`)**: `text-sky-400`, активный слой `bg-sky-500/15 ring-sky-500/30`.
- **Бар (`/bar`)**: `text-amber-400`, активный слой `bg-amber-500/15 ring-amber-500/30` (`oklch(0.769 0.188 70.08)`).
- **Вордли (`/wordle`, `/tg/wordle`)**: `text-violet-400`, активный слой `bg-violet-500/15 ring-violet-500/30`.
- **Студия (`/studio/*`)**: `text-foreground`, активный слой `bg-white/[0.1] ring-white/20`.

### Semantic Status & Grade Tones (`frontend/src/lib/record-vocabulary.ts`)

- `QUEUE` (`#333333`), `NOTINTERESTED` (`#4a4a4a`), `UNFINISHED` / `RECOMMEND` (`#28456c`), `DONE` / `LIKE` (`#2b593f`), `PROGRESS` / `BEER` (`#89632a`), `DROP` / `DISLIKE` (`#6e3630`). Пилюли смешивают тон с тёмной базой через `color-mix(in srgb, <tone> ..., ...)`.

### Named Rules

**The One-Accent-Per-Workspace Rule.** Акцент раздела (`emerald`, `sky`, `amber`, `violet`, нейтральный для Студии) окрашивает только иконку, активный индикатор, выбранное состояние и заставку; CTA (`--primary`), фоны карточек и текст остаются ахроматичными.
**The Vocabulary-Owns-Semantics Rule.** Цвета и подписи статусов/оценок берутся только из `frontend/src/lib/record-vocabulary.ts`, без локальных hex-дублей.

## Typography

**Body / UI:** `Inter Variable` (инлайном в `frontend/index.html`) + системный fallback. **Mono:** `JetBrains Mono Variable` (`frontend/src/assets/index.css`) для KPI, серий `S01E02` и расширений файлов. Корень: `clamp(1rem, calc(1rem + (100vw - 1920px) * 0.012), 1.15rem)`.

### Hierarchy

- **Display KPI** (`700`, `2.25rem` → `2.625rem` `md+`, `lh 1`, `-0.025em`, mono, `tabular-nums`): Главные счётчики статистики.
- **Page Title (`h1`)** (`600`, `1.5rem`, `lh 1.333`, `-0.025em`): Заголовок страницы рядом с inline-счётчиком.
- **Section Heading (`h2`)** (`600`, `0.9375rem`–`1rem`, `lh 1.375`, `-0.025em`): Блоки статистики, советов, заголовки модалок (`1.125rem`).
- **Card Title (`h3`)** (`600`, `0.9375rem`, `lh 1.375`, `-0.01em`, 2 строки): Названия в `MediaCard` и `PrintCard`.
- **Body** (`400`/`500`, `0.875rem`, `lh 1.428`): Основной текст, навигация, кнопки и инпуты.
- **Label** (`500`/`400`, `0.75rem`, `lh 1.333`): Счётчики, метаданные, фильтры и таблицы.
- **Eyebrow** (`500`, `0.6875rem`, `lh 1.333`, `0.05em`, `uppercase`): Заголовки секций в сайдбаре и свитчере.
- **Mono Meta** (`500`, `0.75rem`, `lh 1.333`, mono, `tabular-nums`): Технические коды, расширения и размеры.

### Named Rules

**The Tabular-Numbers Rule.** Все счётчики, рейтинги, проценты и размеры файлов используют `tabular-nums`.
**The Readable-Floor Rule.** Функциональный текст не мельче `11px` (`0.6875rem`); `10px` допустим только для `<kbd>` и монограмм вроде `ТЫ`.

## Layout

Каркас `AppLayout.vue`: верхняя панель `AppTopBar` (`h-12`, `z-40`) над `.app-workspace` (`AppSidebar` + скроллящийся `AppBody`, `overscroll-behavior: contain`, сброс скролла на смену `route.path`).

- **Ширины `AppBody.vue` (из `workspaces.ts`):** `wide` (`db`, `prints`) — `max-w-[90rem] p-4 sm:p-6`; `focused` (`bar`, `studio`) — `max-w-6xl p-4 sm:p-6`; `game` (`wordle`) — `max-w-none p-0 !gap-0`.
- **Сайдбар (`AppSidebar.vue`):** с `xl` (`1280px`), `w-60` / `w-16` (`STORAGE_KEYS.dbSidebarCollapsed`); ниже `1280px` — `Sheet` `272px` на `bg-black`.
- **Ритм:** каталоги `gap-5` (`<header>` `gap-3`), друзья/статистика `gap-6`, ленты `gap-4`.
- **Сетки:** `DataCards` — виртуализированная (`480/700/960/1240px` → 1..5 колонок, `gap-x-5 pb-5`); `PrintsPage` — `1/2/3/4` (`sm`/`lg`/`2xl`, `gap-4`); `FriendsPage` — `1/2/3` (`sm`/`lg`, `gap-4`); `SuggestionCard` — `1/2/3` (`md`/`xl`, `gap-3 sm:gap-4`).
- **Брейкпоинты:** `sm` `640px`, `md` `768px`, `lg` `1024px`, `xl` `1280px`, `2xl` `1536px`.

## Elevation & Depth

Глубина строится **плоским расслоением и рамками `1px`** (`shadow-none` на карточках).

- **Floating Modal (`shadow-lg`)**: `DialogContent` и `SheetContent` поверх `bg-black/80`.
- **Floating Popover (`shadow-md`)**: Фильтры, свитчер разделов и поповеры файлов.
- **Control Baseline (`shadow-sm`)**: Базовый примитив shadcn-vue.
- **Card Hover Lift (исключение)**: Только `FriendsPage` (`hover:-translate-y-0.5 hover:shadow-xl hover:shadow-black/40`).
- **Blur**: `backdrop-blur-sm` / `md` только поверх постеров и фото.
- **Motion**: смена цвета `150ms`, сайдбар/`max-width` `200ms ease-out`, смена маршрута `opacity 140ms ease`, `Sheet` `translate3d` (`240ms`/`180ms`), соблюдение `prefers-reduced-motion: reduce`.

### Named Rules

**The Flat-Shelf Rule.** Карточки, фильтры и таблицы не используют свечения (`glow`) и тяжёлые тени — иерархию держат тон и рамка `1px`.
**The Earned-Blur Rule.** `backdrop-blur-*` допустим только на оверлеях поверх изображений, но не на панелях на однотонном холсте.

## Shapes

База `--radius: 0.625rem` (`10px`): `4px` (`rounded`, `<kbd>`, скелетоны) · `6px` (`rounded-sm`, строки поповера) · `8px` (`rounded-md`, кнопки, инпуты, нав, вкладки, бейджи) · `10px` (`rounded-lg`, диалоги, `TabsList`, `ErrorRetry`) · `14px` (`rounded-xl`, карточки и пустые состояния) · `9999px` (`rounded-full`, чипы, статусы, аватары, лайки). Пропорции медиа: **`2/3`** постеры, **`4/3`** обложки 3D-принтов.

## Components

1. **Top Bar & Switcher (`AppTopBar.vue`)**: `h-12 bg-black border-b border-border`. Слева меню (`xl:hidden`), аватар `/` + свитчер разделов (`PopoverContent w-72`). Справа `Поиск` (`Ctrl+K`/`⌘K`), админ-ссылка «Студия» / «На сайт», `LoginForm`.
2. **Sidebar & Nav (`AppSidebar.vue`, `AppNavItem.vue`, `PrintsSidebarNav.vue`)**: `bg-black border-r border-border`. Пункт `h-9 rounded-md px-2.5 gap-2.5`; активный `bg-white/12` (в дереве `bg-white/[0.09]`) + акцент на иконке.
3. **Page Header**: `<header class="flex flex-col gap-3">` — `h1` `24px` semibold + inline-счётчик `14px` muted (`tabular-nums` или `<Skeleton class="h-4 w-16" />`), справа поиск/фильтры/CTA, ниже опциональные чипы.
4. **Buttons (`frontend/src/components/ui/button`)**: `h-9 rounded-md font-medium`; `default` — белая CTA (`bg-primary text-primary-foreground`); `secondary`/`outline`/`ghost` — вспомогательные; `destructive` — удаление. Оверлеи поверх фото: `size-7 sm:size-8 bg-black/55 border-white/25 backdrop-blur-sm`.
5. **Search, Filters & Chips (`Search.vue`, `FilterPopover.vue`)**: Инпут `h-9 border-white/[0.1] bg-white/[0.03]` с лупой и очисткой; фильтр `h-9 text-xs` (активный `border-white/25 bg-white/[0.08]` + счётчик); чипы `rounded-full border-white/15 bg-white/[0.06] px-2.5 py-1 text-xs` + `Сбросить`.
6. **Catalog Cards (`MediaCard.vue`, `PrintCard.vue`)**: `rounded-xl border border-white/[0.08] bg-white/[0.025] shadow-none hover:border-white/[0.16] hover:bg-white/[0.04]`, тело `p-3 gap-2.5`, подвал `border-t border-white/[0.07] pt-2.5`.
7. **Dialogs & Sheets**: `bg-background border-border` поверх `bg-black/80`; формы редактирования — правый `Sheet` (`sm:max-w-lg p-0`) с липкой шапкой и футером.
8. **Loading, Empty & Error States**: Первичная загрузка (`isLoading && data === undefined`) — скелетоны (`Skeleton`, `RecordCardSkeleton`). Ошибки — только `ErrorRetry` (`bar` / `block`). Пустое состояние — `EmptyState` (`rounded-xl border-white/[0.08] bg-white/[0.02] px-6 py-16 text-center` с круглым колодцем иконки `44×44px`).

## Do's and Don'ts

### Do:

- **Do** строить все внутренние разделы в `AppLayout` (`bg-black`, `oklch(0.145 0 0)`, `bg-white/[0.025]`, `border-white/[0.08]`).
- **Do** брать акцент раздела строго из `frontend/src/lib/workspaces.ts` (`emerald`, `sky`, `amber`, `violet`, нейтральный для Студии).
- **Do** ставить `tabular-nums` на счётчики, оценки и размеры (`font-mono` для KPI и кодов).
- **Do** показывать скелетоны при первичной загрузке, `ErrorRetry` при ошибке и пустое состояние только после ответа без ошибки.
- **Do** использовать иконки только `@lucide/vue` / `vue3-simple-icons` и уважать `prefers-reduced-motion: reduce`.

### Don't:

- **Don't** трогать `/`, `/pc` и `frontend/src/components/ui/`.
- **Don't** добавлять градиентные фоны, свечения, тяжёлые тени и декоративный `backdrop-blur` на карточки.
- **Don't** смешивать акценты пространств и перекрашивать основные CTA (`--primary`) в цвет раздела без семантической причины.
- **Don't** дублировать цвета статусов мимо `frontend/src/lib/record-vocabulary.ts` или выводить админское удаление в публичные витрины.
- **Don't** показывать «пусто» во время загрузки, опускать UI-текст ниже `11px` или трогать autofill-хак и порядок `@font-face` в `frontend/src/assets/index.css`.
