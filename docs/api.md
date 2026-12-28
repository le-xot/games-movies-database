# API

Базовый путь — `/api`. Swagger/OpenAPI нет и не планируется: типы фронта выводятся из роутов
Elysia через Eden (`import type { App }`). Этот файл — справочник для ручной отладки и внешних
потребителей; источник правды всё равно в `backend/src/gateway/*.ts`.

## Соглашения

- Формат — JSON (`content-type: application/json`), кроме `/api/img`, `/api/avatar/:userId`,
  `/api/prints/covers/:coverId` и `/api/prints/files/:fileId/download` (бинарные ответы)
- Даты — ISO-строки (`2026-10-26T12:00:00.000Z`), не Unix-время
- Аутентификация — httpOnly cookie `token` (JWT), выставляется OAuth-callback'ами
- Ошибки — единый конверт:

  ```json
  { "statusCode": 400, "message": "…", "error": "Bad Request" }
  ```

  `message` может быть строкой или массивом строк (ошибки валидации схемы).

### Доступ

| Метка     | Что значит                                                                                                             |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| `public`  | без авторизации; если cookie есть, ответ может быть персонализирован                                                   |
| `user`    | нужен валидный JWT (`requireUser` + роль из `USER_ROLES` / `RATER_ROLES`)                                              |
| `admin`   | нужен JWT с ролью `ADMIN`                                                                                              |
| `api-key` | заголовок `x-api-key` со значением `TWIR_API` (`/twir/*`), сравнение в постоянном времени                              |
| `secret`  | заголовок `x-telegram-bot-api-secret-token` со значением `TELEGRAM_BOT_WEBHOOK_SECRET`, сравнение в постоянном времени |

Нарушение доступа: `401` без cookie, `403` при недостаточной роли.

### Лимиты

Фикс-окно 60 секунд, ключ `rl:{METHOD} {path}:{ip}` (путь из `ctx.route`, параметры не попадают), IP берётся из `X-Real-Ip` (или последнего хопа `X-Forwarded-For` от reverse proxy). Роут закрывает `rateLimitGuard`.

| Пресет           | Запросов в минуту | Где                                        |
| ---------------- | ----------------- | ------------------------------------------ |
| `public`         | 1000              | чтение                                     |
| `auth`           | 5                 | OAuth-редиректы и logout                   |
| `write`          | 20                | создание/изменение/удаление                |
| `like`           | 60                | лайки и оценки                             |
| `cocktailBar`    | 120               | автосохранение бара коктейлей              |
| `suggestion`     | 20                | создание предложки                         |
| `img`            | 3000              | `/api/img`                                 |
| `twir`           | 120               | TWIR-вебхуки                               |
| `wordlePractice` | 120               | тренировка Wordle                          |
| `telegramWebApp` | 20                | вход из Telegram Mini App                  |
| `weatherTest`    | 5                 | тестовая отправка сводки погоды в Telegram |
| `printDownload`  | 60                | скачивание билд-файлов 3D-мастерской       |

Превышение — `429` с конвертом ошибки и заголовком `retry-after`.

## Служебные

| Метод | Путь            | Доступ | Лимит  | Назначение                                                   |
| ----- | --------------- | ------ | ------ | ------------------------------------------------------------ |
| `GET` | `/health`       | public | public | публичная проверка доступности (`{ "status": "ok" }`)        |
| `GET` | `/health/live`  | public | нет    | liveness: процесс жив, без проверки БД и rate-limit          |
| `GET` | `/health/ready` | public | нет    | readiness: готовность принимать трафик (Postgres + не drain) |

`/health/live` используется Kubernetes `livenessProbe`, а `/health/ready` — `readinessProbe`, активной проверкой Traefik и post-deploy проверкой.

## Сессия и аккаунт

