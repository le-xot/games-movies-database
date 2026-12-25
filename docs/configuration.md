# Конфигурация и интеграции

## Переменные окружения

Основной файл приложения — `backend/.env` (шаблон: `backend/.env.example`). Валидация выполняется через `parseEnv` в `backend/src/utils/env.ts`.

| Переменная                    | Описание                                                                                                                                  | Обязательна                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `DATASOURCE_URL`              | Строка подключения к PostgreSQL                                                                                                           | Да                                                            |
| `JWT_SECRET`                  | Секрет для подписи JWT-токенов                                                                                                            | Да                                                            |
| `NODE_ENV`                    | Режим: `production` включает CSP и строгие настройки безопасности                                                                         | Нет (`development`)                                           |
| `APP_PORT`                    | Порт backend-сервера                                                                                                                      | Нет (`3000`)                                                  |
| `LOG_LEVEL`                   | Уровень логов: `debug` \| `info` \| `warn` \| `error`                                                                                     | Нет (`info`, dev — `debug`)                                   |
| `CORS_ORIGINS`                | Список разрешённых origin через запятую                                                                                                   | Нет (dev: localhost)                                          |
| `REDIS_URL`                   | Строка подключения к Redis (rate limits)                                                                                                  | Нет (`redis://localhost:6379`)                                |
| `TWITCH_CLIENT_ID`            | Twitch OAuth Client ID                                                                                                                    | Нет                                                           |
| `TWITCH_CLIENT_SECRET`        | Twitch OAuth Client Secret                                                                                                                | Нет                                                           |
| `TWITCH_CALLBACK_URL`         | URL callback после Twitch-авторизации                                                                                                     | Да                                                            |
| `KICK_CLIENT_ID`              | Kick OAuth Client ID                                                                                                                      | Нет                                                           |
| `KICK_CLIENT_SECRET`          | Kick OAuth Client Secret                                                                                                                  | Нет                                                           |
| `KICK_CALLBACK_URL`           | URL callback после Kick-авторизации                                                                                                       | Нет                                                           |
| `GITHUB_CLIENT_ID`            | GitHub OAuth Client ID                                                                                                                    | Нет                                                           |
| `GITHUB_CLIENT_SECRET`        | GitHub OAuth Client Secret                                                                                                                | Нет                                                           |
| `GITHUB_CALLBACK_URL`         | URL callback после GitHub-авторизации                                                                                                     | Нет                                                           |
| `TELEGRAM_CLIENT_ID`          | Telegram Login Client ID (OpenID Connect)                                                                                                 | Нет                                                           |
| `TELEGRAM_CLIENT_SECRET`      | Telegram Login Client Secret                                                                                                              | Нет                                                           |
| `TELEGRAM_OIDC_REDIRECT_URI`  | Backend callback для Telegram OIDC                                                                                                        | Нет (`http://localhost:3000/api/auth/telegram/oidc/callback`) |
| `TELEGRAM_CALLBACK_URL`       | Frontend-страница после Telegram OIDC                                                                                                     | Нет (`http://localhost:5173/auth/callback/telegram`)          |
| `TELEGRAM_BOT_TOKEN`          | Bot API token Telegram-бота (Wordle, бар, уведомления о погоде)                                                                           | Нет                                                           |
| `TELEGRAM_BOT_WEBHOOK_URL`    | Публичный URL вебхука бота                                                                                                                | Нет                                                           |
| `TELEGRAM_BOT_WEBHOOK_SECRET` | Секрет вебхука (`[A-Za-z0-9_-]{1,256}`)                                                                                                   | Нет                                                           |
| `APP_PUBLIC_URL`              | Публичный URL фронтенда для ссылок в боте и Mini App                                                                                      | Нет (prod — домен сайта, dev — `http://localhost:5173`)       |
| `WORDLE_NOTIFY_MORNING`       | Время утреннего напоминания (МСК)                                                                                                         | Нет (`12:00`)                                                 |
| `WORDLE_NOTIFY_EVENING`       | Время вечернего напоминания (МСК)                                                                                                         | Нет (`20:00`)                                                 |
| `KINOPOISK_API`               | API-ключ Кинопоиска                                                                                                                       | Нет                                                           |
| `STEAM_API_KEY`               | API-ключ Steam                                                                                                                            | Нет                                                           |
| `STEAM_ID`                    | Steam ID пользователя                                                                                                                     | Нет                                                           |
| `ARTIFACTS_API_URL`           | Базовый URL Cloudflare Worker для артефактов                                                                                              | Нет (`https://artifacts.le-xot.dev`)                          |
| `ARTIFACTS_API_TOKEN`         | Bearer-токен для management API артефактов (`/studio/artifacts`)                                                                          | Нет                                                           |
| `WEATHER_LAT`                 | Широта для виджета погоды (Open-Meteo, ключ не нужен)                                                                                     | Нет                                                           |
| `WEATHER_LON`                 | Долгота для виджета погоды                                                                                                                | Нет                                                           |
| `WEATHER_CITY`                | Название города для виджета погоды на главной                                                                                             | Нет (`Уфа`)                                                   |
| `LLM_BASE_URL`                | Базовый URL OpenAI-совместимого `/chat/completions` для погодного бота                                                                    | Нет                                                           |
| `LLM_API_KEY`                 | API-ключ LLM для генерации ежедневных сводок погоды                                                                                       | Нет                                                           |
| `LLM_MODEL`                   | ID модели LLM для погодных сводок                                                                                                         | Нет                                                           |
| `LLM_REASONING_EFFORT`        | Уровень рассуждений LLM: `none`, `low`, `medium`, `high`, `max`                                                                           | Нет                                                           |
| `PROXY`                       | URL прокси для внешних API                                                                                                                | Нет                                                           |
| `TWIR_API`                    | API-ключ для TWIR-вебхуков                                                                                                                | Нет                                                           |
| `S3_ENDPOINT`                 | Endpoint S3-хранилища (в prod — Cloudflare R2 `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`; локально — RustFS)                         | Да в prod (dev — `http://localhost:9000`)                     |
| `S3_REGION`                   | Регион S3-хранилища (для Cloudflare R2 — `auto`)                                                                                          | Нет (`auto`)                                                  |
| `S3_ACCESS_KEY_ID`            | S3 Access Key (токен Cloudflare R2 в prod)                                                                                                | Да в prod (dev — `rustfsadmin`)                               |
| `S3_SECRET_ACCESS_KEY`        | S3 Secret Key (токен Cloudflare R2 в prod)                                                                                                | Да в prod (dev — `rustfsadmin`)                               |
| `S3_BUCKET_IMAGES`            | Bucket для изображений                                                                                                                    | Нет (`images`)                                                |
| `S3_BUCKET_AVATARS`           | Bucket для аватаров                                                                                                                       | Нет (`avatars`)                                               |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Базовый URL OTLP/HTTP JSON для трейсов (в prod — Grafana Alloy `http://alloy.observability.svc:4318` → VictoriaTraces); пусто = выключено | Нет                                                           |
| `OTEL_SERVICE_NAME`           | Имя сервиса в ресурсе OpenTelemetry-спанов                                                                                                | Нет (`gmd-backend`)                                           |

