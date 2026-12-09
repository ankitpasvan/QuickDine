# QuickDine — Backend

Multi-Restaurant Table Booking Platform backend, built with **Node.js + Express + Mongoose** (MongoDB). Original code written for the QuickDine MERN app.

## Setup

```bash
cd backend
npm install
cp .env.example .env   # then set a real JWT_SECRET
```

Make sure MongoDB is running locally (`mongodb://localhost:27017/quickdine`) or set `MONGO_URI` in `.env` to a remote cluster.

## Run

```bash
npm run dev    # nodemon, auto-reload
npm start      # production
npm run seed   # idempotent seed: wipes and recreates demo data
npm test       # jest + supertest integration tests (needs local MongoDB; uses the `quickdine_test` database, never `quickdine`)
```

Server runs on **http://localhost:5000** (or `PORT` from `.env`).

## Environment

| Variable | Default | Description |
| --- | --- | --- |
| `MONGO_URI` | `mongodb://localhost:27017/quickdine` | MongoDB connection string |
| `JWT_SECRET` | — | Secret for signing JWTs (required) |
| `JWT_EXPIRES_IN` | `2h` | JWT lifetime; frontend auto-logs out at expiry (`GET /api/auth/session` returns `expiresAt`) |
| `PORT` | `5000` | Server port |
| `REDIS_URL` | — (unset = no cache) | Redis URL for restaurant caching, e.g. `redis://localhost:6379` (compose: `redis://redis:6379`) |
| `UPLOAD_MAX_MB` | `5` | Max restaurant image upload size in MB |
| `CLOUDINARY_CLOUD_NAME` | — (empty = local fallback) | Cloudinary cloud name (only when user provides keys) |
| `CLOUDINARY_API_KEY` | — (empty = local fallback) | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | — (empty = local fallback) | Cloudinary API secret |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | — (empty = email skipped) | SMTP for notification emails (nodemailer). Empty = in-app notifications only, email logged and skipped |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | — (empty = payments unavailable) | Razorpay Test Mode keys from the Dashboard (see `RAZORPAY_SETUP.md`). Empty = create-order / verify / refund return 503; there is no mock payment path |
| `RAZORPAY_WEBHOOK_SECRET` | — (empty = webhooks unavailable) | Webhook Secret from Dashboard → Settings → Webhooks (see `RAZORPAY_SETUP.md`). Empty = webhook returns 503 |
| `BOOKING_FEE_PER_GUEST` | `199` | Booking fee in rupees per guest; totalAmount = guests × fee (server-side only) |
| `BOOKING_PAYMENT_TIMEOUT_MINUTES` | `15` | Minutes a `pending_payment` booking stays payable before the sweeper cancels it |

Never commit `.env` — only `.env.example` (placeholders) is in the repo.
Cloudinary keys are empty placeholders until the user provides real ones.

## Seed accounts

| Role | Email | Password |
| --- | --- | --- |
| Owner | `owner@quickdine.in` | `Owner@1234` |
| Customer | `demo@quickdine.in` | `Demo@1234` |

The first admin is NOT seeded by default: set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in backend/.env and re-run the seed to create it (see `.env.example`). After the first admin exists, further admins are created by an existing admin via `POST /api/admin/users`.

Seed creates the 6 approved reference restaurants from `REFERENCE_DATA_VERCEL.json` (owned by the owner account) with 4 tables each (24 total), 3 menu items per restaurant (18 total), and 4 sample reviews from the demo customer (no booking ref). The sample reviews do NOT change the stored ratings: after creating them the seed re-asserts each restaurant's reference rating/reviewCount (L'Artiste 4.9/124, Kuro Omakase 4.8/92, Terraza Cielo 4.7/205, Ember Grille 4.6/142, Flora Garden 4.8/110, L'Essence 4.9/88). Seed counts: 2 users (+1 admin only if `ADMIN_EMAIL`/`ADMIN_PASSWORD` are set at seed time) / 6 restaurants / 24 tables / 18 menu items / 4 reviews / 0 bookings.