| Метод    | Путь                       | Доступ | Лимит  | Описание                                           |
| -------- | -------------------------- | ------ | ------ | -------------------------------------------------- |
| `GET`    | `/auth/me`                 | user   | public | текущий пользователь                               |
| `PATCH`  | `/auth/me`                 | user   | write  | смена ника                                         |
| `DELETE` | `/auth/me`                 | user   | write  | удаление аккаунта                                  |
| `POST`   | `/auth/logout`             | public | auth   | снять cookie `token`                               |
| `GET`    | `/auth/accounts`           | user   | public | привязанные провайдеры                             |
| `DELETE` | `/auth/accounts/:platform` | user   | write  | отвязать `TWITCH` / `KICK` / `TELEGRAM` / `GITHUB` |
| `POST`   | `/auth/me/avatar`          | user   | write  | загрузка аватара (multipart, до 5 МиБ)             |
| `DELETE` | `/auth/me/avatar`          | user   | write  | сброс на дефолтный аватар                          |
| `GET`    | `/auth/me/customization`   | user   | public | выбранная рамка и список открытых                  |
| `PATCH`  | `/auth/me/customization`   | user   | write  | рамка аватара (только открытая)                    |
| `GET`    | `/auth/merge/pending`      | user   | write  | превью незавершённого объединения двух аккаунтов   |
| `POST`   | `/auth/merge/confirm`      | user   | auth   | подтвердить объединение, выбрать основной, JWT     |
| `DELETE` | `/auth/merge/pending`      | user   | write  | отменить незавершённое объединение                 |

## OAuth

| Метод  | Путь                           | Доступ | Лимит          | Описание                                      |
| ------ | ------------------------------ | ------ | -------------- | --------------------------------------------- |
| `GET`  | `/auth/twitch`                 | public | auth           | 302 на Twitch                                 |
| `GET`  | `/auth/twitch/link`            | user   | auth           | привязка Twitch к текущему аккаунту           |
| `POST` | `/auth/twitch/callback`        | public | auth           | обмен `code` на токен, ставит cookie          |
| `POST` | `/auth/twitch/link`            | user   | auth           | завершение привязки                           |
| `GET`  | `/auth/kick`                   | public | auth           | 302 на Kick (PKCE)                            |
| `GET`  | `/auth/kick/link`              | user   | auth           | привязка Kick                                 |
| `POST` | `/auth/kick/callback`          | public | auth           | обмен `code` + `code_verifier`                |
| `POST` | `/auth/kick/link`              | user   | auth           | завершение привязки                           |
| `GET`  | `/auth/github`                 | public | auth           | 302 на GitHub (PKCE)                          |
| `GET`  | `/auth/github/link`            | user   | auth           | привязка GitHub                               |
| `POST` | `/auth/github/callback`        | public | auth           | обмен `code` + `code_verifier`                |
| `POST` | `/auth/github/link`            | user   | auth           | завершение привязки                           |
| `GET`  | `/auth/telegram`               | public | auth           | 302 на Telegram OIDC (PKCE)                   |
| `GET`  | `/auth/telegram/link`          | user   | auth           | привязка Telegram                             |
| `GET`  | `/auth/telegram/oidc/callback` | public | auth           | вход или привязка, редирект на фронт          |
| `POST` | `/auth/telegram/webapp`        | public | telegramWebApp | вход из Mini App: `initData` → cookie `token` |

OAuth-callback'и провайдеров (`TWITCH_CALLBACK_URL`, `KICK_CALLBACK_URL`, `GITHUB_CALLBACK_URL`)
указывают на **фронтовые** страницы `/auth/callback/{twitch,kick,github}` — они забирают
`code`/`state` из URL и делают POST на бэкенд. `TELEGRAM_OIDC_REDIRECT_URI` — наоборот, бэкендовый
`/api/auth/telegram/oidc/callback`.

## Записи медиатеки

| Метод    | Путь                  | Доступ | Лимит  | Описание                                                                                                     |
| -------- | --------------------- | ------ | ------ | ------------------------------------------------------------------------------------------------------------ |
| `GET`    | `/records`            | public | public | список с фильтрами `page`, `limit`, `orderBy`, `direction`, `status[]`, `type`, `genre`, `grade[]`, `search` |
| `GET`    | `/records/:id`        | admin  | public | одна запись                                                                                                  |
| `POST`   | `/records/link`       | admin  | write  | создать из ссылки (Кинопоиск, Shikimori, IMDb, IGDB, Steam, Kinobox)                                         |
| `PATCH`  | `/records/:id`        | admin  | write  | изменить запись                                                                                              |
| `PATCH`  | `/records/:id/poster` | admin  | write  | обновить постер                                                                                              |
| `DELETE` | `/records/:id`        | admin  | write  | удалить запись                                                                                               |

## Оценки и лайки

