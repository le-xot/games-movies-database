# Технический бэклог

Список отложенных улучшений, заблокированных внешними релизами или требующих возврата позже. После выполнения пункт удаляется отсюда в том же PR.

## Заменить `oxlint` + `tsrs` на встроенный `bun lint --type-aware`

**Статус:** ждём релиз Bun с поддержкой `--runExternalCode` и плагина `vue` в `bun lint`.

### Почему пока нельзя (проверено на Bun 1.5.0)

- Встроенный `bun lint --no-script --type-aware --max-warnings=0` читает `.oxlintrc.json`, но падает на `frontend/tsconfig.json` (`"contentMappers": [{ "package": "@vue/content-mapper", ... }]`) с ошибкой:
  ```text
  error: Invalid tsconfig typescript/tsconfig-error
  note: Content mappers require the '--runExternalCode' command line flag to be enabled.
  ```
- Флаг `--runExternalCode` сейчас работает только в `bun check`, а `bun lint` его пока не принимает (`Invalid option '--runExternalCode'`; передача `bun --runExternalCode lint ...` тоже не пробрасывает его в линтер).
- Встроенный `bun lint` пока не включает плагин `vue` (`note: bun lint has no "vue" rules, so none of them ran`), поэтому переезд без него молча отключил бы 33 `vue/*` правила из `.oxlintrc.json`.

### Как проверить после обновления Bun

```bash
bun lint --help
bun lint --no-script --type-aware --runExternalCode --max-warnings=0
```

### Что сделать, когда заработает

1. Перевести скрипты `"lint"` и `"lint:fix"` в `package.json` с `TSRS_LINT_RUN_EXTERNAL_CODE=1 oxlint ...` на встроенный `bun lint --type-aware` (учесть имя скрипта: `bun lint` запускает npm-скрипт `"lint"`, поэтому при замене проверить вызов через `--no-script` или переименование/вызов).
2. Удалить `oxlint` и `tsrs` из `devDependencies` в корневом `package.json`, обновить `bun.lock` и проверить `"$schema"` в `.oxlintrc.json` (сейчас указывает на `./node_modules/oxlint/configuration_schema.json`).
3. Обновить упоминания `oxlint` в `AGENTS.md`, `backend/src/AGENTS.md`, `docs/architecture.md`, `docs/getting-started.md` и `scripts/stop-verify-hook.ts` (и при необходимости `scripts/verify.ts` / тесты).
4. Прогнать `bun run verify` и удалить этот пункт из `docs/backlog.md`.
