---
name: verify-gmd
description: >-
  Project-local runtime verification playbook for games-movies-database (GMD):
  check local dev stack readiness (Doctor), launch/isolate services, exercise
  API/WS/DB/UI flows with real side-effect checks, and clean up safely. Use
  when proving a feature or bugfix against the live app instead of unit mocks.
---

# Verify GMD Runtime (`verify-gmd`)

Drive the real `games-movies-database` stack and verify observable behavior plus side effects (HTTP status, JSON/Eden contract, WebSocket events, Postgres rows, Redis keys).

## 1. Doctor (run first whenever live behavior is needed)

Check infrastructure, backend probes, and frontend dev server in one read-only pass:

```bash
docker compose -f docker-compose.dev.yml ps
curl -fsS http://127.0.0.1:3000/api/health/live && echo ""
curl -fsS http://127.0.0.1:3000/api/health/ready && echo ""
curl -fsS -o /dev/null -w "frontend:%{http_code}\n" http://127.0.0.1:5173/
```

- `/api/health/ready` returns `200 {"status":"ok"}` only when Postgres and core dependencies are reachable (otherwise `503`).
- If Postgres/Redis/RustFS are down, start them with `bun infra:start` and apply migrations with `bun db:migrate` (check `backend/.env` and `database/.env` exist; see `docs/getting-started.md`).

## 2. Launch and Isolation

Choose the narrowest surface that proves the change:

| Surface                           | Command                    | Ports / DB                                                                                       |
| --------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------ |
| Integration tests (real Postgres) | `bun run test:integration` | Isolated worktree DB via `scripts/worktree-env.ts` (`lists_<hash>_test`), does not touch `lists` |
| Backend API + WS only             | `bun dev:backend`          | `http://127.0.0.1:3000` (`/api/*`, `/ws`)                                                        |
| Frontend UI only (no API needed)  | `bun dev:frontend`         | `http://127.0.0.1:5173`                                                                          |
| Full local stack                  | `bun dev`                  | Frontend `5173` proxies `/api` and `/ws` to Backend `3000`                                       |
| Playwright E2E (isolated)         | `bun run test:e2e`         | Dedicated ports `3100` / `5273` + `lists_test` (safe alongside `bun dev`)                        |

Never double-drive a dev server already running on `3000`/`5173` if you need destructive DB mutations — use `bun run test:integration` or `bun run test:e2e` (`frontend/e2e/helpers/env.ts`).

## 3. Feature Map (real routes & side effects)

Authoritative route list: `frontend/src/router/router-paths.ts` (`ROUTER_PATHS`) and SEO metadata `frontend/server/page-meta.ts`. API contract & rate limits: `docs/api.md` and `backend/src/gateway/`.

| Flow                   | Entry / Route                                                                                | Observable proof & side effects                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Health & readiness     | `GET /api/health`, `/api/health/live`, `/api/health/ready`                                   | `200 {"status":"ok"}` and `503` when DB unavailable                                                                            |
| Catalog & records      | `/db/games`, `/db/movie`, `/db/anime`, `/db/series`, `/db/cartoon` + `GET /api/records`      | Real response shape matches TypeBox schema; filters/search work on Cyrillic (`pg_c_utf8`)                                      |
| Ratings & user profile | `/db/ratings/my`, `/db/users/:id/ratings`, `/db/friends`                                     | Auth guard rejects unauthenticated mutations with `401` `ApiErrorDto`; writes persist in Postgres                              |
| Suggestions & Studio   | `/db/suggestion`, `/studio/records`, `/studio/suggestions`, `/studio/users`, `/studio/merge` | Role guard enforces admin/owner checks; mutations emit WS events (`contract/src/` + `frontend/src/composables/ws-handlers.ts`) |
| Wordle & Bar           | `/wordle`, `/tg/wordle`, `/bar`                                                              | Daily game state persists; cocktails catalog seeded (`bun db:seed`)                                                            |
| Stats & SEO            | `/db/stats`, SSR/SEO HTML on `frontend/server/`                                              | Meta tags and `/sitemap.xml` match `frontend/server/page-meta.ts`                                                              |

## 4. Evidence Standards

- Exercise the real user path (HTTP request, WebSocket frame, Playwright test, or browser interaction) — not internal setters or mocked domain services.
- Verify both the **visible result** and the **side effect** (HTTP status/envelope, DB row or Redis state, absence of `5xx` and uncaught console errors).
- For browser UI verification via T3 Code `preview_*`, follow `docs/playbooks/prove-ui.md` — **only when the user explicitly asked for browser verification or screenshots**.

## 5. Cleanup

- Stop only the background dev server task(s) you started (via `manage_task` `kill`) — never kill processes globally by name.
- Close any browser tabs you opened via `preview_*` unless the user asked to keep them open.
- Leave proof outputs (test results, command output, or requested screenshot path) intact for the final reply.
