# CLAUDE.md — billing-backend

Node.js (ES modules) + Express 5 + Prisma/PostgreSQL modular monolith for one universal, multi-tenant billing product.
`_python_backup/` is the archived FastAPI version — reference only, do not edit or read `.venv`.

## Architecture
- `src/routes/index.js`: route → auth middleware (`anyUser`, `superAdmin`, `anyBusinessUser`, `management`, `ownerOnly`, `requireModule(module, ...roles)`) → `validate(zodSchema, 'body'|'query')` / `intParam` → controller.
- Controllers map request/response (use `lib/serialize.js` for every response shape). Business logic lives in `src/services`.
- `req.ctx` (`middleware/auth.js` `Ctx`): user, business (+settings). **Every tenant query filters `business_id: ctx.businessId`.** Branch-scoped roles use `ctx.getBranch()` / `ctx.branchWhere()`. Cross-tenant ids → 404.
- Feature flags: `Business.enabled_modules` (JSON). Keys/presets in `src/core/features.js`; `IMPLEMENTED_MODULES` = modules with endpoints.
- Pricing: `services/pricing.service.js` is pure Decimal math. Checkout (`services/billing.service.js`) = one `prisma.$transaction`: invoice → stock row locks (`SELECT … FOR UPDATE`, sorted product ids) → items/payments → atomic sequence `UPDATE … RETURNING` (last) → audit.
- Stock changes only through `services/inventory.service.js#applyMovement` (writes the ledger).
- Audit: `record(tx, …)` inside the same transaction as the change.

## Rules
- Money: `Prisma.Decimal` via `lib/money.js` (`D`, `roundMoney`, `m2/q3/r4`). Never use JS number math for money. Decimals are JSON strings with fixed scale.
- Never trust client prices/totals. Never hard-delete invoices, items, payments or stock movements.
- Errors: throw helpers from `lib/errors.js` (`{"detail": {"code","message"}}`); validation → 422 list.
- Keep `API_CONTRACT.md` as the contract; the frontend depends on it. Update it and `PROJECT_STATUS.md` with every change.
- Schema changes: edit `prisma/schema.prisma`, then `npx prisma migrate dev --name …`.
- Secrets only from env. Don't add endpoints for unimplemented modules.
- Run `npm test` (needs `TEST_DATABASE_URL`, a disposable DB) after changes.
