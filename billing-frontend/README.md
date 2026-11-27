# Billing POS — Frontend

React 19 + Vite + Tailwind CSS 4 + React Router + Zustand + Axios + Lucide + Recharts.
One app for all business types; features appear according to the user's role and the business's enabled modules.

## Windows setup

```powershell
cd billing-frontend
npm install
copy .env.example .env      # VITE_API_BASE_URL=http://localhost:5000/api/v1
npm run dev                 # http://localhost:5173
npm run build               # production build in dist/
npm run preview             # serve the production build
```

The backend (`billing-backend`, port 5000) must be running and must list `http://localhost:5173` in `CORS_ORIGINS`.

## POS shortcuts
F2 search/scan · F3 customer · F4 hold · F6 resume · F7 bill discount · F8 pay · F9 new bill · Esc close dialog.
Barcode scanners that send Enter after the code work directly in the search box.

## Printing
Settings → "This device" selects 58 mm, 80 mm or A4 paper and optional auto-print. Printing uses the browser print dialog;
for thermal printers set the printer's paper size and disable headers/footers in the dialog.

## Structure
```
src/api        axios client (token refresh, error parsing) and endpoint wrappers (API_CONTRACT.md only)
src/store      session (user, settings, branch/counter, register) and cart (draft + held bills, per business/branch)
src/components ui kit (Button, Modal, Table, …) and layout (AppShell, selectors)
src/pos        POS screen (product panel, cart, payment, dialogs, quote hook)
src/receipt    receipt layouts and print host
src/pages      dashboard, products, categories, sales, invoice detail, register, settings, admin
```
