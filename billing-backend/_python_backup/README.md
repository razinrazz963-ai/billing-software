# Universal Billing Backend

One multi-tenant billing engine for restaurants, cafés, bakeries, supermarkets, grocery stores, hotels and retail shops.
Industry behaviour is driven by **business-type presets** and **per-tenant feature flags** (`enabled_modules`), not separate apps.

Stack: Python 3.12, FastAPI, SQLAlchemy 2.0, PostgreSQL, Alembic, Pydantic v2, JWT (PyJWT), bcrypt.

## Windows setup

Prerequisites: Python 3.12+, PostgreSQL 14+ (tested schema rendering for PostgreSQL 18).

```powershell
cd billing-backend

# 1. virtualenv + dependencies
python -m venv .venv
.\.venv\Scripts\Activate.ps1          # if blocked: Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
pip install -r requirements.txt

# 2. database (run in psql as the postgres superuser)
#    "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres
#    CREATE USER billing_user WITH PASSWORD 'change_me';
#    CREATE DATABASE billing_db OWNER billing_user;

# 3. configuration
copy .env.example .env
#    edit .env: DATABASE_URL, JWT_SECRET_KEY (generate below), CORS_ORIGINS
python -c "import secrets; print(secrets.token_urlsafe(64))"

# 4. schema
alembic upgrade head

# 5a. development demo data (refuses to run when APP_ENV=production)
python -m scripts.seed_demo
# 5b. or, for real deployments, only the platform super admin (SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD in .env)
python -m scripts.create_superadmin

# 6. run
uvicorn app.main:app --reload --port 8000
```

- Swagger UI: http://localhost:8000/docs · ReDoc: http://localhost:8000/redoc (disabled when `APP_ENV=production`)
- Health check: `GET /health`

### Demo accounts (from `seed_demo`, password `Demo@12345`)

| Email | Role | Business |
|---|---|---|
| superadmin@billing.demo | Platform super admin | – |
| owner@cafe.demo / manager@cafe.demo / cashier@cafe.demo | owner / manager / cashier | Demo Chai Cafe (INR, GST 5% exclusive, round-off, register required) |
| owner@mart.demo / manager@mart.demo / cashier@mart.demo | owner / manager / cashier | Demo Fresh Mart (AED, VAT 5% inclusive) |

The café requires an open register: call `POST /api/v1/registers/open` before checkout.

## Tests

```powershell
python -m pytest -q
```

By default tests use a temporary SQLite file. To test against PostgreSQL (recommended: row locks and concurrency
are only truly exercised there), create a **disposable** database and set
`$env:TEST_DATABASE_URL="postgresql+psycopg://billing_user:change_me@localhost:5432/billing_test"`.
All tables in the test database are dropped and recreated.

## Migrations

```powershell
alembic revision --autogenerate -m "describe change"
alembic upgrade head
```

## Project layout

```
app/
  core/       config, database, security (JWT/bcrypt), deps (auth + tenant context), features (presets/flags), money
  models/     SQLAlchemy models (tenant, user, catalog, inventory, customer, billing, audit)
  schemas/    Pydantic request/response models
  services/   business logic (pricing engine, checkout, inventory ledger, register, reports, audit)
  api/        FastAPI routers (thin; call services)
alembic/      migrations
scripts/      seed_demo.py (dev only), create_superadmin.py
tests/        auth, tenant isolation, pricing, checkout/idempotency
```

See `API_CONTRACT.md` for the frontend contract and `PROJECT_STATUS.md` for what is done and pending.