- L'Artiste — French, Manhattan, NY ($$$$)
- Kuro Omakase — Japanese, Manhattan, NY ($$$$)
- Terraza Cielo — Italian, Manhattan, NY ($$$)
- Ember Grille — Steakhouse, Manhattan, NY ($$$$)
- Flora Garden — Vegetarian, Manhattan, NY ($$$)
- L'Essence — French, Manhattan, NY ($$$$)

## API endpoints

All routes are under `/api`. Protected routes need `Authorization: Bearer <token>`.

### Health

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| GET | `/` | — | API running |
| GET | `/api/health` | — | `{ status: "ok" }` |

### Auth — `/api/auth`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | — | Register as `customer` or `owner`; returns token + user |
| POST | `/api/auth/login` | — | Login; returns token + user |
| GET | `/api/auth/me` | Yes | Current user |
| GET | `/api/auth/session` | Yes | Current user + `expiresAt` (ISO) of the current token — frontend uses it to auto-log out at expiry |

### Restaurants — `/api/restaurants`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/restaurants` | — | Approved restaurants; filters `?cuisine=&location=&search=&priceRange=` |
| GET | `/api/restaurants/:id` | — | One restaurant |
| POST | `/api/restaurants` | Owner | Create (starts as `pending`); JSON `image` URL or multipart `image` file |
| PUT | `/api/restaurants/:id` | Owner of it | Update; also accepts an `image` file field |
| POST | `/api/restaurants/:id/image` | Owner of it | Upload/replace image (multipart, single `image` file; images only, max `UPLOAD_MAX_MB`) |
| DELETE | `/api/restaurants/:id` | Owner of it | Delete (+ its tables) |
| GET | `/api/restaurants/owner/mine` | Owner | Own restaurants, any status |
| GET | `/api/restaurants/:id/tables` | — | Tables of a restaurant |
| POST | `/api/restaurants/:id/tables` | Owner of it | Add a table |

### Bookings — `/api/bookings`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| POST | `/api/bookings` | Yes | Book a table. Rejects double-booking (400), over-capacity (400), unapproved restaurant (400) |
| GET | `/api/bookings/my` | Yes | Signed-in user's bookings (populated) |
| GET | `/api/bookings/owner` | Owner | Bookings for owner's restaurants |
| PUT | `/api/bookings/:id/cancel` | Customer or restaurant owner | Cancel a booking |
| PUT | `/api/bookings/:id/status` | Restaurant owner | Set `confirmed` / `completed` / `cancelled` |

Booking body: `{ restaurantId, tableId, date, timeSlot, startTime?, endTime?, guests, specialRequests? }`

Cancelling a booking (either cancel endpoint) also initiates a full Razorpay refund of any captured payment for it (when Razorpay is configured; the webhook later confirms the refund) and promotes the earliest waiting waitlist entry for the same restaurant/date/time slot, notifying that user. Creating/cancelling a booking creates an in-app notification for the customer (email copy only when SMTP is configured).

### Reviews & Ratings — `/api/restaurants/:id/reviews` + `/api/reviews`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| POST | `/api/restaurants/:id/reviews` | Yes | Add a review `{ rating 1-5, comment?, bookingId? }`. With `bookingId`: only that booking's customer, once per booking. Without `bookingId`: allowed (booking-less review), one per user per restaurant (unique index). Restaurant owner is notified |
| GET | `/api/restaurants/:id/reviews` | — | Reviews for a restaurant, newest first |
| GET | `/api/reviews/my` | Yes | Signed-in user's own reviews |
| DELETE | `/api/reviews/:id` | Author or admin | Delete a review |

After every create/delete, the restaurant's `rating` is recomputed as the average of its reviews, rounded to 1 decimal (0 when no reviews).

### Menu — `/api/restaurants/:id/menu` + `/api/menu`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/restaurants/:id/menu` | — | Menu items (`?available=true` filters); sorted by category, name |
| POST | `/api/restaurants/:id/menu` | Owner of it | Add item `{ name, description?, price >= 0, category?, isVeg?, image?, available? }` |
| PUT | `/api/menu/:id` | Owner of it | Update an item |
| DELETE | `/api/menu/:id` | Owner of it | Delete an item |

