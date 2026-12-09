# QuickDine — Authentication & Authorization Architecture

Production-quality auth for a MERN app (MongoDB + Express + React + Node, JWT).
Customer registration is public; **admin registration is never public**.

## The rules

| Actor | How the account is created | Role assignment |
|---|---|---|
| Customer | Public sign-up (auth modal or `/register` fallback) | Backend forces `role: 'customer'` — the role in the request body is ignored |
| Owner | Public sign-up with role `owner` (the modal currently offers customer sign-up only; owner sign-up is available via the register flow) | Backend allows `owner` only — any other value becomes `customer` |
| Admin | **Never** via a public API. Two paths only (below) | Set server-side only |

## 1. How roles are enforced (never trust the frontend)

- `backend/middleware/auth.js` — `auth` verifies the JWT **signature** with
  `JWT_SECRET`, then re-fetches the user from the database by id. The role
  used for authorization comes from the **database row, not the token
  payload**, so editing the JWT payload or the `role` field in a request
  cannot escalate privileges. Tampered/expired tokens fail with **401**.
- `authorize(...roles)` runs after `auth` and returns **403** when the
  DB role is not in the allowed list.
- `backend/controllers/authController.js` — `register` coerces the role:
  `role === 'owner' ? 'owner' : 'customer'`. Sending `role: 'admin'` in a
  register request creates a **customer**. There is no endpoint that lets a
  user change their own role: `role: 'admin'` is set in exactly two places
  in the whole backend — `backend/seed.js` (first-admin bootstrap) and
  `backend/controllers/adminController.js` (`createAdmin`, admin-only).
- Passwords: `bcryptjs`, `genSalt(10)`, hashed in a `pre('save')` hook only
  when the password changed. `password` is `select: false` and
  `toPublicJSON()` never returns the hash.
- JWT lifetime: `JWT_EXPIRES_IN` (default `2h`). The frontend auto-logs the
  user out at expiry (`GET /api/auth/session` returns `expiresAt`) and when
  a confirmed booking time slot ends.

## 2. First administrator — env-driven seed (no hardcoded password)

The seed script (`backend/seed.js`) used to hardcode the admin password and
print it. That is removed. The first admin is provisioned like this:

```bash
# backend/.env  (never commit .env)
ADMIN_EMAIL=admin@quickdine.in
ADMIN_PASSWORD=<a long random password, your choice>
```

Then run `npm run seed` in `backend/`. If **both** variables are set, the
seed creates one admin user (`QuickDine Admin`, that email, that password,
hashed by the User model) and prints only the email
(`Admin account created for <email>`) — the password is **never printed**.
If either variable is missing or empty, **no admin is created** and the seed
prints a warning telling you to set them and re-run seed.

Demo accounts (low privilege, unchanged): `owner@quickdine.in` /
`Owner@1234` and `demo@quickdine.in` / `Demo@1234`. These are demo data
only — the privileged account is the env-driven one above.

## 3. Provisioning further admins — admin-only endpoint

Only an existing administrator can create another administrator:

- `POST /api/admin/users` — behind `auth` + `authorize('admin')`.
  Body: `{ name, email, password }` (password ≥ 6 chars). Duplicate email
  → `400 Email already registered`. Success → `201` with the public user
  JSON (never the hash). No invitation codes, no expiry machinery — the
  admin creates the account directly from the Admin Dashboard
  ("Create administrator" section), which calls this endpoint.
- There is **no public admin registration page** and no public admin
  registration in the auth modal (the option was removed entirely).

## 4. Separate admin login — Option A (recommended and implemented)

| | Customer | Admin |
|---|---|---|
| Interface | Auth modal (existing QuickDine design) on top of the current page | Separate page `/admin/login` — "QuickDine Admin Console", dark charcoal/white, distinct from the customer site |
| Login API | `POST /api/auth/login` (same endpoint) | `POST /api/auth/login` (same endpoint) |
| Role check | The modal **refuses** admin accounts: if login returns `role: 'admin'`, no session is saved and the modal shows "This is an administrator account. Please sign in at the Admin Console." with a link to `/admin/login` | `/admin/login` **refuses** non-admin accounts: if login returns any other role, no session is saved and it shows "This login is for administrators." |
| After login | Customer stays on the page (or goes to the stored destination, e.g. `/my-bookings`); owners go to `/owner` | Admin goes to `/admin` |
| Route | Modal (URL unchanged); `/login` and `/register` are modal fallbacks | `/admin/login` is a public route; `/admin` is `ProtectedRoute roles={['admin']}` |

Why Option A over a shared modal: the admin entry point is visually and
routewise distinct, so an admin never signs in through the customer flow
by accident, and the customer modal never handles privileged sessions.
The backend is the real gate in both cases — the frontend separation is
UX, not security.

## 5. Rotating the admin password

