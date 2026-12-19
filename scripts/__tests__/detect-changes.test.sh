#!/usr/bin/env bash
# Tests for scripts/detect-changes.sh.
# Run: bash scripts/__tests__/detect-changes.test.sh
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$REPO_ROOT/scripts/detect-changes.sh"
failures=0

pass() { echo "ok - $1"; }
fail() { echo "not ok - $1"; failures=$((failures + 1)); }

assert_outputs() {
  local name="$1"
  local input="$2"
  shift 2

  local actual
  if [ "$input" = "--all" ]; then
    actual="$(bash "$SCRIPT" --all)"
  else
    actual="$(printf '%s\n' "$input" | bash "$SCRIPT")"
  fi

  local expected
  expected="$(printf '%s\n' "$@")"

  if [ "$actual" = "$expected" ]; then
    pass "$name"
  else
    fail "$name"
    printf '  expected:\n%s\n  actual:\n%s\n' "$expected" "$actual" >&2
  fi
}

# 1. Только документация и AGENTS.md не триггерят сборки и деплой
assert_outputs "docs and AGENTS.md trigger nothing" \
  $'README.md\ndocs/deploy.md\nAGENTS.md\nfrontend/src/AGENTS.md\nbackend/src/server/AGENTS.md' \
  infra=false migrations=false backend=false frontend=false scripts=false \
  typecheck_frontend=false deploy_migrations=false deploy_backend=false deploy_frontend=false

# 2. Только frontend: билдится и деплоится только frontend, backend и migrations не трогаются
assert_outputs "frontend-only skips backend and migrations" \
  $'frontend/src/app.vue\nfrontend/vite.config.ts' \
  infra=false migrations=false backend=false frontend=true scripts=false \
  typecheck_frontend=true deploy_migrations=false deploy_backend=false deploy_frontend=true

# 3. Только backend: frontend не билдится и не деплоится, но его typecheck прогоняется (Eden)
assert_outputs "backend-only skips frontend build but runs frontend typecheck" \
  $'backend/src/gateway/records.ts' \
  infra=false migrations=false backend=true frontend=false scripts=false \
  typecheck_frontend=true deploy_migrations=false deploy_backend=true deploy_frontend=false

# 4. database/*: миграции + backend + frontend typecheck, без сборки и деплоя frontend
assert_outputs "database changes trigger migrations and backend only" \
  $'database/src/schema/records.ts' \
  infra=false migrations=true backend=true frontend=false scripts=false \
  typecheck_frontend=true deploy_migrations=true deploy_backend=true deploy_frontend=false

# 5. contract/* и корневые зависимости: все три цели
assert_outputs "contract changes trigger all app targets" \
  $'contract/src/enums.ts' \
  infra=false migrations=true backend=true frontend=true scripts=false \
  typecheck_frontend=true deploy_migrations=true deploy_backend=true deploy_frontend=true

assert_outputs "bun.lock changes trigger all app targets" \
  $'bun.lock' \
  infra=false migrations=true backend=true frontend=true scripts=false \
  typecheck_frontend=true deploy_migrations=true deploy_backend=true deploy_frontend=true

assert_outputs "package.json changes trigger all app targets and script tests" \
  $'package.json' \
  infra=false migrations=true backend=true frontend=true scripts=true \
  typecheck_frontend=true deploy_migrations=true deploy_backend=true deploy_frontend=true

# 6. docker-compose.yml: перевыкатывает backend и frontend без пересборки образов
assert_outputs "docker-compose.yml triggers deploy without image rebuilds" \
  $'docker-compose.yml' \
  infra=false migrations=false backend=false frontend=false scripts=false \
  typecheck_frontend=false deploy_migrations=false deploy_backend=true deploy_frontend=true

# 7. docker-compose.infra.yml и deploy/kubernetes/*: только infra
assert_outputs "docker-compose.infra.yml triggers infra only" \
  $'docker-compose.infra.yml' \
  infra=true migrations=false backend=false frontend=false scripts=false \
  typecheck_frontend=false deploy_migrations=false deploy_backend=false deploy_frontend=false

assert_outputs "deploy/kubernetes manifests trigger infra only" \
  $'deploy/kubernetes/backend.yaml' \
  infra=true migrations=false backend=false frontend=false scripts=false \
  typecheck_frontend=false deploy_migrations=false deploy_backend=false deploy_frontend=false

assert_outputs "deploy/kubernetes SOPS secrets trigger infra only" \
  $'deploy/kubernetes/secrets/gmd-env.sops.yaml' \
  infra=true migrations=false backend=false frontend=false scripts=false \
  typecheck_frontend=false deploy_migrations=false deploy_backend=false deploy_frontend=false

# 7b. secrets/*.enc.env: обновляет infra, backend и frontend без пересборки образов
assert_outputs "secrets/prod.enc.env triggers infra, backend and frontend deploy without rebuilds" \
  $'secrets/prod.enc.env' \
  infra=true migrations=false backend=false frontend=false scripts=false \
  typecheck_frontend=false deploy_migrations=false deploy_backend=true deploy_frontend=true

# 7c. .sops.yaml сам по себе ничего не триггерит
assert_outputs ".sops.yaml triggers nothing" \
  $'.sops.yaml' \
  infra=false migrations=false backend=false frontend=false scripts=false \
  typecheck_frontend=false deploy_migrations=false deploy_backend=false deploy_frontend=false

# 8. scripts/*: только тесты скриптов; scripts/smoke-test.sh ещё и сборки образов без деплоя
assert_outputs "scripts/render-env.sh triggers scripts tests only" \
  $'scripts/render-env.sh' \
  infra=false migrations=false backend=false frontend=false scripts=true \
  typecheck_frontend=false deploy_migrations=false deploy_backend=false deploy_frontend=false

assert_outputs "root lint/format configs, githooks and .agents trigger scripts checks" \
  $'.oxlintrc.json\n.oxfmtrc.json\n.editorconfig\n.githooks/pre-push\n.agents/hooks.json' \
  infra=false migrations=false backend=false frontend=false scripts=true \
  typecheck_frontend=false deploy_migrations=false deploy_backend=false deploy_frontend=false

assert_outputs "scripts/smoke-test.sh triggers image builds without deploy" \
  $'scripts/smoke-test.sh' \
  infra=false migrations=false backend=true frontend=true scripts=true \
  typecheck_frontend=false deploy_migrations=false deploy_backend=false deploy_frontend=false

# 9. Изменения CI-воркфлоу проверяют все тесты и сборки, но не трогают прод
assert_outputs "workflow changes verify all checks and builds without deploy" \
  $'.github/workflows/ci.yaml' \
  infra=false migrations=true backend=true frontend=true scripts=true \
  typecheck_frontend=true deploy_migrations=false deploy_backend=false deploy_frontend=false

# 10. Флаг --all включает всё (фолбэк при отсутствии базового коммита)
assert_outputs "--all enables every target" \
  "--all" \
  infra=true migrations=true backend=true frontend=true scripts=true \
  typecheck_frontend=true deploy_migrations=true deploy_backend=true deploy_frontend=true

if [ "$failures" -ne 0 ]; then
  echo "$failures test(s) failed" >&2
  exit 1
fi
