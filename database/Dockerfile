FROM oven/bun:1.5.0-alpine AS builder
WORKDIR /app
COPY package.json bun.lock bunfig.toml tsconfig.base.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY database/package.json ./database/
COPY contract/package.json ./contract/
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked \
    bun install --frozen-lockfile --filter=./database
COPY database ./database
COPY contract ./contract
RUN cd database && bun compile \
    --trim \
    --minify \
    --keep-names \
    ./src/migrate-and-seed.ts \
    --outfile /app/migrate

FROM alpine:3.24
WORKDIR /app
ENV NODE_ENV=production
ENV MIGRATIONS_DIR=/app/migrations
RUN apk add --no-cache libstdc++ libgcc ca-certificates && \
    adduser -D -u 1000 bun
COPY --from=builder /app/migrate /app/migrate
COPY database/migrations ./migrations
USER bun
CMD ["/app/migrate"]
