# ACR-MS Backend

NestJS + Prisma 7 + PostgreSQL. Multi-tenant on ONE domain: the tenant is chosen by the Firm ID
(`firmCode`, any case) at sign-in, the user by username inside that tenant (email is never a
sign-in name), and afterwards taken only from the verified access token + its session row (never
from the host, a header or the body); every business query is scoped to it, and PostgreSQL
row-level security enforces the same isolation in the database.

There is NO demo data in any seed. Tenants are created only by the platform app (or, in local
development, by `npm run dev:demo-tenant`).

## Local setup

```bash
docker compose up -d          # from the repo root; needs the root .env (see ../.env.example)
npm install
cp .env.example .env          # fill in real values; the app refuses to start if any are missing
cp .env.test.example .env.test  # the e2e database (acrms_test), same passwords
npm run prisma:generate       # generates the client into src/generated (gitignored)
npx prisma migrate deploy     # applies migrations as the owner role
npx prisma db seed            # GLOBAL reference data only (safe anywhere, idempotent)
npm run platform:create-admin # first platform (super admin) user, interactive
npm run dev:demo-tenant       # optional, DEV ONLY: a fake firm (Firm ID DEMO, username owner)
npm run start:dev             # http://localhost:3015/api/v1/health (PORT in .env)
```

The startup log prints the database it connected to (`acrms_app@127.0.0.1:5433/acrms`, never the
password) and refuses to start when the database has pending migrations, migrations this build
does not know (the database is newer than the code) or a failed migration.

## Scripts

| Command                         | Purpose                                                           |
| ------------------------------- | ----------------------------------------------------------------- |
| `npm run start:dev`             | Watch mode                                                        |
| `npm run build`                 | Compile to `dist/` (incl. `dist/cli/*.js`)                        |
| `npm run lint`                  | ESLint (`src/`, `scripts/`)                                       |
| `npm test`                      | Unit tests                                                        |
| `npm run test:e2e`              | Integration tests, ONLY against a local `*_test` database         |
| `npx prisma db seed`            | Global reference seed (= `npm run seed:global`)                   |
| `npm run platform:create-admin` | Create a platform user (interactive)                              |
| `npm run dev:demo-tenant`       | DEV ONLY: fake firm via `TenantProvisioningService`               |
| `npm run start:vps`             | Local backend against the VPS database (see "VPS database" below) |

### Global seed

`src/cli/seed-global.ts` (compiled to `dist/cli/seed-global.js`) upserts ONLY the global tables:
currencies, countries, regions, districts, cities, permissions (and removes catalogue keys that no
longer exist) and plans. It never creates a tenant or a user, so it is allowed in production and
safe to re-run. It needs the owner role (`MIGRATION_DATABASE_URL`). The data lives in
`src/core/database/seed/global-reference-data.ts`; `PLANS` holds one placeholder plan
(`STANDARD`, no limits) until the real plans are decided.

### Dev demo tenant

`scripts/dev/create-demo-tenant.ts` creates a fake firm through the same
`TenantProvisioningService` as the platform app, accepts the owner invite and prints a generated
password ONCE. Optional arguments: `npm run dev:demo-tenant -- <FIRMID> <username>`. It refuses
to run when `NODE_ENV=production`, `DB_TARGET=vps` or the database host is not localhost. It is
compiled to `dist-scripts/` (git-ignored), never into `dist/`, so it is not in the Docker image.

### e2e tests

`npm run test:e2e` first runs `test/support/prepare-test-db.ts`: it refuses anything but a local
database whose name ends with `_test`, creates `acrms_test` if missing, grants CONNECT to
`acrms_app`, runs `prisma migrate deploy` and the global seed. Then every spec file runs behind
the same guard (`test/support/test-env.ts`). `backend/.env.test` (copy of `.env.test.example`)
overrides the two database URLs of `.env`.

## Server (Docker)

The repo root `docker-compose.yaml` has three services:

| Service    | Profile  | What it is                                                                 |
| ---------- | -------- | -------------------------------------------------------------------------- |
| `postgres` | (none)   | PostgreSQL 18, published on `127.0.0.1:5433` only                          |
| `backend`  | `app`    | the API (image target `runtime`), as `acrms_app` only                      |
| `migrate`  | `tools`  | one-off: Prisma CLI 7.10.1 + `dist/cli/*.js`, as the owner role             |

A service with a profile starts ONLY when its profile is named (`--profile app`) or it is run
explicitly (`docker compose run --rm migrate`), so a plain `docker compose up -d` starts postgres
only.

**Ports.** The backend container listens on 3000; the host side is
`127.0.0.1:${BACKEND_HOST_PORT}` (root `.env`, default **3015**, because 3000 is taken on the VPS
by another app). Point Nginx at `http://127.0.0.1:3015` (or your `BACKEND_HOST_PORT`).