| Метод    | Путь                 | Доступ | Лимит  | Описание                 |
| -------- | -------------------- | ------ | ------ | ------------------------ |
| `PUT`    | `/ratings/:recordId` | user   | like   | поставить/сменить оценку |
| `DELETE` | `/ratings/:recordId` | user   | like   | снять оценку             |
| `GET`    | `/ratings/my`        | user   | public | свои оценки              |
| `GET`    | `/ratings/users/:id` | public | public | оценки пользователя      |
| `GET`    | `/ratings/friends`   | public | public | сводка по друзьям        |
| `POST`   | `/likes`             | user   | like   | лайкнуть запись          |
| `DELETE` | `/likes/:recordId`   | user   | like   | убрать лайк              |

## Предложения

| Метод    | Путь                 | Доступ | Лимит      | Описание                               |
| -------- | -------------------- | ------ | ---------- | -------------------------------------- |
| `GET`    | `/suggestions`       | public | public     | список предложек                       |
| `GET`    | `/suggestions/rules` | public | public     | правила приёма советов по жанрам       |
| `PATCH`  | `/suggestions/rules` | admin  | write      | включить/выключить приём советов жанра |
| `POST`   | `/suggestions`       | user   | suggestion | предложить контент по ссылке           |
| `DELETE` | `/suggestions/:id`   | user   | write      | удалить свою предложку                 |

## Пользователи

| Метод    | Путь                  | Доступ | Лимит  | Описание                                  |
| -------- | --------------------- | ------ | ------ | ----------------------------------------- |
| `GET`    | `/users`              | admin  | public | список пользователей с `accounts` (админ) |
| `GET`    | `/users/owner`        | public | public | профиль админа (владельца)                |
| `GET`    | `/users/:id`          | admin  | public | карточка пользователя                     |
| `GET`    | `/users/:id/accounts` | admin  | public | привязки пользователя                     |
| `DELETE` | `/users/:id`          | admin  | write  | удалить пользователя                      |
| `POST`   | `/users/:id/merge`    | admin  | write  | склеить аккаунты                          |

## Статистика, очередь, лимиты

| Метод  | Путь             | Доступ | Лимит  | Описание                     |
| ------ | ---------------- | ------ | ------ | ---------------------------- |
| `GET`  | `/stats/records` | public | public | агрегаты кладовки            |
| `GET`  | `/queue`         | public | public | очередь: `{ games, videos }` |
| `GET`  | `/limits`        | admin  | public | текущие лимиты               |
| `POST` | `/limits`        | admin  | write  | изменить лимит предложек     |

## Steam (админ)

| Метод  | Путь            | Доступ | Лимит  | Описание                    |
| ------ | --------------- | ------ | ------ | --------------------------- |
| `GET`  | `/steam/games`  | admin  | public | библиотека Steam            |
| `POST` | `/steam/import` | admin  | write  | импорт выбранных игр (IGDB) |

## Артефакты (админ)

| Метод    | Путь             | Доступ | Лимит  | Описание                                                      |
| -------- | ---------------- | ------ | ------ | ------------------------------------------------------------- |
| `GET`    | `/artifacts`     | admin  | public | список артефактов на Cloudflare (`limit`, `cursor`)           |
| `DELETE` | `/artifacts/:id` | admin  | write  | удалить артефакт с Cloudflare Worker (`artifacts.le-xot.dev`) |

## Wordle

| Метод   | Путь                       | Доступ | Лимит          | Описание                                        |
| ------- | -------------------------- | ------ | -------------- | ----------------------------------------------- |
| `GET`   | `/wordle/state`            | user   | public         | состояние дня                                   |
| `POST`  | `/wordle/guess`            | user   | write          | попытка                                         |
| `GET`   | `/wordle/stats`            | user   | public         | личная статистика                               |
| `GET`   | `/wordle/leaderboard`      | public | public         | лидерборд дня                                   |
| `GET`   | `/wordle/practice`         | public | public         | состояние тренировки (гость по cookie или user) |
| `POST`  | `/wordle/practice`         | public | wordlePractice | начать тренировку                               |
| `POST`  | `/wordle/practice/guess`   | public | wordlePractice | попытка в тренировке                            |
| `POST`  | `/wordle/practice/give-up` | public | wordlePractice | сдаться в тренировке и раскрыть слово           |
| `GET`   | `/wordle/notifications`    | user   | public         | статус подписки                                 |
| `PATCH` | `/wordle/notifications`    | user   | write          | вкл/выкл и время слотов (МСК)                   |

