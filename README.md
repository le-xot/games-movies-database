# Games Movies Database

Веб-приложение для трекинга медиа (игры, аниме, фильмы, мультфильмы, сериалы и PC-игры) с авторизацией через Twitch, Kick и Telegram и реал-тайм обновлениями по WebSocket.

## Возможности

- **Трекинг медиа** — «Кладовка» игр, аниме, фильмов, мультфильмов, сериалов и PC-игр со статусами, оценками и watch-ссылками на Kinobox
- **Бар** — каталог коктейлей с рецептами и ингредиентами
- **Wordle** — слово дня, гостевая и пользовательская тренировка, лидерборды, Telegram-напоминания и Mini App
- **Погода и Telegram-бот** — виджет погоды на главной (Open-Meteo) и ежедневные сводки погоды с LLM в Telegram, единая привязка чата, команды `/bar` и `/wordle`
- **Оценки, советы и очередь** — свои оценки, рейтинг друзей, предложения контента с лайками и публичная очередь (`GET /api/queue`)
- **Статистика** — публичная сводка «Кладовки» по жанрам, статусам и оценкам
- **Авторизация и аккаунт** — Twitch/Kick OAuth, Telegram Login (OIDC), JWT в `httpOnly` cookie, смена ника/аватара, рамки и привязка провайдеров
- **Реал-тайм и навигация** — нативный WebSocket (Bun), сворачиваемый сайдбар и командная палитра (`Ctrl/Cmd+K`)
- **Студия и интеграции** — управление записями и разбор советов, пользователи, склейка аккаунтов, Steam Sync, прокси/ресайз изображений (`/api/img`) и TWIR-вебхуки

## Стек технологий

| Слой           | Технологии                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| Frontend       | Vue 3, Vite, TypeScript, Tailwind CSS 4, shadcn-vue, Pinia, Eden Treaty (`@elysia/eden`), @tanstack/vue-virtual  |
| Backend        | Elysia (Bun), TypeBox, Drizzle ORM (`Bun.sql`), PostgreSQL 17, Redis, нативный WebSocket (Bun), `Bun.Image`, JWT |
| Инфраструктура | Docker, Kubernetes (Argo CD + KSOPS), Bun, RustFS (S3), Traefik, Cloudflare Tunnel, GitHub Actions               |

## Структура репозитория

Bun-монорепозиторий из четырёх воркспейсов:

- `frontend/` — Vue 3 SPA (Vite, Tailwind CSS 4, shadcn-vue, Pinia, Eden-клиент) и лёгкий Bun-сервер статики/SEO (`frontend/server/`) для продакшена
- `backend/` — Elysia API сервер, нативный WebSocket и доменные модули
- `contract/` — общий пакет `@gmdb/contract` (enum'ы, WS-события, каталог косметики, расчёт оценок) без внешних зависимостей
- `database/` — схема Drizzle ORM, SQL-миграции и скрипты `migrate` / `baseline` / `seed`

## Документация

| Файл                                               | О чём                                                                            |
| -------------------------------------------------- | -------------------------------------------------------------------------------- |
| [docs/getting-started.md](docs/getting-started.md) | Быстрый старт, локальная инфраструктура, скрипты, тестирование и troubleshooting |
| [docs/configuration.md](docs/configuration.md)     | Переменные окружения (`backend/.env`) и настройка сторонних интеграций           |
| [docs/deploy.md](docs/deploy.md)                   | Docker, Kubernetes (Argo CD + KSOPS), CI/CD, секреты и откат                     |
| [docs/architecture.md](docs/architecture.md)       | Слои, жизненный цикл запроса, как добавить домен                                 |
| [docs/api.md](docs/api.md)                         | Справочник эндпоинтов, права доступа, лимиты и WS-события                        |
| [docs/backlog.md](docs/backlog.md)                 | Отложенные технические улучшения и follow-up задачи                              |
| [AGENTS.md](AGENTS.md)                             | Правила, инварианты и карта репозитория для агентов                              |
