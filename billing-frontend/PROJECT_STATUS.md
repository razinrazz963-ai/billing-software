# Frontend Project Status

_Last updated: 2026-11-27. Integrated with the Node.js/Express backend at `http://localhost:5000/api/v1`._

## Completed (Phase 1)

| Area | What works |
|---|---|
| Auth | Login, tokens in localStorage, automatic refresh-token rotation (single-flight), expired/deactivated session → back to login with a message, logout revokes the refresh token, change password |
| Layout | Collapsible dark sidebar, minimal top bar, branch selector (owners with multiple branches), counter selector, register status badge, user menu, "New sale" button + F9 from any page, mobile drawer |
| Permissions | Navigation and routes filtered by role and enabled modules (`/auth/me`), route guards |
| Dashboard | Today's sales, invoice count, average bill, tax, 7-day sales chart, payments-by-method breakdown (owner/manager with `reports`), recent transactions, low stock (`inventory`) |
| POS billing | Full-screen two-panel screen; autofocused search; barcode-scanner Enter handling (exact barcode/SKU, then server lookup); category, recent and best-seller filters; grid/list view; arrow-key navigation; stock badges; cart with +/−, manual quantity, edit dialog, removal, item and bill discounts; customer search/create; **server-calculated totals** (debounced `/billing/quote`) with tax breakdown; clear-bill confirmation; register-closed warning |
| Hold / resume | Held bills stored **on this device** (localStorage, per business + branch), because the backend has no hold-bill API yet |
| Payment | Fast dialog, configured payment methods, split payments, quick cash amounts, change/due preview with exact decimal math, credit (partial) sales when a customer is selected, double-submit guard, idempotency key reused on retry, confirmation shown only after backend success, new bill immediately |
| Receipts | 58 mm / 80 mm thermal and A4 layouts, logo, address, tax registration number, items, discounts, tax per rate, round-off, payments, change, footer; browser printing with separate print styles; optional auto-print; reprint last receipt |
| Products / categories | List, search, category filter, pagination, create/edit (owner/manager) |
| Sales | Invoice history with filters; invoice detail with print (choice of paper), add payment, cancel invoice (owner/manager) |
| Register | Open/close for the selected counter, live session summary, difference preview, recent sessions |
| Settings | Device settings (paper size, auto-print, accent colour) and business settings (branding, currency, tax, billing rules; editable by the owner only) |
| Super admin | Business list with activate/deactivate |
| Shortcuts | F2 search, F3 customer, F4 hold, F6 resume, F7 discount, F8 pay, F9 new bill, Esc closes dialogs. Browser defaults for these F-keys are suppressed on the POS; letter keys are ignored while typing |
| Ops | `.env.example`, Vite production build, lazy-loaded non-billing pages |

## Verification (2026-11-27, without a database, as requested)
- `npm run build`: success.
- Static check: all 54 frontend API calls match backend routes (0 missing).
- Live backend checks without a database: `/health`, CORS preflight from `localhost:5173`, 401 without a token or with a bad token, 422 validation shape, refresh error. All behave as expected. Login returns 500 because no database is connected.
- Frontend logic checks (6, all passing): exact decimal helpers, quantity rules, cart → checkout payload (ids/quantities/discounts only), idempotency key rotation, draft persistence, hold/resume, API error parsing, and 80 mm/A4 receipt rendering from the contract invoice.
- **Not yet verified:** a full login → sell → print flow against a live database, because no database was used yet.

## Dev run without database (2026-11-27)
- The backend runs on its in-memory store (`npm run dev`, port 5000). The frontend `npm run dev` (port 5173) uses `VITE_API_BASE_URL=http://localhost:5000/api/v1` and is allowed by the backend's default dev CORS.
- Logins: superadmin@demo.local / owner@demo.local / cashier@demo.local, password `Demo@12345`.

## Add products (2026-11-27)
- Products can be added from **Products → New product** or from inside the POS (**New product** button). The POS also offers "Add as new product" when a scanned barcode is not found, with the barcode pre-filled. The product goes straight into the bill. New products can be given opening stock.
- Cashiers can do this while Settings → Billing rules → "Cashiers can manage products, categories & stock" is on (the default). Owners can switch it off.
- Fixed a POS blank page: effects were returning `false`.

## Split payment fix (2026-11-27)
- Split payments now tally: the last payment row (marked REST) automatically takes the remaining amount, the method buttons apply to the selected row, and rows can be removed.
- A customer is only needed for a deliberate pay-later (credit) bill. Fully paid split bills need no customer.

## Vercel (2026-11-27)
- `vercel.json` provides SPA rewrites, asset caching and security headers. `.vercelignore` keeps local `.env` files out of uploads. Set `VITE_API_BASE_URL` in Vercel. See `../billing-backend/DEPLOYMENT.md`.

## Pending
1. A manual in-browser run of login → product search → cart → checkout → receipt print. The API side of this flow has been verified against the in-memory backend.
2. Pages: Inventory (stock levels, adjustments, movements), Customers, Reports, Users & permissions, Branches & counters, Audit log. The backend already supports all of them.
3. Full super-admin panel: create a business, modules, branding/currency/tax, branches and owners.
4. Suppliers, Expenses, refunds/returns, server-side hold bills, and the industry UIs (tables/KOT, sizes/add-ons, weighted items/expiry, rooms/folio, variants). The backend doesn't support any of these yet, so the frontend hides them.