## Погода и Telegram-уведомления

| Метод    | Путь                             | Доступ | Лимит       | Описание                                                                              |
| -------- | -------------------------------- | ------ | ----------- | ------------------------------------------------------------------------------------- |
| `GET`    | `/weather`                       | public | public      | текущая погода для виджета на главной (`503`, пока кэш не прогрет)                    |
| `POST`   | `/telegram/notifications/link`   | user   | write       | единый deep-link для привязки Telegram-чата к аккаунту                                |
| `DELETE` | `/telegram/notifications`        | user   | write       | отвязать Telegram-чат от уведомлений аккаунта                                         |
| `GET`    | `/weather/cities?q=...`          | user   | public      | поиск города (Open-Meteo Geocoding, язык `ru`)                                        |
| `GET`    | `/weather/notifications`         | user   | public      | статус и настройки ежедневной рассылки погоды                                         |
| `PATCH`  | `/weather/notifications`         | user   | write       | обновить `enabled`, `extended`, `cityId` (проверка на сервере), `sendTime`            |
| `POST`   | `/weather/notifications/test`    | user   | weatherTest | отправить сегодняшнюю сводку погоды в Telegram сейчас                                 |
| `POST`   | `/weather/notifications/preview` | admin  | write       | тест генерации сводки (`city`/`cityId`, `date`, `focus`, `extended`, `send`) в ответе |

### Telegram Mini App

`/tg/wordle` — та же игра в оболочке без сайтовой шапки и сайдбара. Открывается из бота
командой `/wordle` (кнопка `web_app`) и кнопкой меню рядом с полем ввода; кнопка `web_app`
требует https-адрес в `APP_PUBLIC_URL`, иначе бот ведёт на обычную `/wordle`.

Напоминания живут отдельными командами: `/wordle_notification` — включить,
`/wordle_notification_off` — выключить.

Вход: `POST /api/auth/telegram/webapp` с подписанным `initData` из `Telegram.WebApp`.
Сервер проверяет HMAC по `TELEGRAM_BOT_TOKEN`, свежесть `auth_date` (сутки) и ставит тот же
`httpOnly` cookie `token`, что и OIDC-вход. Без `initData` (прямой заход по адресу) страница
перебрасывает на `/wordle`.

> Входящий вебхук бота (`TELEGRAM_BOT_WEBHOOK_URL`) принимает `POST /telegram/webhook`:
> секрет приходит в заголовке `x-telegram-bot-api-secret-token`, при незаданном секрете
> роут закрыт (401). Разбор апдейтов — grammY (`TelegramBotService.handleUpdate`),
> бот слушает `message` и `callback_query`. См. `backend/src/gateway/telegram.ts`.

## Коктейли

| Метод  | Путь                 | Доступ | Лимит       | Описание                                   |
| ------ | -------------------- | ------ | ----------- | ------------------------------------------ |
| `GET`  | `/cocktails/catalog` | public | public      | каталог ингредиентов по полкам             |
| `POST` | `/cocktails/match`   | public | public      | подбор коктейлей по имеющимся ингредиентам |
| `GET`  | `/cocktails/bar`     | user   | public      | сохранённый бар пользователя               |
| `PUT`  | `/cocktails/bar`     | user   | cocktailBar | полная замена бара                         |

`GET /cocktails/catalog` → `{ shelves: [{ id, title, ingredients: [{ id, name }] }] }`; полки идут
в порядке `IngredientCategory`, пустые не отдаются.

`POST /cocktails/match` — тело `{ "ingredientIds": string[], "maxMissing": 0..50 }` (до 300 id),
ответ — **массив** коктейлей (`CocktailDTO`), отсортированный по числу недостающих
`CORE`-ингредиентов, затем по имени. `maxMissing` ограничивает только `CORE`: недостающий `EXTRA`
попадает в `missingExtra`, но коктейль не выбрасывает. Пустой набор при `maxMissing = 0` даёт
пустой массив, а не 404; при `maxMissing > 0` в выдачу попадут и коктейли, которые пока не собрать.
Команда бота `/bar` и подбор на странице используют `0..3`; поиск по справочнику запрашивает `50`,
чтобы находить коктейли независимо от фильтра докупки.

`GET /cocktails/bar` и `PUT /cocktails/bar` — один конверт `{ "ingredientIds": string[] }`.
`PUT` заменяет бар целиком: дубликаты схлопываются, неизвестный id — `400`.

