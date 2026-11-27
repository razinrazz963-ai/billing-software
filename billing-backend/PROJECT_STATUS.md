# Project Status

_Last updated: 2026-11-27. Runs **without a database** in development (in-memory store); PostgreSQL/Prisma remains the target._

## Completed (Phase 1 — MVP, Node.js)

| Area | What works |
|---|---|
| Auth | Login, bcrypt hashing, JWT access tokens, rotating refresh tokens with reuse detection, logout, change password, `/auth/me` |
| Roles | super_admin / owner / manager / cashier, enforced server-side; branch scoping for manager & cashier |
| Tenancy | `business_id` on all tenant data; cross-tenant ids → 404; a deactivated business is blocked from login and the API |
| Super admin | Create business (+ settings, owner, first branch); list/get/update/activate/deactivate; set modules; edit settings; add branches and owners; manage owner accounts; presets |
| Feature flags | Business-type presets + per-tenant `enabled_modules`, enforced by `requireModule` |
| Settings | Currency (any ISO code, 0–2 decimals), timezone, GST/VAT label and registration no., tax inclusive/exclusive, default tax rate, round-off, branding, invoice prefix/footer, payment methods, negative stock, register requirement, cashier discount limit |
| Branches / counters / staff | Create and update (no hard delete); per-branch invoice sequence and default counter |
| Catalog | Categories (nested), products with SKU, barcode, unit, price, cost, tax rate, fractional-quantity flag; barcode/SKU lookup |
| Inventory | Per-branch stock, append-only movement ledger, opening/purchase/adjustment/wastage, reorder level and low-stock filter, row-locked updates |
| Customers | Create, update, search |
| Billing | Server-side quote; atomic checkout (invoice + items + payments + stock); Decimal pricing engine; unique per-branch invoice numbers; idempotency key (replay → 200, mismatch → 409, race-safe); price/tax snapshots; multiple payments; cash change; partial/credit sales with a customer; later payments |
| Cancellation | Void invoice (owner/manager) with reason; stock restored; invoice kept |
| Register | Open/close per counter (one open session per counter, enforced with a row lock), expected vs counted cash, live summary |
| Reports | Daily/weekly/monthly sales (business timezone), payments by method, cancelled count, top products |
| Audit | Audit entries for logins, configuration, catalog, stock, invoices, payments, cancellations, registers; owner read endpoint |
| Ops | Prisma schema + `0001_init` migration, `.env.example`, dev-only seed, super-admin script, `/health`, Helmet, configurable CORS, port 5000 |
| Tests | 29 `node:test` tests on real PostgreSQL 18, all passing. Covers auth, roles, refresh rotation, module flags, validation, tenant and branch isolation, pricing, checkout, duplicate and concurrent checkout, stock races, rollback, payment rules, discount limit, cancellation, register, reports |

## Development storage (2026-11-27)
- Fixed the `npm run dev` crash (it required `JWT_SECRET_KEY` and `DATABASE_URL`).
- `DATA_STORE=memory` (the default when `DATABASE_URL` is unset) uses `src/data/memory/client.js`. It is a development-only, schema-driven in-memory implementation of the Prisma API that the services use. It supports unique constraints, Decimal scale, defaults, relations, serialized atomic transactions and rollback. It is refused in production.
- Raw SQL (row locks, invoice sequence, low-stock query) has been moved to `src/data/locks.js`, with PostgreSQL and memory implementations. The business logic is unchanged.
- Startup creates login accounts and one empty business only (no dummy catalog or sales). In development, CORS defaults to `http://localhost:5173`. A busy port now prints a clear error.
- Verified: 29/29 tests pass on the memory store. A full API flow passed without a database: login for 3 roles, category, product, stock, customer, register, quote, checkout, idempotent replay, stock deduction, invoices, reports and CORS.

## Cashier catalog permission (2026-11-27)
- New setting `cashier_can_manage_catalog` (default **true**, owner-controlled). Migration: `0002_cashier_catalog`.
- When it is on, cashiers can create and edit products and categories and post stock adjustments. When it is off, these return 403 `catalog_edit_disabled`. Every change is audit-logged.
- Tests: 30/30 passing.

## Hosted demo deployment (2026-11-27)
- `DEMO_MODE=true` explicitly allows in-memory storage with `APP_ENV=production`. It requires `JWT_SECRET_KEY`, a `DEMO_PASSWORD` of 12+ chars and `CORS_ORIGINS`. The super admin login exists only if `DEMO_ADMIN_PASSWORD` is set. Passwords are never logged. Without the flag, production still refuses memory mode.
- Login is rate-limited (10 attempts per IP per 15 min) and `trust proxy` is enabled in production. Render's `PORT` is supported, and `/health` reports `demo`.
- See `DEPLOYMENT.md` for the exact Render and Vercel settings.

## Pending (next phases, in suggested order)

0. Connect PostgreSQL when ready: set `DATA_STORE=postgres` and `DATABASE_URL`, then run `npm run db:migrate`.

1. Refunds and returns (partial, per line, restock, refund payments) and exchanges.
2. Hold and resume bills on the server (`hold_bills`). Not implemented in the backend yet; a frontend could hold bills locally on the device in the meantime.
3. Product variants and modifiers/add-ons.
4. Suppliers, purchases/GRN, batch and expiry.
5. Weighted-product barcodes (embedded weight/price).
6. Expenses.
7. Restaurant: tables, order types, KOT, split bills.
8. Hotel: rooms, guests, folio.
9. GST split (CGST/SGST/IGST), HSN codes, printable invoice data.
10. Stock transfers between branches.
11. Login rate limiting; revoking access tokens (they currently stay valid up to 30 minutes after a deactivation or password change).
12. SQL-side report aggregation for large volumes; an OpenAPI/Swagger UI (the FastAPI version generated `/docs` automatically).

## Known limitations
- `currency_decimals` is limited to 0–2, because money columns store 2 decimals. Currencies with 3 decimals (KWD, BHD) need a schema change.
- User foreign keys on `created_by`, `cancelled_by`, `opened_by` and similar columns are plain integers, not database foreign keys. Users are only ever deactivated, never deleted.
- Each branch has one invoice sequence, with no financial-year reset.
