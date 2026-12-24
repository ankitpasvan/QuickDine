> **Start with `PAYMENTS_SETUP.md`** — it is the current guide for
> Razorpay payments and the booking confirmation email (SMTP). This
> file remains as the Razorpay deep dive.

# Razorpay Setup — QuickDine Payments

Payments in QuickDine run on **Razorpay (real gateway)**. There is **no mock
payment path**: no fake transaction id, and no booking is ever confirmed
without Razorpay reporting a captured payment. Until real keys are added,
every payment endpoint answers **503** — that is the intended state, not a
bug.

> **No secret values in this file — or anywhere in the repo.** Keys and
> secrets live only in `backend/.env` (never committed) and in the
> deployment's environment variables. This guide names the variables only.

## 1. Environment variables

Add these to `backend/.env` (see `backend/.env.example` for placeholders):

| Variable | Required | Value |
| --- | --- | --- |
| `RAZORPAY_KEY_ID` | Yes, before any payment works | Razorpay **Test Mode** Key ID (starts with `rzp_test_`) |
| `RAZORPAY_KEY_SECRET` | Yes, before any payment works | Razorpay **Test Mode** Key Secret |
| `RAZORPAY_WEBHOOK_SECRET` | Yes, for webhooks | Webhook Secret from the webhook you create in §3 |
| `BOOKING_FEE_PER_GUEST` | No (default `199`) | Booking fee in rupees per guest — the **one** pricing knob |
| `BOOKING_PAYMENT_TIMEOUT_MINUTES` | No (default `15`) | Minutes a `pending_payment` booking stays payable before it expires and is cancelled by the sweeper |

Pricing decision: **₹199 per guest**, charged as
`totalAmount = guests × BOOKING_FEE_PER_GUEST` (rupees, INR), computed
server-side at booking creation and stored on the booking. The frontend
never sends an amount — `POST /api/payments/create-order` takes only
`{ bookingId }` and the Razorpay order amount is `totalAmount × 100`
(paise). To change the price, change the one env var; nothing else needs
editing.

## 2. Get Test Mode keys

