# Playbook: Feature / New Domain

Цель — спроектировать форму данных и границы до кода, не плодя дубликаты и обходные пути.

## Шаги

1. **Форма данных и границы до кода (_Model the Domain_).**
   - Назови типы, состояние и единственного владельца каждого понятия (`contract/src/enums.ts`, `genre-registry.ts`, `record-vocabulary.ts`, `storage-keys.ts`, `ROUTE_TABLE`).
   - Если есть эмпирическая развилка (поведение библиотеки/запроса/вёрстки) — проверь её коротким тестом вместо догадок.
2. **Последовательность слоёв (снизу вверх).**
   - `contract/src/` — общие enum'ы, WS-события, чистые хелперы (пакет без зависимостей).
   - `database/src/schema/` — таблицы, `uniqueIndex()` (не `.unique()`), затем `bun db:generate`.
   - `backend/src/modules/<домен>/` — доменный сервис (без прямого доступа к БД) + репозиторий через `DrizzleService`.
   - `backend/src/gateway/<домен>.ts` — порт, TypeBox-схемы (`t.Enum`, без `t.Unsafe`), порядок `rateLimitGuard → auth → роли`.
   - `backend/src/server/wiring/` + `backend/src/server/container.ts` + `backend/src/gateway/index.ts` — связывание через `lifecycle.add(...)`.
   - `frontend/src/` — через Eden (`@/lib/api`), без кодогена; новый маршрут добавить в `router-paths.ts`, `router.ts` и `frontend/server/page-meta.ts`.
   - `docs/api.md` — обновить таблицу маршрутов и лимитов (проверяется тестом паритета).
3. **Тесты поведения, не реализации.**
   - Покрой гейтвей-тестом (`gateway/__tests__/`), доменным спеком и при работе с БД — интеграционным спеком.
   - Убедись, что тест упадёт, если ключевая функция вернёт `undefined` / пустой результат.
4. **Финальный гейт.**
   - `bun run verify --affected` (или полный `bun run verify` при правках контракта/схемы).
   - Для живой runtime-проверки API/WS/БД — `.agents/skills/verify-gmd/SKILL.md`; если пользователь просит проверить UI в браузере — `docs/playbooks/prove-ui.md`.
   - По завершении работы — скилл `$deslop`; по запросу пользователя — `$review` (или `$review --adversarial` / `$blast-radius` для рискованных изменений).