> Команда бота `/bar [0-3]` — тонкий клиент: читает сохранённый бар и отдаёт результат матчинга
> (аргумент — `maxMissing`, по умолчанию `0`). Требует привязанного Telegram-аккаунта: без привязки
> бот присылает кнопку на сайт, при пустом баре — подсказку заполнить его и ту же кнопку. См.
> `backend/src/modules/cocktail/cocktail-bot.service.ts`.

## 3D-мастерская

| Метод    | Путь                             | Доступ | Лимит         | Описание                                                                      |
| -------- | -------------------------------- | ------ | ------------- | ----------------------------------------------------------------------------- |
| `GET`    | `/prints/folders`                | public | public        | список папок с количеством карточек                                           |
| `POST`   | `/prints/folders`                | admin  | write         | создать папку                                                                 |
| `PATCH`  | `/prints/folders/:id`            | admin  | write         | переименовать / переместить / изменить порядок папки                          |
| `DELETE` | `/prints/folders/:id`            | admin  | write         | удалить пустую папку (`409 Conflict`, если внутри есть подпапки или карточки) |
| `GET`    | `/prints`                        | public | public        | список карточек (`folderId`, `includeSubfolders`, `search`)                   |
| `GET`    | `/prints/:id`                    | public | public        | карточка с обложками и билд-файлами                                           |
| `POST`   | `/prints`                        | admin  | write         | создать карточку                                                              |
| `PATCH`  | `/prints/:id`                    | admin  | write         | редактировать / перенести карточку                                            |
| `DELETE` | `/prints/:id`                    | admin  | write         | удалить карточку вместе с обложками и файлами в S3                            |
| `POST`   | `/prints/:id/covers`             | admin  | write         | загрузить обложку (`multipart/form-data`, WebP 4:3 до 1200×900)               |
| `PATCH`  | `/prints/:id/covers/order`       | admin  | write         | изменить порядок обложек (первая — главная)                                   |
| `DELETE` | `/prints/:id/covers/:coverId`    | admin  | write         | удалить обложку                                                               |
| `GET`    | `/prints/covers/:coverId`        | public | img           | отдача обложки WebP (бинарный ответ, `ETag` / `304`, `immutable`)             |
| `POST`   | `/prints/:id/files`              | admin  | write         | загрузить билд-файл (`multipart/form-data`, до 50 МиБ)                        |
| `DELETE` | `/prints/:id/files/:fileId`      | admin  | write         | удалить билд-файл                                                             |
| `GET`    | `/prints/files/:fileId/download` | public | printDownload | скачать билд-файл (`Content-Disposition: attachment`, `nosniff`)              |

## Медиа и TWIR

| Метод  | Путь                | Доступ  | Лимит  | Описание                                                  |
| ------ | ------------------- | ------- | ------ | --------------------------------------------------------- |
| `GET`  | `/img`              | public  | img    | прокси и ресайз изображений (бинарный ответ)              |
| `GET`  | `/avatar/:userId`   | public  | public | аватар пользователя (бинарный ответ)                      |
| `POST` | `/twir/suggestion`  | api-key | twir   | вебхук внешнего бота                                      |
| `POST` | `/telegram/webhook` | secret  | public | апдейты Telegram-бота (`x-telegram-bot-api-secret-token`) |

## WebSocket

`ws(s)://<host>/ws`. Клиент ничего не отправляет — только слушает. Кадры:

```json
{ "event": "update-records", "payload": { "id": 42, "action": "updated", "genre": "GAME" } }
```

| Событие              | Payload                                                       |
| -------------------- | ------------------------------------------------------------- |
| `update-records`     | `{ id, action: 'created' \| 'updated' \| 'deleted', genre? }` |
| `update-suggestions` | `{ id, action }`                                              |
| `update-queue`       | `{ id, action }`                                              |
| `update-likes`       | `{ recordId, userId, action: 'created' \| 'deleted' }`        |
| `update-ratings`     | `{ recordId, userId, grade, action }`                         |
| `update-users`       | `{ userId, action }`                                          |
| `update-wordle`      | `{ date, userId, action: 'finished' }`                        |

Типы и `parseWsMessage` — `contract/src/ws.ts` и `contract/src/ws-message.ts`. После реконнекта
фронт догоняет состояние запросами, а не рассчитывает на пропущенные кадры.