1. Sign in to the [Razorpay Dashboard](https://dashboard.razorpay.com/).
2. Make sure you are in **Test Mode** (toggle at the top — Test Mode keys
   start with `rzp_test_` and move no real money).
3. Go to **Settings → API Keys → Generate Test Key** (or **Generate Key**
   while in Test Mode).
4. Copy the **Key ID** into `RAZORPAY_KEY_ID` and the **Key Secret** into
   `RAZORPAY_KEY_SECRET` in `backend/.env`. The secret is shown once —
   copy it immediately.
5. Restart the backend (`npm run dev` / `npm start`) so the new env vars
   load.

## 3. Create the webhook

Razorpay calls this endpoint when a payment is captured/failed or a
refund settles. It is the backup that confirms bookings even if the
customer closes the browser before verification completes.

1. In the Razorpay Dashboard, go to **Settings → Webhooks → Add New
   Webhook**.
2. **Webhook URL:** `https://<your-backend>/api/payments/webhook`
   (use your deployed backend URL, e.g. the Render URL; for local testing
   use a tunnel such as ngrok pointing at `http://localhost:5000`).
3. **Active Events** — select exactly these four:
   - `payment.captured`
   - `payment.failed`
   - `refund.processed`
   - `refund.failed`
4. Save, open the webhook, and copy the **Webhook Secret** into
   `RAZORPAY_WEBHOOK_SECRET` in `backend/.env`.
5. Restart the backend.

The handler verifies the `X-Razorpay-Signature` header (HMAC-SHA256 over
the raw request body with the webhook secret) before parsing anything,
and every handler is idempotent — a repeated event changes nothing and
notifies nobody twice.

## 4. The full flow

```
Customer books a table
  → booking created: status 'pending_payment', paymentStatus 'unpaid',
    totalAmount = guests × ₹199, paymentExpiresAt = now + 15 min
  → POST /api/payments/create-order { bookingId }
    → Razorpay order created (amount = totalAmount × 100 paise),
      Payment saved with status 'created' (no method yet — Razorpay
      reports the method only after checkout)
  → Razorpay Checkout opens (frontend, key = public Key ID only)
  → customer pays (UPI / card / netbanking / wallet / EMI)
  → POST /api/payments/verify { razorpay_order_id, razorpay_payment_id,
      razorpay_signature, bookingId }
    → server verifies the signature (HMAC-SHA256), fetches the payment
      from Razorpay and requires status 'captured'
    → Payment 'captured', booking 'confirmed' + paymentStatus 'paid',
      customer notified once
  → (backup) payment.captured webhook does the same confirmation if
    the browser flow never completes
  → (expiry) if paymentExpiresAt passes unpaid, the sweeper cancels
    the booking (every 5 minutes) and promotes the earliest waitlisted user
  → (refund) admin: POST /api/payments/:id/refund { amount? }
    → Razorpay refund initiated; refund.processed / refund.failed
      webhooks settle the refund status. Cancelling a confirmed booking
      also initiates a full refund automatically.
```

Rules that never bend:

- A booking becomes `confirmed` **only** after a captured payment —
  never on the frontend's word, and never by an owner/admin setting the
  status manually (`PUT /api/bookings/:id/status` to `confirmed` without
  a captured payment returns 400).
- Amounts always come from the stored booking, never from a request body.
- Only one live Razorpay order exists per booking — creating a new order
  cancels older non-captured attempts.

## 5. Test Mode manual checklist

Run these against Test Mode keys before going live (all in Test Mode, no
real money). Use Razorpay's [test cards / UPI](https://razorpay.com/docs/payments/payments/test-card-details/)
from the Dashboard docs.

- [ ] **Successful UPI test payment** — book a table, pay via Checkout
      with a test UPI/card, booking becomes `confirmed`, payment shows
      `captured` with the method Razorpay reported.
- [ ] **Failed payment** — pay with a failing test card; booking stays
      `pending_payment` so the customer can retry until expiry.
- [ ] **Cancelled checkout** — close Checkout without paying; booking
      stays `pending_payment`; a new order can be created for it.
- [ ] **Duplicate verify** — call `POST /api/payments/verify` twice with
      the same successful payment; the second call returns success with
      "already verified", the booking stays confirmed, and the customer is
      notified only once. (Covered by the skipped test in
      `backend/tests/api.test.js` once a captured Test Mode payment exists.)
- [ ] **Admin refund** — refund a captured payment from the Admin
      dashboard (or `POST /api/payments/:id/refund`); payment becomes
      `refund_initiated`, then `refund.processed` via webhook.
- [ ] **Webhook delivery check** — in the Dashboard, open the webhook and
      confirm the events above show as delivered (2xx). If they do not,
      check the backend URL is public and `RAZORPAY_WEBHOOK_SECRET`
      matches.
- [ ] **Expiry** — leave a booking unpaid past its 15-minute window;
      confirm the sweeper cancels it and the table can be booked again.
- [ ] **Automated suite** — `cd backend && npm test` (needs local MongoDB;
      tests use the `quickdine_test` database). With Test Mode keys set,
      the real order-creation test runs; the two `test.skip` tests
      (duplicate verify, admin refund) become runnable after a manual
      Checkout has left a captured payment in the test database.

## 6. Switching to Live

Only after the checklist above passes **and** the user approves:

1. In the Razorpay Dashboard, switch to **Live Mode** and generate Live
   Mode keys (**Settings → API Keys**). Live keys start with `rzp_live_`.
2. Replace `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` in the deployment
   environment with the Live values. (Test Mode keys must not remain
   anywhere in the live environment.)
3. **Regenerate the webhook secret**: create a new webhook (or rotate the
   secret) for the live backend URL with the same four events, and update
   `RAZORPAY_WEBHOOK_SECRET` to the new value.
4. Restart the backend and re-run the checklist's successful-payment and
   webhook-delivery steps once against Live (with a real, small payment
   you control).
5. Keep Test Mode keys only in local `backend/.env` for development.

## 7. Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `create-order` / `verify` / `refund` return **503 "not configured"** | `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` missing or empty in `backend/.env`, or the backend was not restarted after adding them |
| `verify` returns **400 "Invalid payment signature"** | Wrong `RAZORPAY_KEY_SECRET`, or the signature was computed over different order/payment ids |
| Webhook returns **503** | `RAZORPAY_WEBHOOK_SECRET` missing |
| Webhook returns **400 "Invalid webhook signature"** | Webhook secret mismatch, or the raw body was altered before verification (never put a JSON parser in front of `/api/payments/webhook`) |
| Booking stays `pending_payment` after a paid Checkout | Verify call failed or never ran — check the webhook delivery log in the Dashboard; `payment.captured` confirms it as a backup |
| `POST /api/payments/create-order` returns **502** | Razorpay rejected the order creation (check the message; usually an amount/currency problem — the amount comes from the stored booking total) |