**Database URLs on the server.** Inside the compose network the database host is the service name
`postgres` on its internal port **5432**: compose builds
`DATABASE_URL=postgresql://acrms_app:${APP_DB_PASSWORD}@postgres:5432/${DB_NAME}` (backend) and
`MIGRATION_DATABASE_URL=postgresql://${DB_USER}:${DB_PASSWORD}@postgres:5432/${DB_NAME}` (migrate)
from the root `.env`, and these override `backend/.env`. Never use `127.0.0.1:5433` (that is the
host side) or `host.docker.internal` (Docker Desktop only, it does not exist on a Linux VPS) in
the server's configuration. Use URL-safe passwords (base64url) because they go into a URL.

**Files on the server.**
- Root `.env`: `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `APP_DB_PASSWORD`, `BACKEND_HOST_PORT`.
- `backend/.env`: everything else from `backend/.env.example` for production (`NODE_ENV=production`,
  `JWT_SECRET`, `PLATFORM_JWT_SECRET`, `CREDENTIAL_MASTER_KEY`, `APP_URL`, `PLATFORM_ORIGIN`,
  `TRUST_PROXY=1` behind Nginx, ...). Leave `DATABASE_URL` / `MIGRATION_DATABASE_URL` out (compose
  sets them); the backend container never receives the owner password.

### First install (from the repo root on the server)

```bash
docker compose up -d postgres                                  # wait until healthy: docker compose ps
docker compose --profile tools build migrate
docker compose --profile tools run --rm migrate                # prisma migrate deploy
docker compose --profile tools run --rm migrate node dist/cli/seed-global.js   # global reference data
docker compose --profile app up -d --build backend
docker compose --profile app logs backend | grep -E "Connected to|Migrations"  # acrms_app@postgres:5432/acrms
docker compose --profile app exec -it backend node dist/cli/create-platform-admin.js  # first platform user
curl -s http://127.0.0.1:3015/api/v1/health                    # BACKEND_HOST_PORT
```

### Every deploy

```bash
git pull
docker compose --profile tools build migrate
docker compose --profile tools run --rm migrate                # BEFORE the new backend starts
docker compose --profile tools run --rm migrate node dist/cli/seed-global.js   # when permissions/plans changed
docker compose --profile app up -d --build backend
docker compose --profile app logs --tail 50 backend
```

### Checks and maintenance

```bash
docker compose --profile tools run --rm migrate npx prisma migrate status
docker compose --profile app ps
docker compose --profile app restart backend
docker compose --profile app stop backend
```

The backend refuses to start until the database migrations match the image, so the `migrate`
step is required before every new backend. Uploaded files live in the `acrms_storage` volume:
back it up with the database.

## VPS database from your machine (SSH tunnel)

To run your LOCAL backend against the VPS database (live data, read the warnings in the file):

```bash
cp .env.vps.example .env.vps          # fill in; never commit it
ssh -N -L 6543:127.0.0.1:5433 <user>@<vps-host>   # in another terminal, keep it open
npm run start:vps                     # log must say: Connected to acrms_app@localhost:6543/acrms
```

`.env.vps` has `DB_TARGET=vps` and no owner URL: migrations, the seed, the demo script and the
e2e tests cannot run through it. Check out the commit that is deployed, or startup refuses
(migrations differ).

## Structure

`src/core` holds config (Zod env validation), errors, logging, tenant context and the database
services (incl. the global seed). `src/modules/<module>/{domain,data,presentation}` holds
features. `src/cli` holds the command-line entry points that ship in `dist/`. The Prisma schema is
split across `prisma/schema/` (`base.prisma`, `models/`, `enums/`).

## Database access

- `PrismaService` is tenant-scoped and is what business modules use. It adds `tenantId` to every
  query and sets `app.tenant_id` (SET LOCAL) in every transaction, so row-level security applies.
  Use `client` for single queries and `tx(fn)` for atomic multi-statement work and raw SQL.
- `SystemPrismaService` has no tenant context; only the tenant (and future admin) modules may use
  it. ESLint enforces both rules.
- The `Tenant` model and the global reference tables are excluded from automatic scoping.

## Database roles

| Role        | Env var                  | Used by                    | RLS            |
| ----------- | ------------------------ | -------------------------- | -------------- |
| owner       | `MIGRATION_DATABASE_URL` | Prisma migrate, seed, tests | bypassed       |
| `acrms_app` | `DATABASE_URL`           | the running backend (only) | always applies |

The backend refuses to start if `DATABASE_URL` is a superuser or has BYPASSRLS. The owner must be a
superuser or have BYPASSRLS (it owns `resolve_tenant_by_firm_code`, a SECURITY DEFINER function).

**Docker (dev):** `docker/postgres/init/01-app-role.sh` creates `acrms_app` with LOGIN, using
`APP_DB_PASSWORD` from the root `.env`, the first time the data volume is initialised.

**VPS / any other server:** the init migration creates `acrms_app` as NOLOGIN and grants its table
privileges. Enable login once, connected as the owner:

```sql
ALTER ROLE acrms_app WITH LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '<strong-password>';
GRANT CONNECT ON DATABASE acrms TO acrms_app;
```

Creating the role before the first migration also works (`CREATE ROLE acrms_app LOGIN PASSWORD '...'`);
the migration then only grants privileges.
