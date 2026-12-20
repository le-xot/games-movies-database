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
  if ! [[ "$pkg" =~ ^[a-zA-Z0-9._-]+$ ]]; then
    echo "Invalid package name: ${pkg}" >&2
    failed=1
    continue
  fi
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

  to_delete="$(printf '%s\n' "$versions_jsonl" | bun -e '
const keep = Number(process.argv[1]);
const input = await Bun.stdin.text();
const versions = input
  .split("\n")
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => JSON.parse(line));

if (versions.length <= 1) process.exit(0);

versions.sort((a, b) =>
  String(b.updated_at || b.created_at || "").localeCompare(
    String(a.updated_at || a.created_at || ""),
  ),
);

const getTags = (v) => v?.metadata?.container?.tags ?? [];
const untagged = versions.filter((v) => getTags(v).length === 0);
const tagged = versions.filter((v) => getTags(v).length > 0);
const oldTagged = tagged.slice(keep).filter((v) => !getTags(v).includes("latest"));

const seen = new Set();
let candidates = [];
for (const v of [...untagged, ...oldTagged]) {
  if (!seen.has(v.id)) {
    seen.add(v.id);
    candidates.push(v);
  }
}

// Никогда не удаляем последнюю оставшуюся версию пакета.
if (candidates.length === versions.length) {
  candidates = candidates.slice(1);
}

for (const v of candidates) {
  const tags = getTags(v);
  const label = tags.length > 0 ? tags.join(",") : "<untagged>";
  console.log(`${v.id}\t${label}`);
}
' "$KEEP_VERSIONS")"

  if [ -z "$to_delete" ]; then
    echo "  nothing to delete"
    continue
  fi

  deleted=0
  while IFS=$'\t' read -r vid tags; do
    [ -z "$vid" ] && continue
    if ! [[ "$vid" =~ ^[0-9]+$ ]]; then
      echo "  skipping invalid version id: ${vid}" >&2
      failed=1
      continue
    fi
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
