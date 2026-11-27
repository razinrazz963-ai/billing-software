# CLAUDE.md — billing-frontend

React + Vite + Tailwind 4 (JS). Single app for all industries; UI gated by role + `enabled_modules` from `/auth/me`.

## Rules
- Use only endpoints in `../billing-backend/API_CONTRACT.md`, via `src/api/endpoints.js`. No fake data in real flows.
- Totals, taxes and invoice numbers come from the backend (`/billing/quote`, `/billing/checkout`). Never compute charged amounts client-side. For display helpers, use the exact BigInt helpers `toMinor`/`fromMinor` in `lib/format.js`.
- Checkout must send `Idempotency-Key` = `cart.idemKey`. The key rotates whenever the cart changes and is reused on retry.
- Tenant-scoped local state (draft cart, held bills, recent items) is keyed by business/branch(/user) and cleared via `onTenantReset` on logout.
- Reuse `components/ui` (Button, Field, Input, Modal, Table, Panel, Badge, Toggle). Use Lucide icons, not emojis. Brand colour comes from `brand-*` classes (CSS variables).
- Add nav items in `lib/nav.js` only when the page exists and the backend supports it.
- Do not modify `billing-backend` without explicit permission.
- Verify with `npm run build`; keep `PROJECT_STATUS.md` current.
