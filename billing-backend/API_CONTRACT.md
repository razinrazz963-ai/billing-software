# API Contract (v1)

Base URL: `http://localhost:5000/api/v1` (Node.js/Express backend; this document is the source of truth for the contract).
The contract is unchanged from the original FastAPI version, apart from the port (5000) and `currency_decimals` now being limited to 0–2.

## Conventions

- **Auth**: `Authorization: Bearer <access_token>` on every endpoint except `/auth/login`, `/auth/refresh`, `/auth/logout`.
- **Money / quantities / rates are JSON strings** (e.g. `"118.00"`, `"2.000"`, `"18.0000"`). Send them as strings too. Inputs allow at most 2 decimals for money, 3 for quantity, 4 for rates.
- **Errors**: `{"detail": {"code": "<machine_code>", "message": "<text>"}}`. Validation errors (422) use `{"detail": [{"loc": ["body", "field"], "msg": "...", "type": "..."}]}`. Unknown routes: 404 `{"detail": "Not Found"}`.
  Common statuses: 400 business rule, 401 unauthenticated, 403 role/branch/module denied, 404 not found (also for other tenants' ids), 409 conflict, 422 validation.
- **Pagination** (list endpoints marked *paged*): query `limit`, `offset`; response `{"items": [...], "total": n, "limit": n, "offset": n}`.
- **Roles**: `super_admin`, `owner` (whole business), `manager` (own branch), `cashier` (own branch).
- **Modules**: some endpoints require a module in the business's `enabled_modules` (403 `module_disabled` otherwise). Get them from `GET /auth/me`.
- Datetimes are ISO-8601 UTC. Date filters (`date_from`, `date_to`, `YYYY-MM-DD`) are interpreted in the business timezone.

Role legend below: **A** super admin · **O** owner · **M** manager · **C** cashier.

---

## Auth

### POST /auth/login — public
```json
{"email": "owner@cafe.demo", "password": "Demo@12345"}
```
200:
```json
{"access_token": "...", "refresh_token": "...", "token_type": "bearer", "expires_in": 1800}
```
401 `unauthorized` (bad credentials / inactive user), 403 `business_inactive`.

### POST /auth/refresh — public
`{"refresh_token": "..."}` → 200 same shape as login. The old refresh token is revoked (rotation). Re-using a rotated token returns 401 and revokes all of the user's refresh tokens.

### POST /auth/logout — public
`{"refresh_token": "..."}` → `{"message": "Logged out"}`

### GET /auth/me — any authenticated
```json
{"id": 2, "email": "owner@cafe.demo", "full_name": "Demo Owner", "role": "owner", "business_id": 1,
 "branch_id": null, "enabled_modules": ["customers","discounts","inventory","register","reports", "..."],
 "business_type": "cafe"}
```

### POST /auth/change-password — any authenticated
`{"current_password": "...", "new_password": "min 8 chars"}` → `{"message": ...}`. Revokes all refresh tokens.

---

## Super admin (`/admin`, role A)

| Method | Path | Body / query | Response |
|---|---|---|---|
| GET | `/admin/presets` | – | `{business_types: [...], presets: {type: [modules]}, implemented_modules: [...]}` |
| GET | `/admin/businesses` | `q`, `is_active`, paged | Page of **Business** |
| POST | `/admin/businesses` | **BusinessCreate** | 201 **BusinessDetail** |
| GET | `/admin/businesses/{id}` | – | **BusinessDetail** |
| PATCH | `/admin/businesses/{id}` | `{name?, business_type?, is_active?}` | **Business** (deactivating revokes users' refresh tokens) |
| PUT | `/admin/businesses/{id}/modules` | `{"enabled_modules": ["inventory", ...]}` | **Business** |
| PATCH | `/admin/businesses/{id}/settings` | **SettingsUpdate** | **Settings** |
| POST | `/admin/businesses/{id}/branches` | **BranchIn** | 201 **Branch** |
| GET | `/admin/businesses/{id}/users` | – | list of **User** |
| POST | `/admin/businesses/{id}/owners` | `{email, full_name, password}` | 201 **User** |
| PATCH | `/admin/users/{id}` | `{full_name?, is_active?, password?}` | **User** |

**BusinessCreate**
```json
{
  "name": "Demo Chai Cafe",
  "business_type": "cafe",               // restaurant|cafe|bakery|supermarket|grocery|hotel|retail
  "enabled_modules": null,               // optional; defaults to the type preset
  "settings": {"currency": "INR", "timezone": "Asia/Kolkata", "tax_label": "GST", "prices_include_tax": false},
  "owner": {"email": "owner@x.com", "full_name": "Owner", "password": "min8chars"},
  "first_branch": {"name": "Main", "code": "MAIN", "address": null, "phone": null}
}
```
Each new branch automatically gets an invoice sequence and a default counter "Counter 1".

**Business**: `{id, name, business_type, is_active, enabled_modules: [str], created_at}`
**BusinessDetail**: Business + `settings: Settings` + `branches: [Branch]`

Module keys: implemented — `inventory, customers, discounts, register, reports`; reserved (no endpoints yet) —
`suppliers, hold_bills, refunds, expenses, variants, tables, kot, split_bills, modifiers, order_types, weighted_products, batch_expiry, purchases, rooms, folio, exchanges`.

---

## Business configuration

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/settings` | O M C | **Settings** |
| PATCH | `/settings` | O | **SettingsUpdate** (all fields optional) |
| GET | `/branches` | O M C | list of **Branch** (manager/cashier see only their own) |
| POST | `/branches` | O | **BranchIn** → 201 |
| PATCH | `/branches/{id}` | O | `{name?, address?, phone?, is_active?}` |
| GET | `/branches/{id}/counters` | O M C | list of `{id, branch_id, name, is_active}` |
| POST | `/branches/{id}/counters` | O M | `{name}` → 201 |
| PATCH | `/counters/{id}` | O M | `{name?, is_active?}` |
| GET | `/users` | O M | staff list (manager: own branch only) |
| POST | `/users` | O M | `{email, full_name, password, role: "manager"\|"cashier", branch_id}` → 201 **User**. Owner: managers & cashiers. Manager: cashiers in own branch. |
| PATCH | `/users/{id}` | O M | `{full_name?, branch_id?, is_active?, password?}` |

**Settings**
```json
{"currency": "INR", "currency_decimals": 2, "timezone": "Asia/Kolkata",
 "tax_label": "GST", "tax_registration_no": "29ABCDE1234F1Z5", "prices_include_tax": false,
 "default_tax_rate": "5.0000", "round_off_total": true,
 "legal_name": null, "address": null, "phone": null, "email": null, "logo_url": null,
 "invoice_prefix": "CAFE", "invoice_footer": null,
 "payment_methods": ["cash", "card", "upi"],
 "allow_negative_stock": false, "require_open_register": true, "max_cashier_discount_percent": "10.0000",
 "cashier_can_manage_catalog": true}
```
`currency_decimals`: 0–2 (money columns store 2 decimals). `payment_methods` is a configurable list of lowercase keys; `"cash"` is special (allows overpayment with change, counted in register).

**Branch**: `{id, business_id, name, code, address, phone, is_active}` (code is uppercased, unique per business)
**User**: `{id, email, full_name, role, business_id, branch_id, is_active, last_login_at}`

---

## Catalog

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/categories` | O M C | `include_inactive` → list of `{id, name, parent_id, is_active}` |
| POST | `/categories` | O M C* | `{name, parent_id?}` → 201 |
| PATCH | `/categories/{id}` | O M C* | `{name?, parent_id?, is_active?}` |
| GET | `/products` | O M C | `q` (name/sku contains, barcode exact), `category_id`, `include_inactive`, paged |
| GET | `/products/lookup?code=` | O M C | exact barcode, then SKU match (active only) → **Product** or 404 |
| GET | `/products/{id}` | O M C | **Product** |
| POST | `/products` | O M C* | **ProductIn** → 201 |
| PATCH | `/products/{id}` | O M C* | any ProductIn field + `is_active` |

**ProductIn**
```json
{"name": "Masala Chai", "sku": "CH-001", "barcode": "8901000000011", "category_id": 1, "description": null,
 "unit": "pcs", "price": "30.00", "cost_price": "12.00", "tax_rate": "5",
 "track_inventory": true, "allow_fractional_qty": false}
```
**C*** = cashiers allowed only while `settings.cashier_can_manage_catalog` is true (default true); otherwise 403 `catalog_edit_disabled`. The same rule applies to `POST /inventory/adjustments`.

`tax_rate` defaults to `settings.default_tax_rate`. `price` is tax-inclusive or exclusive according to `settings.prices_include_tax`.
SKU and barcode are unique per business (409 `sku_exists` / `barcode_exists`).
**Product** = ProductIn fields + `id`, `is_active`.

---

## Inventory (module `inventory`)

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/inventory/stock` | O M C | `branch_id` (optional for single-branch / branch users), `q`, `low_only`, paged → **StockLevel** |
| POST | `/inventory/adjustments` | O M C* | **StockAdjustIn** → 201 **StockLevel** |
| GET | `/inventory/movements` | O M C | `branch_id`, `product_id`, paged → **StockMovement** (newest first) |

**StockAdjustIn**: `{"branch_id": 1, "product_id": 5, "movement_type": "opening|purchase|adjustment|wastage", "quantity": "10", "note": "...", "reorder_level": "5"}`
— opening/purchase must be > 0, wastage < 0, adjustment either sign. 400 `insufficient_stock` if result < 0 and negative stock is disabled.

**StockLevel**: `{branch_id, product_id, product_name, sku, unit, quantity, reorder_level, is_low}`
**StockMovement**: `{id, branch_id, product_id, movement_type, quantity_change, quantity_after, reference_type, reference_id, note, created_by, created_at}`
movement_type values: `opening, purchase, adjustment, sale, cancellation, wastage` (`refund, transfer_in, transfer_out` reserved).

`branch_id` rule (all endpoints taking it): manager/cashier default to their branch (other branch → 403). Owners may omit it only when the business has exactly one branch (else 400 `branch_required`).

---

## Customers (module `customers`)

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/customers` | O M C | `q` (name/phone/email), paged |
| GET | `/customers/{id}` | O M C | |
| POST | `/customers` | O M C | `{name, phone?, email?, address?, tax_id?, notes?}` → 201 (phone unique per business) |
| PATCH | `/customers/{id}` | O M C | same fields + `is_active` |

**Customer**: `{id, name, phone, email, address, tax_id, notes, is_active, created_at}`

---

## Billing

### POST /billing/quote — O M C
Calculates a cart server-side; nothing is saved. Use for live cart totals.
```json
{"branch_id": 1,
 "items": [{"product_id": 1, "quantity": "2", "discount": {"type": "percent", "value": "10"}}],
 "invoice_discount": {"type": "amount", "value": "5.00"}}
```
200 **Quote**:
```json
{"currency": "INR", "prices_include_tax": false, "tax_label": "GST",
 "lines": [{"product_id": 1, "product_name": "Masala Chai", "sku": "CH-001", "unit": "pcs", "quantity": "2",
            "unit_price": "30.00", "gross_amount": "60.00", "line_discount": "6.00", "invoice_discount_share": "5.00",
            "taxable_amount": "49.00", "tax_rate": "5.0000", "tax_amount": "2.45", "line_total": "51.45"}],
 "gross_total": "60.00", "discount_total": "11.00", "invoice_discount": "5.00", "taxable_total": "49.00",
 "tax_total": "2.45", "round_off": "-0.45", "grand_total": "51.00"}
```
Discounts require module `discounts`; cashiers are limited to `max_cashier_discount_percent` of gross (403 `discount_limit_exceeded`).

Calculation: gross = qty × price → line discount → invoice discount split pro-rata → tax (exclusive: `net × rate/100`; inclusive: `net × rate/(100+rate)`) → optional round-off to whole unit.

### POST /billing/checkout — O M C
**Required header** `Idempotency-Key: <8–100 chars, e.g. UUID v4>`. Generate once per sale and reuse it on retries.
```json
{"branch_id": 1, "counter_id": 1, "customer_id": null,
 "items": [{"product_id": 1, "quantity": "2"}],
 "invoice_discount": null,
 "payments": [{"method": "upi", "amount": "50.00", "reference": "UTR123"}, {"method": "cash", "amount": "20.00"}],
 "notes": null}
```
- 201 **Invoice** (new) · 200 **Invoice** + header `Idempotent-Replay: true` (same key + same body) · 409 `idempotency_key_reused` (same key, different body) · 422 if header missing.
- Prices/taxes come from the database only; any price fields sent by the client are ignored.
- `counter_id` + an open register session are required when `settings.require_open_register` is true and module `register` is enabled (400 `register_not_open`).
- Payments: methods must be in `settings.payment_methods`. Overpayment allowed only when covered by cash → `change_due`; stored cash payment = tendered − change. Partial/zero payment requires `customer_id` (400 `customer_required`).
- Stock is deducted atomically for products with `track_inventory` when module `inventory` is on (400 `insufficient_stock`, nothing saved).
- Other 400 codes: `product_unavailable`, `fractional_quantity`, `invalid_counter`, `invalid_customer`, `invalid_payment_method`, `overpayment`, `branch_inactive`.

**Invoice**
```json
{"id": 10, "invoice_number": "CAFE-BLR1-000010", "branch_id": 1, "counter_id": 1, "register_session_id": 3,
 "customer_id": null, "status": "completed", "payment_status": "paid", "currency": "INR",
 "prices_include_tax": false, "tax_label": "GST",
 "gross_total": "60.00", "discount_total": "0.00", "invoice_discount": "0.00", "taxable_total": "60.00",
 "tax_total": "3.00", "round_off": "0.00", "grand_total": "63.00",
 "amount_paid": "63.00", "change_due": "7.00", "balance_due": "0.00",
 "notes": null, "created_by": 4, "created_at": "2026-11-27T10:00:00Z",
 "cancelled_by": null, "cancelled_at": null, "cancel_reason": null,
 "items": [{"id": 1, "product_id": 1, "product_name": "Masala Chai", "sku": "CH-001", "unit": "pcs",
            "quantity": "2.000", "unit_price": "30.00", "gross_amount": "60.00", "line_discount": "0.00",
            "invoice_discount_share": "0.00", "taxable_amount": "60.00", "tax_rate": "5.0000",
            "tax_amount": "3.00", "line_total": "63.00"}],
 "payments": [{"id": 1, "method": "upi", "amount": "50.00", "reference": "UTR123", "register_session_id": 3,
               "created_by": 4, "created_at": "..."},
              {"id": 2, "method": "cash", "amount": "13.00", "reference": null, "register_session_id": 3,
               "created_by": 4, "created_at": "..."}]}
```
Invoice number format: `{invoice_prefix}-{branch_code}-{6-digit per-branch sequence}`. `status`: `completed|cancelled`. `payment_status`: `paid|partial|unpaid`.

### Invoices

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/invoices` | O M C | filters `branch_id, customer_id, status, payment_status, invoice_number, date_from, date_to`, paged → **InvoiceSummary** (newest first) |
| GET | `/invoices/{id}` | O M C | **Invoice** |
| POST | `/invoices/{id}/payments` | O M C | `{method, amount, reference?, counter_id?}` → 201 **Invoice**; amount ≤ balance_due |
| POST | `/invoices/{id}/cancel` | O M | `{reason}` (min 3 chars) → **Invoice** with `status: "cancelled"`; restores stock. Invoices are never deleted. |

**InvoiceSummary**: `{id, invoice_number, branch_id, counter_id, customer_id, status, payment_status, currency, grand_total, amount_paid, balance_due, created_by, created_at}`

---

## Register (module `register`)

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/registers/open` | O M C | `{counter_id, opening_cash, notes?}` → 201 **RegisterSession**; 409 `register_already_open` |
| GET | `/registers` | O M C | `branch_id, counter_id, status (open\|closed)`, paged |
| GET | `/registers/{id}` | O M C | **RegisterSummary** (live totals) |
| POST | `/registers/{id}/close` | O M C | `{counted_cash, notes?}` → **RegisterSummary**; cashiers can close only sessions they opened |

**RegisterSession**: `{id, branch_id, counter_id, status, opened_by, opened_at, opening_cash, closed_by, closed_at, counted_cash, expected_cash, cash_difference, notes}`
**RegisterSummary**: `{session, invoice_count, sales_total, payments_by_method: {"cash": "100.00"}, cash_change_given, expected_cash}` — expected cash = opening cash + cash payments (net of change) of non-cancelled invoices in this session.

---

## Reports (module `reports`, roles O M) & audit

| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/reports/sales` | `period=daily\|weekly\|monthly`, `date_from`, `date_to` (default today, max 366 days), `branch_id` | **SalesReport** |
| GET | `/reports/top-products` | `date_from`, `date_to`, `branch_id`, `limit` (≤100) | `[{product_id, product_name, sku, quantity, revenue}]` |
| GET | `/audit-logs` (role O) | `action`, `entity_type`, `entity_id`, paged | `{id, branch_id, user_id, action, entity_type, entity_id, details, created_at}` |

**SalesReport**
```json
{"period": "daily", "date_from": "2026-11-01", "date_to": "2026-11-27", "currency": "INR",
 "buckets": [{"period_start": "2026-11-27", "invoice_count": 2, "gross_total": "200.00", "discount_total": "0.00",
              "tax_total": "0.00", "grand_total": "200.00"}],
 "totals": {"period_start": "2026-11-01", "invoice_count": 2, "...": "..."},
 "payments_by_method": {"cash": "100.00", "card": "100.00"}, "cancelled_count": 0}
```
Only `completed` invoices are counted; weekly buckets start Monday. Buckets with no sales are omitted.

---

## Other
- `GET /health` (no prefix, public) → `{"status": "ok"}`