1. Change `ADMIN_PASSWORD` in `backend/.env` (keep `ADMIN_EMAIL` the same).
2. Re-run `npm run seed` in `backend/`.
   (Seed is idempotent — it wipes and recreates demo data. Do this in a
   maintenance window: bookings/reviews created since the last seed are
   wiped by any seed run.)
3. Existing admin sessions keep working until their JWT expires (max 2h),
   then the admin must sign in again with the new password.

To rotate without wiping data, an existing admin can create a replacement
admin via the dashboard (`POST /api/admin/users`) and then the old admin
account can be removed from the database directly.

## 6. Route audit (backend — all routes, protection in place)

Public = no auth. Auth = valid JWT required. Roles are checked against
the **database** role. Ownership checks live in the controllers where
noted.

| Route | Protection |
|---|---|
| `GET /`, `GET /api/health` | Public |
| `POST /api/auth/register` | Public — role coerced to customer/owner only |
| `POST /api/auth/login` | Public |
| `GET /api/auth/me`, `GET /api/auth/session` | Auth |
| `GET /api/restaurants` | Public (approved only). `?status=` requires a **verified** owner/admin JWT — 401 no/invalid token, 403 wrong role |
| `GET /api/restaurants/owner/mine` | Auth + owner/admin |
| `GET /api/restaurants/:id` | Public, any status — **by design** (direct-link visibility, documented in the route file) |
| `POST /api/restaurants`, `PUT /api/restaurants/:id`, `POST /api/restaurants/:id/image`, `DELETE /api/restaurants/:id` | Auth + owner/admin (+ controller checks the caller owns the restaurant, unless admin) |
| `GET /api/restaurants/:id/tables` | Public |
| `POST /api/restaurants/:id/tables` | Auth + owner/admin (+ ownership check) |
| `POST /api/bookings`, `GET /api/bookings/my` | Auth (any role) |
| `GET /api/bookings/owner` | Auth + owner/admin |
| `PUT /api/bookings/:id/cancel` | Auth (controller: booking's customer or restaurant's owner) |
| `PUT /api/bookings/:id/status` | Auth + owner/admin |
| `POST /api/admin/users` | Auth + **admin** (new — admin provisioning) |
| `GET /api/admin/restaurants/pending`, `PUT /api/admin/restaurants/:id/approve`, `PUT /api/admin/restaurants/:id/reject`, `GET /api/admin/users`, `GET /api/admin/bookings`, `GET /api/admin/stats` | Auth + **admin** |
| `POST /api/restaurants/:id/reviews` | Auth |
| `GET /api/restaurants/:id/reviews` | Public |
| `GET /api/reviews/my` | Auth |
| `DELETE /api/reviews/:id` | Auth (controller: review's author or admin) |
| `GET /api/restaurants/:id/menu` | Public |
| `POST /api/restaurants/:id/menu`, `PUT /api/menu/:id`, `DELETE /api/menu/:id` | Auth + owner/admin (+ ownership check) |
| `POST /api/payments/create`, `GET /api/payments/my`, `GET /api/payments/booking/:bookingId` | Auth (controller checks booking ownership) |
| `POST /api/waitlist`, `GET /api/waitlist/my` | Auth |
| `GET /api/waitlist/restaurant/:id` | Auth + owner/admin |
| `PUT /api/waitlist/:id/cancel` | Auth (controller: entry's user, restaurant owner, or admin) |
| `GET /api/notifications/my`, `PUT /api/notifications/read-all`, `PUT /api/notifications/:id/read` | Auth (own notifications only) |

### Findings fixed in this change

1. **Hardcoded admin password in `backend/seed.js`** (and printed in the
   console) — removed; first admin is now env-driven (section 2). Also
   removed from `backend/README.md`.
2. **Public admin registration in the auth modal** — removed entirely;
   the modal is customer-only and refuses admin logins (section 4).
3. **`GET /api/restaurants?status=` authorization gap** — the old code
   only checked that an `Authorization` header started with `Bearer ` and
   never verified the token or the role, so any signed-in customer could
   list pending/rejected restaurants. Now the JWT is verified and the
   database role must be `owner` or `admin` (401/403 otherwise).

### Known design choices (not vulnerabilities)

- Booking-less reviews are allowed by design: a user may review a restaurant without a booking (the seed sample reviews and the detail page depend on it). One review per user per restaurant is still enforced (unique index on `{ user, restaurant }`), plus one review per booking when a `bookingId` is supplied.
- `GET /api/restaurants/:id` is public for any status (unapproved
  restaurants are visible by direct link). Change the route if that
  should be restricted.
- Demo owner/customer passwords remain hardcoded in the seed as
  low-privilege demo data (section 2). Rotate them by editing the seed
  if the demo ever goes public.
- There is no admin invitation / expiring single-use invite mechanism:
  provisioning is direct creation by an existing admin over an
  admin-only endpoint, which satisfies the requirement without extra
  machinery. Add invites only if admin creation must happen without an
  existing admin being signed in.
