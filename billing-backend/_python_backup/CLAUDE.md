# CLAUDE.md — billing-backend

Modular-monolith FastAPI backend for a single universal, multi-tenant billing product.

## Architecture
- `app/api/*` routers are thin: validate via `app/schemas`, authorize via `app/core/deps`, delegate to `app/services`.
- `app/core/deps.py` → `Ctx` (db, user, business). Auth deps: `super_admin`, `any_business_user`, `management`, `owner_only`, `require_module(module, *roles)`.
- Tenancy: every tenant table has `business_id`. **Every query must filter `business_id == ctx.business_id`.** Branch-scoped roles (manager, cashier) must use `ctx.get_branch()` / `ctx.branch_filter()`. Cross-tenant ids return 404.
- Feature flags: `Business.enabled_modules` (JSON list). Keys/presets in `app/core/features.py`; `IMPLEMENTED_MODULES` lists the ones with working endpoints. New industry modules = new model/schema/service/router files gated with `require_module`.
- Pricing: `app/services/pricing.py` is pure Decimal math (no DB). Checkout in `app/services/billing.py` is one transaction: idempotency check → price → stock row locks (sorted product ids) → invoice/items/payments → invoice sequence lock (last) → audit → commit.
- Stock changes only via `services.inventory.apply_movement` (writes the `stock_movements` ledger).
- Audit: `services.audit.record()` inside the same transaction as the change.

## Rules
- Money: `Decimal` + `Numeric(14,2)` (qty `Numeric(14,3)`, rates `Numeric(7,4)`). Never float. Decimals are serialized as JSON strings.
- Never trust client prices/totals; compute server-side.
- Never hard-delete invoices, items, payments or stock movements. Cancel = status change + reversing movements.
- Invoice items snapshot name/sku/price/tax.
- Errors: raise helpers from `app/core/exceptions.py` (`{"detail": {"code", "message"}}`).
- Schema changes need an Alembic migration (`alembic revision --autogenerate`), keep `render_as_batch` SQLite-compatible.
- Secrets only from env (`.env`, see `.env.example`).
- Don't add endpoints for modules that aren't implemented; update `PROJECT_STATUS.md` and `API_CONTRACT.md` with every feature.
- Run `python -m pytest -q` after changes; add focused tests for new business rules and isolation.
