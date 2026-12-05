#!/usr/bin/env bash
# Удаляет старые версии контейнерных образов в GHCR:
# - все untagged-версии (кроме единственной оставшейся версии пакета);
# - тегированные версии старше последних KEEP_VERSIONS (по умолчанию 10),
#   всегда сохраняя версию с тегом `latest`.
#
# Переменные окружения:
#   OWNER          — владелец пакетов (обязательно, например le-xot)
#   OWNER_TYPE     — user (по умолчанию) или org
#   KEEP_VERSIONS  — сколько последних тегированных версий оставить (по умолчанию 10)
#   DRY_RUN        — true, чтобы только вывести список без удаления (по умолчанию false)
#
# Использование:
#   OWNER=le-xot bash scripts/cleanup-ghcr.sh games-movies-database-backend ...
set -euo pipefail

OWNER="${OWNER:-}"
OWNER_TYPE="${OWNER_TYPE:-user}"
KEEP_VERSIONS="${KEEP_VERSIONS:-10}"
DRY_RUN="${DRY_RUN:-false}"

if [ -z "$OWNER" ]; then
  echo "OWNER is required" >&2
  exit 1
fi

if ! [[ "$KEEP_VERSIONS" =~ ^[1-9][0-9]*$ ]]; then
  echo "KEEP_VERSIONS must be a positive integer (got: $KEEP_VERSIONS)" >&2
  exit 1
fi

if [ "$#" -eq 0 ]; then
  echo "Usage: OWNER=<owner> $0 <package> [package ...]" >&2
  exit 1
fi

case "$OWNER_TYPE" in
  user | User) api_prefix="users/${OWNER}" ;;
  org | Organization) api_prefix="orgs/${OWNER}" ;;
  *)
    echo "Unsupported OWNER_TYPE: $OWNER_TYPE" >&2
    exit 1
    ;;
esac

failed=0

for pkg in "$@"; do
  echo "==> Checking GHCR package: ${pkg} (keep=${KEEP_VERSIONS}, dry_run=${DRY_RUN})"

  if ! versions_jsonl="$(gh api --paginate "${api_prefix}/packages/container/${pkg}/versions?per_page=100" --jq '.[]' 2>&1)"; then
    echo "Failed to list versions for ${pkg}: ${versions_jsonl}" >&2
    echo "Hint: проверьте права репозитория в GHCR (Package settings -> Manage Actions access -> Admin)." >&2
    failed=1
    continue
  fi

  if [ -z "$versions_jsonl" ]; then
    echo "  no versions found"
    continue
  fi

  to_delete="$(printf '%s\n' "$versions_jsonl" | python3 -c '
import json, sys

keep = int(sys.argv[1])
versions = [json.loads(line) for line in sys.stdin if line.strip()]
if len(versions) <= 1:
    sys.exit(0)

versions.sort(key=lambda v: v.get("updated_at") or v.get("created_at") or "", reverse=True)

def get_tags(v):
    return ((v.get("metadata") or {}).get("container") or {}).get("tags") or []

untagged = [v for v in versions if not get_tags(v)]
tagged = [v for v in versions if get_tags(v)]
old_tagged = [v for v in tagged[keep:] if "latest" not in get_tags(v)]

seen = set()
candidates = []
for v in untagged + old_tagged:
    vid = v["id"]
    if vid not in seen:
        seen.add(vid)
        candidates.append(v)

# Никогда не удаляем последнюю оставшуюся версию пакета.
if len(candidates) == len(versions):
    candidates = candidates[1:]

for v in candidates:
    tags = get_tags(v)
    label = ",".join(tags) if tags else "<untagged>"
    print(v["id"], label, sep="\t")
' "$KEEP_VERSIONS")"

  if [ -z "$to_delete" ]; then
    echo "  nothing to delete"
    continue
  fi

  deleted=0
  while IFS=$'\t' read -r vid tags; do
    [ -z "$vid" ] && continue
    if [ "$DRY_RUN" = "true" ]; then
      echo "  [dry-run] would delete version ${vid} (${tags})"
      deleted=$((deleted + 1))
      continue
    fi

    if gh api --method DELETE "${api_prefix}/packages/container/${pkg}/versions/${vid}" >/dev/null; then
      echo "  deleted version ${vid} (${tags})"
      deleted=$((deleted + 1))
    else
      echo "  failed to delete version ${vid} (${tags})" >&2
      failed=1
    fi
  done <<< "$to_delete"

  echo "  summary for ${pkg}: ${deleted} version(s) processed"
done

exit "$failed"
