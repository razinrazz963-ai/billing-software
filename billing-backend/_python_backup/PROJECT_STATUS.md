# Project Status

_Last updated: 2026-11-27 — Phase 1 (MVP) complete._

## Completed (Phase 1 — MVP)

| Area | What works |
|---|---|
| Auth | Login, bcrypt hashing, JWT access tokens, rotating refresh tokens with reuse detection, logout, change password, `/auth/me` |
| Roles | super_admin / owner / manager / cashier, enforced server-side; branch scoping for manager & cashier |
| Tenancy | `business_id` on all tenant data, cross-tenant ids → 404, deactivated business blocks login & API |
| Super admin | Create business (+settings, owner, first branch), list/get/update/activate/deactivate, set modules, edit settings, add branches & owners, manage owner accounts, presets endpoint |
| Feature flags | Business-type presets + per-tenant `enabled_modules`, enforced by `require_module` |
| Settings | Currency (INR/AED/any ISO code, 0–3 decimals), timezone, GST/VAT label & reg. no., tax inclusive/exclusive, default tax rate, round-off, branding, invoice prefix/footer, payment methods, negative stock, register requirement, cashier discount limit |
| Branches / counters / staff | CRUD (no hard delete); per-branch invoice sequence and default counter |
| Catalog | Categories (nested), products with SKU, barcode, unit, price, cost, tax rate, fractional qty flag; barcode/SKU lookup |
| Inventory | Per-branch stock levels, append-only movement ledger, opening/purchase/adjustment/wastage, reorder level & low-stock filter, row-locked updates |
| Customers | CRUD + search |
| Billing | Server-side quote; atomic checkout (invoice + items + payments + stock); Decimal pricing engine (line & invoice discounts, pro-rata split, inclusive/exclusive tax, round-off); unique per-branch invoice numbers; idempotency key (replay → 200, mismatch → 409, race-safe via unique constraint); price/tax snapshots; multiple payments; cash change; partial/credit with customer; later payments |
| Cancellation | Void invoice (owner/manager) with reason; stock restored via `cancellation` movements; invoice kept |
| Register | Open/close per counter (one open session per counter, DB-enforced), expected vs counted cash, live summary |
| Reports | Daily/weekly/monthly sales (business timezone), payments by method, cancelled count, top products |
| Audit | Audit log entries for logins, config, catalog, stock, invoices, payments, cancellations, registers; owner read endpoint |
| Ops | Alembic initial migration, `.env.example`, dev-only seed, super admin script, Swagger at `/docs` |
| Tests | 27 tests: auth, roles, refresh rotation, tenant & branch isolation, pricing math, checkout, duplicate & concurrent checkout, stock rollback, payment rules, discount limit, cancel, register, reports |

## Pending (next phases, in suggested order)

1. **Run the tests and migrations against PostgreSQL.** So far they have only run on SQLite, because no PostgreSQL password was available. See Known limitations.
2. Refunds and returns (partial, per line, with stock restock and refund payments), plus exchanges (retail).
3. Hold and resume bills (`hold_bills`).
4. Product variants (sizes etc.) and modifiers/add-ons (`variants`, `modifiers`).
5. Suppliers, purchases and GRN (`suppliers`, `purchases`), then batch and expiry (`batch_expiry`).
6. Weighted products: barcode-embedded weight/price parsing (`weighted_products`). Fractional quantities already work.
7. Expenses (`expenses`).
8. Restaurant: tables, order types (dine-in/takeaway/delivery), KOT, split bills.
9. Hotel: rooms, guests, folio, room-linked charges.
10. GST split (CGST/SGST/IGST) and HSN codes on invoice lines; printable invoice/receipt rendering.
11. Stock transfers between branches.
12. Login rate limiting and lockout; access-token revocation (currently access tokens live up to 30 minutes after a deactivation or password change).
13. SQL-side report aggregation for large volumes (reports currently bucket invoices in Python).

## Known limitations
- The tests and the migration have only run on SQLite. The PostgreSQL SQL output (`alembic upgrade head --sql`) was generated and looks correct, but it has not been applied to a live PostgreSQL database.
- On SQLite, `SELECT ... FOR UPDATE` is a no-op. Under concurrency, only PostgreSQL actually provides the stock and sequence locking.
- Each branch has a single invoice sequence. It never resets, so there are no financial-year resets yet.
