# Online demo deployment: Render (backend) + Vercel (frontend)

This deploys the **hosted demo mode**: in-memory storage with no database. Data resets whenever the Render service restarts or sleeps. Real production must use PostgreSQL (`DATA_STORE=postgres`). Without `DEMO_MODE=true` the server refuses to start on in-memory storage in production.

Prerequisite: push the project to a Git repository (GitHub, GitLab or Bitbucket) containing `billing-backend/` and `billing-frontend/`.

## 1. Backend on Render (Web Service)

| Setting | Value |
|---|---|
| Runtime | Node |
| Root Directory | `billing-backend` |
| Build Command | `npm ci && npx prisma generate` |
| Start Command | `npm start` |
| Health Check Path | `/health` |
| Instance | Free is fine for a demo. It sleeps when idle, and the data resets. |

Environment variables (Render → Environment):

| Key | Value |
|---|---|
| `NODE_VERSION` | `22` |
| `APP_ENV` | `production` |
| `DEMO_MODE` | `true` |
| `JWT_SECRET_KEY` | use Render's **Generate** button (random, 32+ chars) |
| `DEMO_PASSWORD` | a strong password of 12+ chars, for the demo owner and cashier logins |
| `CORS_ORIGINS` | `https://<your-app>.vercel.app` (exact frontend URL, no trailing slash; comma-separate several) |
| `DEMO_ADMIN_PASSWORD` | *optional*, 16+ chars. Set it only if you need the super admin; leave it unset to disable that login. |
| `DEMO_BUSINESS_NAME` | *optional*, e.g. `Yoro Demo Store` |

Do **not** set `PORT`; Render provides it and the server reads it automatically. Do not set `DATABASE_URL`.

Check: `https://<your-service>.onrender.com/health` → `{"status":"ok","demo":true}`.

## 2. Frontend on Vercel

| Setting | Value |
|---|---|
| Framework Preset | Vite |
| Root Directory | `billing-frontend` |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Install Command | `npm install` (default) |

Environment variable (Vercel → Settings → Environment Variables, Production):

| Key | Value |
|---|---|
| `VITE_API_BASE_URL` | `https://<your-service>.onrender.com/api/v1` |

`vercel.json` already rewrites every route to `index.html`, so refreshing `/pos` or `/sales/12` works. After changing `VITE_API_BASE_URL`, **redeploy**, because Vite bakes it in at build time.

## 3. Connect the two
1. Deploy the backend first and copy its URL.
2. Set `VITE_API_BASE_URL` on Vercel and deploy. Copy the Vercel URL.
3. Set `CORS_ORIGINS` on Render to that exact Vercel URL. Render redeploys automatically.

## Demo logins
- Owner: `owner@demo.local` / value of `DEMO_PASSWORD`
- Cashier: `cashier@demo.local` / value of `DEMO_PASSWORD`
- Super admin: `superadmin@demo.local` / value of `DEMO_ADMIN_PASSWORD` (only if set)

Change the emails with `DEMO_OWNER_EMAIL`, `DEMO_CASHIER_EMAIL` and `DEMO_ADMIN_EMAIL` if you like.

## Safeguards in demo mode
- The server refuses to start without `JWT_SECRET_KEY`, a 12+ char `DEMO_PASSWORD` and `CORS_ORIGINS`. There are no default credentials, and passwords are never logged.
- The super admin is disabled unless `DEMO_ADMIN_PASSWORD` is set.
- Login is limited to 10 attempts per IP per 15 minutes (`LOGIN_RATE_LIMIT`). Helmet security headers are on, and CORS allows only the listed origins.
- In-memory data is wiped on every restart. Don't enter real customer data.
