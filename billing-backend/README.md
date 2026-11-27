# Universal Billing Backend (Node.js)

One multi-tenant billing engine for restaurants, cafés, bakeries, supermarkets, grocery stores, hotels and retail shops.
Industry behaviour is driven by **business-type presets** and **per-tenant feature flags** (`enabled_modules`), not separate apps.

Stack: Node.js 20+ (ES modules), Express 5, Prisma 6 + PostgreSQL, Zod, JWT (jsonwebtoken), bcrypt, Helmet, CORS, dotenv, Nodemon.

> The original Python/FastAPI implementation is archived in `_python_backup/` (reference only). The database
> table/column layout is the same, so a database created by the old Alembic migration can be adopted (see below).

Online demo deployment (Render + Vercel): see [DEPLOYMENT.md](DEPLOYMENT.md).

## Quick start — no database (development only)

```powershell
cd billing-backend
npm install
npm run dev            # http://localhost:5000 — in-memory storage, no .env needed
```

Without `DATABASE_URL` the server uses a **development-only in-memory store** (`src/data/memory`): data is lost on
restart and the mode is refused when `APP_ENV=production`. Only login accounts and one empty business
("My Business", branch MAIN, Counter 1) are created — no products, customers or sales.

| Role | Email | Password |
|---|---|---|
| Super admin | superadmin@demo.local | Demo@12345 |
| Business owner | owner@demo.local | Demo@12345 |
| Cashier | cashier@demo.local | Demo@12345 |

Override with `DEMO_PASSWORD` in `.env`. The cashier must open the register (Register page) before billing.
`npm test` also runs against the memory store when `TEST_DATABASE_URL` is not set.

## PostgreSQL setup (later)

Set `DATA_STORE=postgres` and `DATABASE_URL`, then run the migration steps below. Business logic is unchanged:
services use the same Prisma-style client, and storage-specific locking lives only in `src/data/locks.js`.

### Windows setup

Prerequisites: Node.js 20+ and PostgreSQL 14+ (tested on PostgreSQL 18).

```powershell
cd billing-backend
npm install

# database (run in psql as the postgres superuser)
#   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres
#   CREATE USER billing_user WITH PASSWORD 'change_me';
#   CREATE DATABASE billing_db OWNER billing_user;
#   CREATE DATABASE billing_test OWNER billing_user;   -- only for tests

copy .env.example .env
#   edit .env: DATABASE_URL, JWT_SECRET_KEY, CORS_ORIGINS
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # JWT secret

npm run db:migrate          # applies prisma/migrations (prisma migrate deploy)
npm run db:seed             # DEVELOPMENT demo data (refuses when APP_ENV=production)
#   or, for real deployments:  npm run create-superadmin   (uses SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD)

npm run dev                 # nodemon, http://localhost:5000
npm start                   # production
```

Health check: `GET http://localhost:5000/health` → `{"status":"ok"}`. API base: `http://localhost:5000/api/v1` (see `API_CONTRACT.md`).

If `npm install` reports blocked install scripts, approve them: `npm install-scripts approve prisma @prisma/engines @prisma/client bcrypt`,
then `npm rebuild` (they are already listed in `package.json#allowScripts`).

### Demo accounts (`npm run db:seed`, password `Demo@12345`)

| Email | Role | Business |
|---|---|---|
| superadmin@billing.demo | Platform super admin | – |
| owner@cafe.demo / manager@cafe.demo / cashier@cafe.demo | owner / manager / cashier | Demo Chai Cafe (INR, GST 5% exclusive, round-off, register required) |
| owner@mart.demo / manager@mart.demo / cashier@mart.demo | owner / manager / cashier | Demo Fresh Mart (AED, VAT 5% inclusive) |

The cafe requires an open register: `POST /api/v1/registers/open` before checkout.

## Tests

Tests run the real app against a **disposable PostgreSQL database** (all tables are truncated):

```powershell
$env:TEST_DATABASE_URL="postgresql://billing_user:change_me@localhost:5432/billing_test?schema=public"
npm test
```

Coverage: auth & refresh rotation, roles, module flags, validation, tenant & branch isolation, pricing math,
checkout, duplicate and concurrent checkout, stock races, rollback, payments, discount limits, cancellation, register, reports.

## Migrations

```powershell
npx prisma migrate dev --name describe_change   # create a migration in development
npm run db:migrate                               # apply in other environments
```

Adopting a database created by the old Python/Alembic schema: back it up first, then mark the baseline as applied with
`npx prisma migrate resolve --applied 0001_init` and review `npx prisma migrate diff --from-url "$env:DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script`
before applying any differences (constraint/index names differ).

## Project layout

```
src/
  app.js, server.js
  config/env.js            environment (dotenv)
  core/features.js         business types, modules, presets, roles
  middleware/              auth (tenant context Ctx), error handler
  validators/              Zod schemas + validate middleware
  routes/index.js          all /api/v1 routes (auth -> validation -> controller)
  controllers/             request/response mapping
  services/                business logic (pricing, billing, inventory, register, reports, tenant, audit)
  lib/                     prisma client, decimal money helpers, security, serializers, time zones, errors
prisma/                    schema.prisma, migrations/, seed.js
scripts/                   create-superadmin.js, test-setup.js
tests/                     node:test suites
```
