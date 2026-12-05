FROM oven/bun:1.4.5-alpine AS runtime-deps
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
COPY backend/package.json ./backend/
COPY database/package.json ./database/
COPY contract/package.json ./contract/
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked \
    bun install --frozen-lockfile --production && \
    mkdir -p /app/backend/node_modules /app/database/node_modules

FROM oven/bun:1.4.5-alpine
WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache fontconfig font-dejavu

COPY package.json ./
COPY --from=runtime-deps /app/node_modules ./node_modules
COPY --from=runtime-deps /app/backend/node_modules ./backend/node_modules
COPY --from=runtime-deps /app/database/node_modules ./database/node_modules
COPY ./backend ./backend
COPY ./database ./database
COPY ./contract ./contract

EXPOSE 3000
CMD ["bun", "run", "--cwd", "backend", "start"]
