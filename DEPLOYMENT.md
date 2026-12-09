# Deployment plan — QuickDine

**Nothing on this page has been deployed.** This is the plan only; no
service has been created and no credentials exist yet.

## Recommended target

| Piece | Service | Why |
| --- | --- | --- |
| Frontend (React + Vite SPA) | **Vercel** | Static hosting, free tier fits, SPA rewrites via `frontend/vercel.json` |
| Backend (Express API) | **Render** (Web Service, free tier) | Node hosting, env vars in the dashboard, sleeps on inactivity on the free tier (first request after idle is slow — expected) |
| Database | **MongoDB Atlas** (free M0 cluster) | Managed MongoDB; the backend already connects via `MONGO_URI` |

No other services are needed. Redis, Cloudinary and SMTP are all
optional and fail-open/empty by default.

## Environment variables (NAMES ONLY — no values in this file)

### Vercel (frontend)

| Variable | Value it needs (set in the Vercel dashboard) |
| --- | --- |
| `VITE_API_URL` | The deployed backend base URL + `/api`, e.g. `https://<render-service>.onrender.com/api` |

`VITE_API_URL` is baked in at **build time** — set it before the first
Vercel build, and redeploy the frontend if the backend URL ever changes.

### Render (backend)

Set these in the Render dashboard (Environment tab) for the web service.
Only `MONGO_URI` and `JWT_SECRET` are required; the rest have defaults
or are optional.

| Variable | Required? | Notes |
| --- | --- | --- |
| `MONGO_URI` | Yes | MongoDB Atlas connection string for the `quickdine` database |
| `JWT_SECRET` | Yes | **Generate a fresh long random value for production** — never reuse the workspace `backend/.env` value |
| `JWT_EXPIRES_IN` | No | Default `2h` |
| `PORT` | No | Render sets this itself; the backend already reads `process.env.PORT` |
| `CORS_ORIGIN` | Yes (for production) | The deployed frontend origin, e.g. `https://<project>.vercel.app` (comma-separated if more than one) |
| `REDIS_URL` | No | Unset = no cache (fail-open) |
| `UPLOAD_MAX_MB` | No | Default `5` |
| `CLOUDINARY_CLOUD_NAME` | No | Empty = local `/uploads` fallback |
| `CLOUDINARY_API_KEY` | No | Empty = local `/uploads` fallback |
| `CLOUDINARY_API_SECRET` | No | Empty = local `/uploads` fallback |
| `SMTP_HOST` | No | Empty = in-app notifications only, email skipped |
| `SMTP_PORT` | No | — |
| `SMTP_USER` | No | — |
| `SMTP_PASS` | No | — |
| `SMTP_FROM` | No | — |
| `RAZORPAY_KEY_ID` | No | Empty = mock payments (no real money) |
| `RAZORPAY_KEY_SECRET` | No | Empty = mock payments |
| `ADMIN_EMAIL` | Only for first-admin provisioning | Set ONLY when deliberately creating the first admin, then remove |
| `ADMIN_PASSWORD` | Only for first-admin provisioning | Set ONLY when deliberately creating the first admin, then remove |

`NODE_ENV` should be `production` on Render. Note the seed guard: with
`NODE_ENV=production` the seed refuses to run unless `FORCE_SEED=true`
is also set — that is deliberate, so a production database is never
wiped by accident.

## Steps, in order

1. **MongoDB Atlas** — create a free M0 cluster; create a database user
   (username + strong password, stored in Atlas, not in this repo);
   Network Access → allow the Render service to connect (Atlas "allow
   access from anywhere" `0.0.0.0/0` is the simple option; restrict it
   later if needed); create the database `quickdine`; copy the
   connection string — it becomes `MONGO_URI`.
2. **Render backend** — create a Web Service from the GitHub repo (see
   `GITHUB_SETUP.md`; the repo must exist first). Root directory:
   `backend`. Build command: `npm install`. Start command: `node server.js`.
   Set the env vars from the table above (`MONGO_URI`, a fresh
   `JWT_SECRET`, `CORS_ORIGIN` — use a placeholder for now, corrected in
   step 5). Deploy and check `https://<render-service>.onrender.com/api/health`
   returns `status: "ok"` with `mongo: "connected"`.
3. **Seed production data (once, deliberately)** — the seed wipes and
   recreates demo data, so run it exactly once against Atlas, from the
   laptop (never from the workspace VM): set `MONGO_URI` to the Atlas
   string in a local `backend/.env` copy, then `npm run seed`. To create
   the first admin at the same time, set `ADMIN_EMAIL`/`ADMIN_PASSWORD`
   in that same local `.env` for this one run. Do NOT set
   `FORCE_SEED=true` on Render itself.
4. **Vercel frontend** — import the same GitHub repo; root directory:
   `frontend`; framework preset Vite; build command `npm run build`;
   output directory `dist`. Set `VITE_API_URL` to
   `https://<render-service>.onrender.com/api` BEFORE the first build
   (it is baked in at build time). Deploy. `frontend/vercel.json`
   already contains the SPA rewrite (all routes → `/index.html`).
5. **Point CORS at the real frontend** — back in the Render dashboard,
   set `CORS_ORIGIN` to the exact Vercel URL (e.g.
   `https://<project>.vercel.app`) and redeploy/restart the backend.
6. **Verify end to end** — open the Vercel URL; the homepage must list
   the 6 reference restaurants; log in as the demo customer, book a
   table, confirm the booking appears in My Bookings; log in as the
   owner and check the Owner Dashboard; log in as the admin (if one was
   provisioned) and check `/admin/stats`.
7. **After go-live** — confirm the workspace `backend/.env` was never
   pushed (see `GITHUB_SETUP.md`); rotate the Atlas database-user
   password and the `JWT_SECRET` if either was ever shared in chat;
   remove `ADMIN_EMAIL`/`ADMIN_PASSWORD` from any `.env` that still
   has them.

## What is NOT deployed here

- Docker/`docker-compose.yml` is the local-run alternative, not the
  deployment path in this plan.
- Payments stay **mock** (`MOCK_` transaction ids, no real money) until
  real Razorpay keys are provided and the payment controller is rewired.
- Email notifications stay in-app-only until real SMTP details are
  provided.