### Payments (Razorpay) — `/api/payments`

Real gateway, Test Mode-ready — no mock payments. A booking starts as `pending_payment` (totalAmount = guests × `BOOKING_FEE_PER_GUEST`, default ₹199/guest) and becomes `confirmed` only after Razorpay reports a captured payment (checkout verify or the `payment.captured` webhook). Without `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`, create-order / verify / refund return 503. Full setup, webhook creation and the Test Mode checklist: `RAZORPAY_SETUP.md`.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| POST | `/api/payments/create-order` | Yes | Create a Razorpay order for own `pending_payment` booking `{ bookingId }` only; returns `{ orderId, amount (paise), currency, keyId }` |
| POST | `/api/payments/verify` | Yes | Verify a Checkout payment `{ razorpay_order_id, razorpay_payment_id, razorpay_signature, bookingId }`; signature-checked server-side, payment must be `captured` on Razorpay; idempotent |
| POST | `/api/payments/webhook` | — (signature) | Razorpay webhook (`X-Razorpay-Signature` over the raw body); handles `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`; unknown events ignored with 200 |
| POST | `/api/payments/:id/refund` | Admin | Refund a captured payment `{ amount? }` (rupees, omitted = full); refund settles via webhook |
| GET | `/api/payments/my` | Yes | Signed-in user's payments |
| GET | `/api/payments/booking/:bookingId` | Booking owner, restaurant owner, or admin | Payments for one booking |

Cancelling a confirmed booking initiates a full Razorpay refund of its captured payment; the webhook later settles the refund status.

### Waitlist — `/api/waitlist`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| POST | `/api/waitlist` | Yes | Join `{ restaurantId, date, timeSlot, guests }` |
| GET | `/api/waitlist/my` | Yes | Signed-in user's waitlist entries |
| GET | `/api/waitlist/restaurant/:id` | Owner of it | Waitlist for a restaurant |
| PUT | `/api/waitlist/:id/cancel` | Entry's user, restaurant owner, or admin | Cancel an entry |

When a booking is cancelled, the earliest `waiting` entry for the same restaurant/date/time slot is auto-promoted to `promoted` and that user gets a notification.

### Notifications — `/api/notifications`

In-app notifications are saved to MongoDB on: booking created, booking cancelled, waitlist promoted, payment paid, review created (restaurant owner). An email copy is sent via nodemailer only when SMTP is configured in `.env`; otherwise the email step logs and skips — notifications are never lost because of missing SMTP.

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/notifications/my` | Yes | Signed-in user's notifications, newest first (includes `unreadCount`) |
| PUT | `/api/notifications/:id/read` | Own only | Mark one notification read |
| PUT | `/api/notifications/read-all` | Yes | Mark all of the user's notifications read |

### Auto-logout (backend part)

- Tokens live `JWT_EXPIRES_IN` (default `2h`, set in `.env`), not a fixed 7 days.
- `GET /api/auth/session` returns `{ success, user, expiresAt }` where `expiresAt` is the ISO expiry derived from the token's `exp` claim. The frontend logs the user out when that time passes (and when a booking's time slot ends — frontend rule).

### Admin — `/api/admin` (admin only)

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/admin/restaurants/pending` | Restaurants awaiting approval |
| PUT | `/api/admin/restaurants/:id/approve` | Approve a restaurant |
| PUT | `/api/admin/restaurants/:id/reject` | Reject a restaurant |
| GET | `/api/admin/users` | All users (no password hashes) |
| GET | `/api/admin/bookings` | All bookings (populated) |
| GET | `/api/admin/stats` | Counts: users, restaurants, pending, bookings, tables |

## Optional stack additions (Docker, Redis, Multer, Cloudinary)

### Docker

`backend/Dockerfile` (Node 22, `npm install --omit=dev`) and the root
`docker-compose.yml` run backend + frontend + mongo + redis together:

```bash
cp .env.example .env   # set a real JWT_SECRET
docker compose up --build
```

Local run without Docker is unchanged (`npm run dev` against local MongoDB).
In compose, `MONGO_URI`/`REDIS_URL` are overridden to the `mongo`/`redis`
service names.

