#!/usr/bin/env bash
# Классифицирует список изменённых файлов из stdin (формат `git diff --name-only`)
# в булевы цели CI/CD. Флаг `--all` включает все цели (фолбэк, когда нет базового коммита).
# Выводит пары `key=true|false` в формате GITHUB_OUTPUT.
set -euo pipefail

infra=false
migrations=false
backend=false
frontend=false
scripts=false
typecheck_frontend=false
deploy_migrations=false
deploy_backend=false
deploy_frontend=false

if [ "${1:-}" = "--all" ]; then
  infra=true
  migrations=true
  backend=true
  frontend=true
  scripts=true
  typecheck_frontend=true
  deploy_migrations=true
  deploy_backend=true
  deploy_frontend=true
else
  while IFS= read -r path; do
    [ -z "$path" ] && continue
    case "$path" in
      # Документация и агентские инструкции исключены из Docker-контекста (.dockerignore)
      # и не влияют на сборку или тесты.
      AGENTS.md | */AGENTS.md | README*.md | docs/*)
        ;;
      docker-compose.infra.yml | deploy/kubernetes/*)
        infra=true
        ;;
      docker-compose.yml)
        deploy_backend=true
        deploy_frontend=true
        ;;
      secrets/*.enc.env)
        infra=true
        deploy_backend=true
        deploy_frontend=true
        ;;
      database/*)
        migrations=true
        backend=true
        typecheck_frontend=true
        deploy_migrations=true
        deploy_backend=true
        ;;
      backend/*)
        backend=true
        typecheck_frontend=true
        deploy_backend=true
        ;;
      frontend/*)
        frontend=true
        typecheck_frontend=true
        deploy_frontend=true
        ;;
      scripts/smoke-test.sh)
        scripts=true
        backend=true
        frontend=true
        ;;
      scripts/* | .oxlintrc.json | .oxfmtrc.json | .editorconfig | .githooks/* | .agents/*)
        scripts=true
        ;;
      package.json)
        migrations=true
        backend=true
        frontend=true
        scripts=true
        typecheck_frontend=true
        deploy_migrations=true
        deploy_backend=true
        deploy_frontend=true
        ;;
      contract/* | bun.lock | bunfig.toml | .dockerignore)
        migrations=true
        backend=true
        frontend=true
        typecheck_frontend=true
        deploy_migrations=true
        deploy_backend=true
        deploy_frontend=true
        ;;
      .github/workflows/* | .github/actions/*)
        migrations=true
        backend=true
        frontend=true
        scripts=true
        typecheck_frontend=true
        ;;
    esac
  done
fi

printf 'infra=%s\n' "$infra"
printf 'migrations=%s\n' "$migrations"
printf 'backend=%s\n' "$backend"
printf 'frontend=%s\n' "$frontend"
printf 'scripts=%s\n' "$scripts"
printf 'typecheck_frontend=%s\n' "$typecheck_frontend"
printf 'deploy_migrations=%s\n' "$deploy_migrations"
printf 'deploy_backend=%s\n' "$deploy_backend"
printf 'deploy_frontend=%s\n' "$deploy_frontend"