Отдельные dev-переменные (вне `parseEnv`):

- `TEST_DATASOURCE_URL` — БД для интеграционных тестов при `RUN_DB_TESTS=1` (по умолчанию `postgresql://.../lists_test`).
- `VITE_BACKEND_TARGET` — куда Vite проксирует `/api` и `/ws` в dev-режиме (по умолчанию `http://localhost:3000`).
- `METRICS_PORT` — внутренний порт Prometheus `/metrics` в `frontend/server` (по умолчанию `9090`; `0` отключает сервер метрик).

Прод-секреты Kubernetes и порядок их редактирования описаны в [docs/deploy.md](deploy.md#секреты).

## Сторонние интеграции

### Twitch

Авторизация через Twitch OAuth.

1. Перейдите в [Twitch Developer Console](https://dev.twitch.tv/console).
2. Создайте новое приложение.
3. Укажите OAuth Redirect URL: `http://localhost:5173/auth/callback/twitch`.
4. Скопируйте Client ID и Client Secret в `backend/.env`:

```env
TWITCH_CLIENT_ID=your_client_id
TWITCH_CLIENT_SECRET=your_client_secret
TWITCH_CALLBACK_URL=http://localhost:5173/auth/callback/twitch
```

### Kick

Авторизация через Kick OAuth.

1. Перейдите в [Kick Developer Portal](https://developer.kick.com/).
2. Создайте приложение.
3. Укажите redirect URL: `http://localhost:5173/auth/callback/kick`.
4. Скопируйте Client ID и Client Secret в `backend/.env`:

```env
KICK_CLIENT_ID=your_client_id
KICK_CLIENT_SECRET=your_client_secret
KICK_CALLBACK_URL=http://localhost:5173/auth/callback/kick
```

### GitHub

Авторизация через GitHub OAuth (Authorization Code + PKCE).

1. Перейдите в [GitHub Developer Settings → OAuth Apps](https://github.com/settings/developers).
2. Создайте новое OAuth-приложение.
3. Укажите Authorization callback URL: `http://localhost:5173/auth/callback/github`.
4. Скопируйте Client ID и Client Secret в `backend/.env`:

```env
GITHUB_CLIENT_ID=your_client_id
GITHUB_CLIENT_SECRET=your_client_secret
GITHUB_CALLBACK_URL=http://localhost:5173/auth/callback/github
```

### Telegram (OIDC)

Авторизация через Telegram Login (OpenID Connect, Authorization Code + PKCE). Поддерживаются вход и привязка аккаунта из окна «Аккаунт».

1. Создайте бота в [@BotFather](https://t.me/botfather) и откройте мини-аппу BotFather (`https://t.me/botfather?startapp`).
2. В настройках бота перейдите в **Login Widget** и включите **OpenID Connect Login**.
3. В Redirect URIs (Allowed URLs) добавьте callback: `https://<домен>/api/auth/telegram/oidc/callback`.
4. Скопируйте **Client ID** и **Client Secret** в `backend/.env`:

```env
TELEGRAM_CLIENT_ID=your_client_id
TELEGRAM_CLIENT_SECRET=your_client_secret
TELEGRAM_OIDC_REDIRECT_URI=http://localhost:3000/api/auth/telegram/oidc/callback
TELEGRAM_CALLBACK_URL=http://localhost:5173/auth/callback/telegram
```

> Telegram требует HTTPS для redirect URI, поэтому локально вход работает только через HTTPS-туннель (ngrok, Cloudflare Tunnel или домен с сертификатом). В продакшене используйте `https://<домен>/api/auth/telegram/oidc/callback` и `https://<домен>/auth/callback/telegram`.

### Telegram-бот (Wordle, бар, погода и Mini App)

Уведомления (Wordle и ежедневный прогноз погоды), команда `/bar` и привязка чата идут через одного бота (`TELEGRAM_BOT_TOKEN`). При старте сервис сам регистрирует вебхук на `TELEGRAM_BOT_WEBHOOK_URL` — этот URL обязан указывать на `https://<домен>/api/telegram/webhook`. Секрет `TELEGRAM_BOT_WEBHOOK_SECRET` (`[A-Za-z0-9_-]{1,256}`) сверяется по заголовку `x-telegram-bot-api-secret-token`; без него вебхук отвечает `401`.

Mini App (`/tg/wordle`) открывается кнопкой `web_app`, для которой Bot API требует HTTPS в `APP_PUBLIC_URL`; при HTTP кнопка ведёт на обычный сайт.

```env
TELEGRAM_BOT_TOKEN=your_bot_token
TELEGRAM_BOT_WEBHOOK_URL=https://<домен>/api/telegram/webhook
TELEGRAM_BOT_WEBHOOK_SECRET=your_webhook_secret
```

### Кинопоиск

Получение метаданных о фильмах и сериалах с Кинопоиска:

```env
KINOPOISK_API=your_api_key
```

### Steam

Импорт библиотеки игр из Steam (раздел админки):

```env
STEAM_API_KEY=your_api_key
STEAM_ID=your_steam_id
```

### Cloudflare R2 (S3)

Хранилище кэшированных изображений (`/api/img`) и пользовательских аватаров (`/api/avatar/:userId`) в продакшене (локально для `bun dev` используется RustFS из `docker-compose.dev.yml`).

1. В панели Cloudflare R2 создайте два бакета: `images` и `avatars` (или задайте свои имена через `S3_BUCKET_IMAGES` / `S3_BUCKET_AVATARS`).
2. Создайте **R2 API Token** с правами **Object Read & Write** на эти бакеты.
3. Укажите endpoint и ключи в `deploy/kubernetes/secrets/gmd-env.sops.yaml` (или в `backend/.env`):

```env
S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
S3_REGION=auto
S3_ACCESS_KEY_ID=your_r2_access_key_id
S3_SECRET_ACCESS_KEY=your_r2_secret_access_key
S3_BUCKET_IMAGES=images
S3_BUCKET_AVATARS=avatars
```

### Артефакты (Cloudflare Worker)

Просмотр и удаление HTML-артефактов в Студии (`/studio/artifacts`) через management API `artifacts.le-xot.dev`:

```env
ARTIFACTS_API_URL=https://artifacts.le-xot.dev
ARTIFACTS_API_TOKEN=your_bearer_token
```

### Open-Meteo (погода)

Виджет погоды на главной странице и ежедневная рассылка прогноза в Telegram работают через [Open-Meteo](https://open-meteo.com/) (API-ключ не требуется). Для виджета на главной задайте координаты и название города в `backend/.env`:

```env
WEATHER_LAT=your_latitude
WEATHER_LON=your_longitude
WEATHER_CITY=Уфа
```

### Kinobox

Внешний сервис для просмотра контента по сгенерированным watch-ссылкам.

Поддерживаемые источники (парсер в `backend/src/modules/records-providers/records-providers.service.ts`):

| Хосты                                            | Пути                                               |
| ------------------------------------------------ | -------------------------------------------------- |
| `kinopoisk.ru`                                   | `/film/<id>`, `/series/<id>`                       |
| `shikimori.one`, `shikimori.io`                  | `/animes/<id>`                                     |
| `imdb.com`                                       | `/title/<tt-id>`                                   |
| `igdb.com`                                       | `/games/<slug>`                                    |
| `store.steampowered.com`, `steamcommunity.com`   | `/app/<id>`, `/agecheck/app/<id>`                  |
| `kinobox.in`, `tv.kinohub.vip`, `on.kinohub.vip` | `/movie/<id>`, `/shikimori/<id>`, `/shikimor/<id>` |

Генерация watch-ссылок возвращает каноничные URL Kinobox: `https://kinobox.in/movie/<id>` или `https://kinobox.in/shikimori/<id>`. Для смены каноничного хоста обновите `frontend/src/utils/generate-watch-link.ts`.

### TWIR

Вебхуки от внешнего TWIR-бота. Защищены API-ключом: `x-api-key` сверяется через `secretsMatch` в `backend/src/utils/secrets.ts` (сравнение в постоянном времени).

```env
TWIR_API=your_api_key
```
