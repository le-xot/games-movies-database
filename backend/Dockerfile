FROM oven/bun:1.5.0-alpine AS builder
WORKDIR /app
COPY package.json bun.lock bunfig.toml tsconfig.base.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY database/package.json ./database/
COPY contract/package.json ./contract/
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked \
    bun install --frozen-lockfile --filter=./backend
COPY ./backend ./backend
COPY ./database ./database
COPY ./contract ./contract
# `--no-compile-function-source` намеренно не включаем: Elysia sucrose парсит `fn.toString()`.
# `--keep-names` нужен для `TransformDecodeError` в Elysia, `new Logger(X.name)` и `HttpError.name`.
# `--trim-locales` подразумевает `--trim`; локали совпадают с `Intl` / `localeCompare` в `backend/src/` (`ru`, `ru-RU`, `en-US`, `en-CA`).
RUN cd backend && bun compile \
    --trim-locales=en,en-US,en-CA,ru,ru-RU \
    --minify \
    --keep-names \
    ./src/main.ts \
    --outfile /app/server

FROM alpine:3.24
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache libstdc++ libgcc ca-certificates && \
    adduser -D -u 1000 bun
COPY --from=builder /app/server /app/server
USER bun
EXPOSE 3000
CMD ["/app/server"]
