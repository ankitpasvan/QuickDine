# QuickDine — Multi-Restaurant Table Booking Platform (MERN)

Original MERN implementation of a multi-restaurant table booking platform,
inspired by the features/flow of the GreatStack tutorial
"Build & Deploy Full Stack Multi Restaurant Booking Platform | MERN Stack"
(https://youtu.be/Olj2fkG6Nf0, live ref https://quickdineout.com).
All code here is written from scratch. The paid source code was NOT bought,
fetched, or copied.

## Stack

- **Backend:** Node.js + Express + Mongoose (MongoDB), JWT auth, port **5000**
- **Frontend:** React + Vite + react-router-dom + axios, port **5173**
- **Database:** MongoDB `quickdine` (local `mongodb://localhost:27017/quickdine` by default)
- **Optional additions:** Docker + docker-compose (backend, frontend, mongo,
  redis), Redis caching (restaurant list/detail/tables, fail-open), Multer
  image uploads with Cloudinary storage and a local `/uploads` fallback
  (see "Optional stack additions" below)

## Features

- **Customer:** browse/search/filter restaurants (cuisine, location, price),
  view restaurant detail + tables + menu, book a table (date, time slot, guests,
  special requests), view/cancel my bookings. Double-booking is rejected:
  same table + same date + same time slot cannot be booked twice, and guests
  cannot exceed table capacity.
- **Owner:** register restaurants (go to Admin for approval), manage own
  restaurants and tables (Indoor/Outdoor/VIP), view and confirm/decline
  bookings for own restaurants.
- **Admin:** approve/reject pending restaurants, view stats (users,
  restaurants, pending, bookings, tables), users list, all bookings.
- **Auth:** JWT, roles `customer` / `owner` / `admin`. Tokens live
  `JWT_EXPIRES_IN` (default 2h); `GET /api/auth/session` returns the token
  expiry so the frontend can auto-log the user out.
- **Phase 2:** reviews & ratings (1–5 stars, one review per user per
  restaurant; booking-less reviews allowed, one per booking when a
  `bookingId` is given; restaurant rating recomputed as the review
  average), menu management (owner CRUD, public list), **Razorpay** payments (Test Mode-ready;
  a booking is confirmed only after Razorpay reports a captured payment, and cancelling a
  confirmed booking initiates a full Razorpay refund — see `RAZORPAY_SETUP.md`), waitlist
  (join/cancel; earliest waiting entry auto-promoted on a booking cancel),
  in-app notifications (booking created/cancelled, waitlist promoted, payment,
  review) with a best-effort email copy only when SMTP is configured.

## Project structure

```
quickdine/
  README.md            <- this file
  GITHUB_SETUP.md      <- what to decide/provide before creating the GitHub repo
  DEPLOYMENT.md        <- Vercel (frontend) + Render (backend) + MongoDB Atlas plan
  docker-compose.yml   <- optional Docker run: backend + frontend + mongo + redis
  .gitignore
  backend/             <- Express API (port 5000)
    server.js  seed.js  package.json  .env.example  README.md  Dockerfile  .dockerignore
    jest.config.js  tests/  (jest + supertest integration tests, `npm test`)
    config/db.js  config/redis.js  config/cloudinary.js
    models/ User.js  Restaurant.js  Table.js  Booking.js
            Review.js  MenuItem.js  Payment.js  Waitlist.js  Notification.js
    controllers/ authController.js  restaurantController.js  bookingController.js  adminController.js
                 reviewController.js  menuController.js  paymentController.js
                 waitlistController.js  notificationController.js
    middleware/auth.js  middleware/upload.js
    utils/imageUpload.js  utils/notify.js  utils/email.js
    routes/ auth.js  restaurants.js  bookings.js  admin.js
            reviews.js  menu.js  payments.js  waitlist.js  notifications.js (thin — URLs + middleware only)
  frontend/            <- React + Vite (port 5173)
    package.json  vite.config.js  vercel.json  index.html  .env.example  README.md  Dockerfile  .dockerignore
    src/main.jsx  src/App.jsx  src/index.css
    src/services/api.js
    src/context/AuthContext.jsx
    src/components/Navbar.jsx
    src/pages/ Home.jsx  Restaurants.jsx  RestaurantDetail.jsx
               Login.jsx  Register.jsx  MyBookings.jsx
               OwnerDashboard.jsx  AdminDashboard.jsx
```

## Seed accounts (created by `npm run seed` in backend)

| Role     | Email               | Password   |
|----------|---------------------|------------|
| Owner    | owner@quickdine.in  | Owner@1234 |
| Customer | demo@quickdine.in   | Demo@1234  |

No admin is seeded by default: to create the first admin, set
`ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env` and re-run the seed
(see `backend/.env.example`). After the first admin exists, further admins
are created by an existing admin via `POST /api/admin/users`.

Seed also creates the 6 approved reference restaurants from
`REFERENCE_DATA_VERCEL.json` (L'Artiste, Kuro Omakase, Terraza Cielo,
Ember Grille, Flora Garden, L'Essence — all Manhattan, NY) with 4 tables
each (24 total), 3 menu items per restaurant (18 total), and 4 sample
reviews from the demo customer (no booking ref). Seed is idempotent
(clears and recreates). The old Indian seed (Spice Route etc.) is replaced;
it is recoverable from `/tmp/quickdine3.tar.gz`.

## Run on the laptop (C:\Users\ASUS\Desktop\QuickDine)

Prerequisites on the laptop: Node v22.15.0 and MongoDB running on
`localhost:27017` (MongoDB Server v8.0.13 is already installed).

1. Copy this `quickdine` folder to `C:\Users\ASUS\Desktop\QuickDine`
   (copy everything EXCEPT `node_modules` and `frontend/dist` — reinstall
   them on the laptop).
2. Backend setup (PowerShell, in `C:\Users\ASUS\Desktop\QuickDine\backend`):
   ```powershell
   copy .env.example .env
   npm install
   npm run seed
   npm run dev
   ```
   Backend runs at http://localhost:5000 — check http://localhost:5000/api/health
3. Frontend setup (new PowerShell window, in
   `C:\Users\ASUS\Desktop\QuickDine\frontend`):
   ```powershell
   copy .env.example .env
   npm install
   npm run dev
   ```
   Frontend runs at http://localhost:5173
4. Open http://localhost:5173, log in as `demo@quickdine.in` / `Demo@1234`
   and book a table; log in as `owner@quickdine.in` / `Owner@1234` for the
   owner dashboard. Admin login works only if an admin was provisioned
   first (set `ADMIN_EMAIL`/`ADMIN_PASSWORD` in `backend/.env` and re-run
   the seed). Change `JWT_SECRET` in `backend/.env` to a long random value
   before any real deployment.

## Optional stack additions (Docker, Redis, Multer, Cloudinary)

Core features above work without any of these — they are optional layers on
top. Nothing below is required for the local run.

### 1. Docker — optional run mode

`docker-compose.yml` (repo root) runs four services: `backend` (port 5000),
`frontend` (port 5173, nginx serving the Vite build), `mongo` (port 27017),
`redis` (port 6379). `backend/Dockerfile` and `frontend/Dockerfile` build the
two apps; `VITE_API_URL` is a frontend build arg (default
`http://localhost:5000/api`).

```powershell
copy backend\.env.example backend\.env   # then set a real JWT_SECRET
docker compose up --build
docker compose down                      # stop; add -v to wipe mongo/redis data
```

Inside compose the backend reaches Mongo/Redis by service name
(`mongodb://mongo:27017/quickdine`, `redis://redis:6379`) — the compose file
sets those, so `backend/.env` keeps the localhost values for the non-Docker run.

### 2. Redis — restaurant list / availability caching (fail-open)

- **What is cached (cache-aside, 60s TTL):** `GET /api/restaurants` listings,
  `GET /api/restaurants/:id`, and `GET /api/restaurants/:id/tables`.
  Code: `backend/config/redis.js` (`getCache` / `setCache` /
  `invalidateRestaurantCache`).
- **What is NEVER cached:** slot availability. The double-booking check in
  `routes/bookings.js` always reads MongoDB live, so a cached listing can
  never cause a double booking.
- **Invalidation:** restaurant create/update/delete, table add, image upload,
  and admin approve/reject all invalidate the affected keys.
- **Fail-open:** `REDIS_URL` unset or Redis down → the client logs a warning
  and every cache call becomes a no-op; the app serves everything from
  MongoDB. Startup never blocks on Redis. Set `REDIS_URL` in
  `backend/.env` (local: `redis://localhost:6379`; compose: `redis://redis:6379`).

### 3. Multer — restaurant image uploads

- `backend/middleware/upload.js`: memory storage, **images only**
  (mimetype must start with `image/`), size limit `UPLOAD_MAX_MB` (default 5 MB).
  Non-images and oversize files get a 400 response, never a 500.
- New endpoint: `POST /api/restaurants/:id/image` (owner of that restaurant
  only; multipart form-data, single `image` field). `POST /api/restaurants`
  and `PUT /api/restaurants/:id` also accept an `image` file field.
- Frontend: Owner Dashboard → "Add a restaurant" has an image file picker,
  and each restaurant card has a photo upload control
  (`restaurantApi.uploadImage` in `src/services/api.js`).

### 4. Cloudinary — image storage (credentials NOT provided yet)

- `backend/config/cloudinary.js` configures Cloudinary **only when all three**
  env vars are set: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
  `CLOUDINARY_API_SECRET`. They are **empty placeholders** in
  `backend/.env.example` — no keys exist here and none were invented. Fill
  them only with the real values from the Cloudinary dashboard when the user
  provides them.
- **Fallback:** when Cloudinary is not configured (or an upload to it fails),
  images are saved under `backend/uploads/` and served at
  `/uploads/<filename>` by the backend (`express.static` in `server.js`).
  The app never crashes over a missing Cloudinary setup.
- Upload logic: `backend/utils/imageUpload.js` (`saveImage` — Cloudinary
  first, local fallback; returns `{ url, provider }`).

## Verification status (in this workspace, 2026-12-09)

- Frontend `npm install` + `npm run build`: **PASS** (Vite 5.4.21, 104 modules,
  built in ~2s, `dist/` produced).
- Backend `node --check` on all 12 JS files: **PASS** (re-verified by coordinator).
- Backend `npm install`: **PASS** (133 packages).
- Backend live start / seed / API calls: **NOT tested here — MongoDB is not
  running in this VM** (server loads cleanly, then exits with
  `MongoDB connection error: connect ECONNREFUSED 127.0.0.1:27017`, as
  expected). Must be tested on the laptop where MongoDB localhost:27017 is
  running, using the commands above.
- Endpoint cross-check (coordinator): every frontend API call maps to a
  real backend route (auth, restaurants, tables, bookings, admin) — no
  mismatches found.

### Additions verified 2026-12-09 (Docker / Redis / Multer / Cloudinary)

- Backend `npm install` with new deps (`redis`, `multer`, `cloudinary`):
  **PASS**.
- `node --check` on all new/changed backend files (`config/redis.js`,
  `config/cloudinary.js`, `middleware/upload.js`, `utils/imageUpload.js`,
  `server.js`, `routes/restaurants.js`, `routes/admin.js`): **PASS**.
- Redis fail-open test (client pointed at a closed port, no Redis running):
  **PASS** — `initRedis()` resolves without throwing, `isRedisReady()` is
  false, `getCache`/`setCache` return/ignore silently.
- Multer file filter + local image-upload fallback (Cloudinary unconfigured):
  **PASS** — image accepted, non-image rejected, file saved under
  `backend/uploads/` with an absolute `/uploads/...` URL (test file removed).
- Frontend `npm run build` after the upload wiring: **PASS**.
- Docker: `docker compose config` validation — Docker CLI is **not installed
  in this VM**, so images were **not** built here; the compose file's YAML
  parses cleanly (validated: services backend/frontend/mongo/redis, volumes
  quickdine-mongo-data/quickdine-redis-data/quickdine-uploads). Build on the
  laptop with `docker compose up --build`.
- Live Docker/Redis/Cloudinary end-to-end: **NOT tested here** — needs the
  laptop (Docker + MongoDB + Redis) and real Cloudinary keys, which have not
  been provided.

## Known minor notes

- `Restaurants.jsx` refetches on each keystroke in the search box (no
  debounce) — works, could be polished later.
- Phase 2 backend (reviews, menu, Razorpay payments, waitlist, notifications,
  auto-logout session endpoint) is built and syntax-verified here, but NOT
  live-tested against MongoDB in this VM — run `cd backend && npm test` on
  the laptop (needs local MongoDB; tests use the `quickdine_test` database).

## Phase 2 verification status (backend, 2026-12-09)

- `node --check` on all new/changed backend files: **PASS** (see below).
- Backend `npm install` with new dep `nodemailer`: **PASS**.
- Live Mongo/Redis end-to-end (seed, bookings, reviews, payments,
  waitlist promotion, notifications): **NOT tested here — MongoDB is not
  running in this VM.** Must be tested on the laptop: `npm run seed`, then
  exercise the new endpoints (reviews, menu, payments, waitlist,
  notifications, `GET /api/auth/session`) against local MongoDB.
- Payments are Razorpay (Test Mode-ready) — mock payments are removed; no payment works
  until real Test Mode keys are added (see `RAZORPAY_SETUP.md`);
  SMTP email is skipped unless real SMTP details are added to `.env`.
