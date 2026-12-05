#!/usr/bin/env bash
# Tests for scripts/cleanup-ghcr.sh.
# Run: bash scripts/__tests__/cleanup-ghcr.test.sh
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPT="$REPO_ROOT/scripts/cleanup-ghcr.sh"
failures=0

pass() { echo "ok - $1"; }
fail() { echo "not ok - $1"; failures=$((failures + 1)); }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin"

export GH_LOG="$work/gh.log"
export GH_FIXTURE="$work/versions.json"

cat > "$work/bin/gh" <<'EOF'
#!/usr/bin/env bash
printf 'gh %s\n' "$*" >> "$GH_LOG"
if [ "$1" = "api" ]; then
  shift
  method="GET"
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --method) method="$2"; shift 2 ;;
      --paginate) shift ;;
      --jq) jq_filter="$2"; shift 2 ;;
      *) endpoint="$1"; shift ;;
    esac
  done
  if [ "$method" = "DELETE" ]; then
    exit 0
  fi
  bun -e '
const items = await Bun.file(process.argv[1]).json();
for (const item of items) console.log(JSON.stringify(item));
' "$GH_FIXTURE"
fi
EOF
chmod +x "$work/bin/gh"

cat > "$GH_FIXTURE" <<'EOF'
[
  {"id": 105, "updated_at": "2026-12-05T10:00:00Z", "metadata": {"container": {"tags": ["sha-5"]}}},
  {"id": 104, "updated_at": "2026-12-04T10:00:00Z", "metadata": {"container": {"tags": ["sha-4"]}}},
  {"id": 103, "updated_at": "2026-12-03T10:00:00Z", "metadata": {"container": {"tags": []}}},
  {"id": 102, "updated_at": "2026-12-02T10:00:00Z", "metadata": {"container": {"tags": ["sha-2"]}}},
  {"id": 101, "updated_at": "2026-12-01T10:00:00Z", "metadata": {"container": {"tags": ["latest", "sha-1"]}}},
  {"id": 100, "updated_at": "2026-11-30T10:00:00Z", "metadata": {"container": {"tags": ["sha-0"]}}}
]
EOF

# 1. KEEP_VERSIONS=2: оставляет 2 самых свежих тегированных (105, 104) + защищённый latest (101);
#    удаляет untagged (103) и старые тегированные (102, 100).
: > "$GH_LOG"
if PATH="$work/bin:$PATH" OWNER=le-xot KEEP_VERSIONS=2 bash "$SCRIPT" games-movies-database-backend >/dev/null; then
  pass "deletes old and untagged versions while protecting latest"
else
  fail "deletes old and untagged versions while protecting latest"
fi

log="$(cat "$GH_LOG")"
for deleted_id in 103 102 100; do
  if printf '%s\n' "$log" | grep -Fq "DELETE users/le-xot/packages/container/games-movies-database-backend/versions/${deleted_id}"; then
    pass "deleted expected version ${deleted_id}"
  else
    fail "expected deletion of version ${deleted_id}"
  fi
done

for kept_id in 105 104 101; do
  if printf '%s\n' "$log" | grep -Fq "DELETE users/le-xot/packages/container/games-movies-database-backend/versions/${kept_id}"; then
    fail "must not delete protected version ${kept_id}"
  else
    pass "kept protected version ${kept_id}"
  fi
done

# 2. DRY_RUN=true не шлёт ни одного DELETE
: > "$GH_LOG"
if PATH="$work/bin:$PATH" OWNER=le-xot KEEP_VERSIONS=2 DRY_RUN=true bash "$SCRIPT" games-movies-database-backend >/dev/null; then
  if grep -Fq "DELETE" "$GH_LOG"; then
    fail "dry-run must not call DELETE"
  else
    pass "dry-run performs no DELETE calls"
  fi
else
  fail "dry-run exits 0"
fi

# 3. Единственную оставшуюся версию (даже untagged) не пытаемся удалять
printf '[{"id": 200, "updated_at": "2026-12-05T10:00:00Z", "metadata": {"container": {"tags": []}}}]\n' > "$GH_FIXTURE"
: > "$GH_LOG"
if PATH="$work/bin:$PATH" OWNER=le-xot KEEP_VERSIONS=2 bash "$SCRIPT" games-movies-database-backend >/dev/null; then
  if grep -Fq "DELETE" "$GH_LOG"; then
    fail "must not delete the last remaining version"
  else
    pass "keeps the last remaining version"
  fi
else
  fail "single-version package exits 0"
fi

# 4. Если все версии untagged — оставляем самую свежую, чтобы не удалить последнюю версию пакета
cat > "$GH_FIXTURE" <<'EOF'
[
  {"id": 302, "updated_at": "2026-12-05T12:00:00Z", "metadata": {"container": {"tags": []}}},
  {"id": 301, "updated_at": "2026-12-04T12:00:00Z", "metadata": {"container": {"tags": []}}}
]
EOF
: > "$GH_LOG"
if PATH="$work/bin:$PATH" OWNER=le-xot KEEP_VERSIONS=2 bash "$SCRIPT" games-movies-database-backend >/dev/null; then
  log="$(cat "$GH_LOG")"
  if printf '%s\n' "$log" | grep -Fq "versions/301" && ! printf '%s\n' "$log" | grep -Fq "versions/302"; then
    pass "keeps newest version when all versions are untagged"
  else
    fail "keeps newest version when all versions are untagged"
  fi
else
  fail "all-untagged package exits 0"
fi

# 5. Некорректный KEEP_VERSIONS отклоняется
if PATH="$work/bin:$PATH" OWNER=le-xot KEEP_VERSIONS=0 bash "$SCRIPT" games-movies-database-backend >/dev/null 2>&1; then
  fail "rejects KEEP_VERSIONS=0"
else
  pass "rejects KEEP_VERSIONS=0"
fi

if [ "$failures" -ne 0 ]; then
  echo "$failures test(s) failed" >&2
  exit 1
fi
echo "all tests passed"
