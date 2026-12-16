# syntax=docker/dockerfile:1
# Backend image (multi-stage). Built by docker-compose.yaml in the repo root:
#   runtime  -> service `backend` (node dist/main.js as acrms_app, no Prisma CLI)
#   migrate  -> service `migrate` (Prisma CLI 7.10.1 + the compiled CLIs, owner role)

FROM node:22-slim AS base
# Prisma's schema engine (migrate) needs OpenSSL.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# All dependencies (the Prisma CLI is pinned to exactly 7.10.1 in package.json + lockfile).
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
# prisma.config.ts needs a datasource URL to load; generate never connects to it.
RUN MIGRATION_DATABASE_URL=postgresql://build:build@localhost:5432/build npx prisma generate \
  && npm run build

# Runtime dependencies only.
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# `docker compose run --rm migrate` = prisma migrate deploy (owner role, MIGRATION_DATABASE_URL).
# `docker compose run --rm migrate node dist/cli/seed-global.js` = global reference seed.
FROM base AS migrate
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json prisma.config.ts ./
COPY prisma ./prisma
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

FROM base AS runtime
ENV NODE_ENV=production \
    MIGRATIONS_DIR=/app/prisma/migrations \
    FILE_STORAGE_DIR=/app/storage
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
# Startup compares these with the database and refuses to start on any difference.
COPY prisma/migrations ./prisma/migrations
RUN mkdir -p /app/storage && chown node:node /app/storage
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