### Redis caching (fail-open)

`config/redis.js` — cache-aside for `GET /api/restaurants` (60s TTL),
`GET /api/restaurants/:id`, `GET /api/restaurants/:id/tables`. Writes and
admin approve/reject invalidate the affected keys. Slot availability is
never cached (the booking double-booking check always reads MongoDB live).
If `REDIS_URL` is unset or Redis is down, caching silently disables itself
and the app serves everything from MongoDB; startup never blocks on Redis.

### Multer + Cloudinary image uploads

`middleware/upload.js` (Multer, memory storage, images only, max
`UPLOAD_MAX_MB` MB) + `utils/imageUpload.js` (`saveImage`). Cloudinary is
used only when `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` /
`CLOUDINARY_API_SECRET` are all set (`config/cloudinary.js`); otherwise —
and if a Cloudinary upload fails — images are stored under `backend/uploads/`
and served at `/uploads/<filename>`. Cloudinary keys are empty placeholders
in `.env.example` until the user provides real ones.

## Project structure

```
backend/
├── server.js            # App entrypoint, route mounting, error handling
├── seed.js              # Idempotent seed script (users, restaurants, tables, menus, reviews)
├── package.json
├── .env.example
├── jest.config.js       # Jest config (tests use the `quickdine_test` database)
├── tests/               # Integration tests: setup.js (pins test env) + api.test.js (supertest)
├── Dockerfile           # Node 22, production install
├── .dockerignore
├── config/
│   ├── db.js            # MongoDB connection
│   ├── redis.js         # Optional Redis client (fail-open cache-aside)
│   └── cloudinary.js    # Optional Cloudinary config (empty unless keys set)
├── utils/
│   ├── imageUpload.js   # saveImage: Cloudinary first, local /uploads fallback
│   ├── notify.js        # createNotification: DB notification + best-effort email
│   └── email.js         # nodemailer sendEmail — only when SMTP is configured
├── models/
│   ├── User.js          # bcrypt-hashed passwords, role customer/owner/admin
│   ├── Restaurant.js    # status pending/approved/rejected, rating (review average)
│   ├── Table.js         # capacity, type Indoor/Outdoor/VIP
│   ├── Booking.js       # date + timeSlot, status confirmed/cancelled/completed
│   ├── Review.js        # rating 1-5, optional booking ref (one review per booking)
│   ├── MenuItem.js      # name, price >= 0, category, isVeg, available
│   ├── Payment.js       # Razorpay payments: method optional (UPI/Card/Cash legacy + upi/card/netbanking/wallet/emi/paylater), status created/captured/failed/refunded/cancelled/refund_initiated
│   ├── Waitlist.js      # status waiting/promoted/cancelled
│   └── Notification.js  # type booking_created/cancelled, waitlist_promoted, payment, review
├── controllers/
│   ├── authController.js       # register / login / me / session (JWT_EXPIRES_IN, default 2h)
│   ├── restaurantController.js # restaurants + tables, Redis caching
│   ├── bookingController.js    # bookings, double-booking check (live MongoDB); cancel initiates a Razorpay refund of captured payments + promotes waitlist
│   ├── adminController.js      # pending approvals, users, bookings, stats
│   ├── reviewController.js     # reviews + restaurant rating recompute
│   ├── menuController.js       # menu CRUD (owner/admin only for writes)
│   ├── paymentController.js    # Razorpay payments (create-order / verify / webhook / refund)
│   ├── waitlistController.js   # waitlist join / list / cancel
│   └── notificationController.js # notifications: list, mark read, mark all read
├── middleware/
│   ├── auth.js          # JWT auth + role authorization
│   └── upload.js        # Multer: images only, size limit
└── routes/              # thin — URLs + middleware only
    ├── auth.js
    ├── restaurants.js
    ├── bookings.js
    ├── admin.js
    ├── reviews.js       # nested /api/restaurants/:id/reviews + top-level /api/reviews
    ├── menu.js          # nested /api/restaurants/:id/menu + top-level /api/menu
    ├── payments.js
    ├── waitlist.js
    └── notifications.js
```
