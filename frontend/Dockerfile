FROM oven/bun:1.4.5-alpine AS deps
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY database/package.json ./database/
COPY contract/package.json ./contract/
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked \
    bun install --frozen-lockfile --filter=./frontend && \
    mkdir -p /app/frontend/node_modules

FROM oven/bun:1.4.5-alpine AS builder
WORKDIR /app
COPY package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/frontend/node_modules ./frontend/node_modules
COPY ./frontend ./frontend
COPY ./contract ./contract

RUN bun --filter=./frontend run build:ci

FROM oven/bun:1.4.5-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV STATIC_ROOT=/app/dist

COPY --from=builder /app/frontend/dist ./dist
COPY ./frontend/server ./server

USER bun
EXPOSE 8080
CMD ["bun", "./server/main.ts"]
