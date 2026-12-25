FROM oven/bun:1.5.0-alpine AS builder
WORKDIR /app
COPY package.json bun.lock bunfig.toml tsconfig.base.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY database/package.json ./database/
COPY contract/package.json ./contract/
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked \
    bun install --frozen-lockfile --filter=./frontend
COPY ./frontend ./frontend
COPY ./contract ./contract

RUN bun --filter=./frontend run build:ci && \
    bun run ./frontend/server/precompress.ts ./frontend/dist && \
    cd frontend && bun compile \
      --trim \
      --minify \
      --no-compile-function-source \
      --tsconfig-override=./tsconfig.node.json \
      ./server/main.ts \
      --outfile /app/frontend-server

FROM alpine:3.24
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV STATIC_ROOT=/app/dist
RUN apk add --no-cache libstdc++ libgcc && \
    adduser -D -u 1000 bun
COPY --from=builder /app/frontend/dist ./dist
COPY --from=builder /app/frontend-server /app/frontend-server
USER bun
EXPOSE 8080 9090
CMD ["/app/frontend-server"]
