# QuickDine — Frontend

Multi-Restaurant Table Booking Platform (MERN). Original frontend code written
for this project — not copied from any paid source.

## Stack

- Vite + React 18 (JavaScript) + react-router-dom 6 + axios
- Warm cream / charcoal / amber theme, responsive, no template gradients

## Run

```bash
cd frontend
cp .env.example .env   # set VITE_API_URL to your backend, default http://localhost:5000/api
npm install
npm run dev            # http://localhost:5173
```

Other scripts: `npm run build`, `npm run preview`, `npm start` (same as dev).

## Backend

The backend is expected at `VITE_API_URL` with these endpoints:

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/restaurants`, `GET /api/restaurants/:id`, `POST /api/restaurants`,
  `PUT/DELETE /api/restaurants/:id`, `GET /api/restaurants/owner/mine`
- `GET /api/restaurants/:id/tables`, `POST /api/restaurants/:id/tables`
- `POST /api/bookings`, `GET /api/bookings/my`, `GET /api/bookings/owner`,
  `PUT /api/bookings/:id/cancel`, `PUT /api/bookings/:id/status`
- `GET /api/admin/restaurants/pending`, `PUT /api/admin/restaurants/:id/approve`,
  `PUT /api/admin/restaurants/:id/reject`, `GET /api/admin/users`,
  `GET /api/admin/bookings`, `GET /api/admin/stats`

## Routes

| Route | Who | Page |
| --- | --- | --- |
| `/` | Public | Home — hero, search, trending restaurants |
| `/restaurants` | Public | List with cuisine / search / price filters |
| `/restaurants/:id` | Public (booking needs login) | Detail, tables, book-a-table panel |
| `/login`, `/register` | Public | Auth (register offers customer / owner) |
| `/my-bookings` | Customer | Own bookings, cancel |
| `/owner` | Owner | My restaurants, add restaurant, tables manager, bookings |
| `/admin` | Admin | Pending approvals, stats, users, bookings |

Auth state lives in `src/context/AuthContext.jsx` (JWT + user in localStorage,
`/auth/me` on load). Every request carries the JWT via the axios interceptor in
`src/services/api.js`. Pages show loading, error, and empty states and use real
API data only — no fake listings.
