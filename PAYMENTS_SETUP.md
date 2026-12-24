# Payments + Confirmation Email Setup — QuickDine

QuickDine takes booking payments through **Razorpay** and emails the
customer an HTML booking confirmation (and a cancellation email, with
the refund status) once a booking is confirmed/cancelled. There is
**no mock payment path**: a booking becomes `confirmed` only after
Razorpay reports a captured payment and the backend has verified it
server-side.

The code is **test-ready and fail-safe**: until Razorpay credentials
are set in `backend/.env`, the payment endpoints answer **503
"not configured"** and create nothing. That is the intended state, not
a bug. The same applies to email: until SMTP is set, bookings still
confirm normally — only the email is skipped (and logged).

> **Live payments need a real merchant account.** Taking real money
> requires an **activated Razorpay merchant account with completed
> KYC** (PAN, bank account, business details). Test Mode needs no KYC
> and moves no real money — always finish the test checklist first.

> **No secret values in this file — or anywhere in the repo.** This
> guide names variables only. Keys and secrets live only in
> `backend/.env` **on the laptop / in the deployment's environment
> variables** — never in chat, never in Git, never in the frontend.
> Restart the backend after changing `.env`.

## 1. How the flow works

```
Customer books a table
  → booking created: status 'pending_payment', paymentStatus 'unpaid',
    totalAmount = guests x BOOKING_FEE_PER_GUEST (default Rs 199/guest,
    INR, computed server-side and stored on the booking)
  → backend creates a Razorpay order from the STORED booking amount
    (the frontend never sends an amount); Checkout opens in the browser
  → Razorpay reports the result; the backend verifies the checkout
    signature and fetches the payment from Razorpay, requiring status
    'captured', before trusting it (the payment.captured webhook is
    the second, signature-verified path to the same transition)
  → payment captured → booking 'confirmed', paymentStatus 'paid',
    in-app notification + HTML confirmation email sent exactly once
    (atomic claim — duplicate verify/webhook deliveries cannot email
    twice)
  → cancelling a confirmed booking initiates a Razorpay refund and
    sends the cancellation email with the refund status; if the refund
    cannot be initiated, the payment stays 'captured' with
    refundStatus 'failed' so an admin can retry it
  → unpaid bookings expire after BOOKING_PAYMENT_TIMEOUT_MINUTES
    (default 15) and are cancelled by the sweeper
```

## 2. Shared environment variables

| Variable | Purpose |
| --- | --- |
| `BOOKING_FEE_PER_GUEST` | Booking fee in rupees per guest (default `199`) — the one pricing knob |
| `BOOKING_PAYMENT_TIMEOUT_MINUTES` | Minutes a `pending_payment` booking stays payable (default `15`) |
| `BACKEND_PUBLIC_URL` | Public base URL of the deployed backend. The code does not read it; it records the origin used to build the Razorpay webhook URL in the Dashboard (see §3) |

## 3. Webhook URL needs a public backend

Razorpay calls the backend directly (server-to-server) to report
payment results. That call cannot reach `localhost`:

| Caller | URL called |
| --- | --- |
| Razorpay | `BACKEND_PUBLIC_URL` + `/api/payments/webhook` |

- On **localhost**, Razorpay Checkout + verify can be tested end to
  end (the customer's browser talks to your machine), but **webhooks
  will not arrive**.
- For webhook testing, deploy the backend (set `BACKEND_PUBLIC_URL`
  to the deployed URL and create the Dashboard webhook against it) or
  expose the local backend with a tunnel and use the tunnel URL.
- The webhook handler verifies the `X-Razorpay-Signature` HMAC over
  the raw body before trusting anything, validates amounts against
  the stored booking total, and is idempotent — a repeated delivery
  changes nothing.

## 4. Razorpay

**Account:** sign up as a merchant at
[razorpay.com](https://razorpay.com/) and sign in to the
[Razorpay Dashboard](https://dashboard.razorpay.com/).

**Test credentials:** in the Dashboard, stay in **Test Mode** (toggle
at the top; test keys start with `rzp_test_` and move no real money),
then **Settings → API Keys → Generate Test Key**. The Key Secret is
shown once — copy it immediately. For the webhook, **Settings →
Webhooks → Add New Webhook**, URL as in §3, events
`payment.captured`, `payment.failed`, `refund.processed`,
`refund.failed`, then copy the Webhook Secret. (Full detail:
`RAZORPAY_SETUP.md`.)

| Variable | What it holds |
| --- | --- |
| `RAZORPAY_KEY_ID` | Test Mode Key ID |
| `RAZORPAY_KEY_SECRET` | Test Mode Key Secret (backend only — never the frontend) |
| `RAZORPAY_WEBHOOK_SECRET` | Webhook Secret from the webhook you created |

Until the key id/secret are set, `POST /api/payments/create-order`
answers **503** and creates no Payment.

**Test checklist (Test Mode, no real money):**

- [ ] Book a table → pay in Razorpay Checkout with a test UPI/card →
      booking `confirmed`, payment `captured`.
- [ ] Confirmation email arrives (needs SMTP, §5) with the right
      restaurant, date, time, guests and amount; paying/verifying
      twice does not send it twice.
- [ ] Failed test payment → booking stays `pending_payment` and can
      be retried until expiry.
- [ ] Cancel the confirmed booking → refund initiated on Razorpay,
      cancellation email states the refund.
- [ ] Dashboard webhook log shows the four events delivered (2xx).

## 5. Confirmation email (SMTP via Gmail)

Booking confirmation/cancellation emails are sent with Nodemailer
over SMTP. The simplest route is a Gmail account with an **App
Password** (your normal Gmail password will not work):

1. On the Google account, enable **2-Step Verification**
   (Google Account → Security → 2-Step Verification).
2. Create an **App Password** (Google Account → Security → App
   passwords), e.g. named "QuickDine".
3. Put these in `backend/.env` and restart the backend:

```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=<your Gmail address>
SMTP_PASS=<the 16-character App Password>
# SMTP_FROM=<optional From address; defaults to SMTP_USER>
```

4. **Verify:** sign in as admin and call
   `POST /api/admin/test-email` (optionally with `{ "to": "..." }`;
   defaults to the admin's email). Success replies
   `Test email sent to ...`; **503** means SMTP is still not
   configured; **502** means the send failed (check the App Password).

Without SMTP, bookings still confirm and in-app notifications still
land — only the email is skipped (logged as
`Email skipped (SMTP not configured)`). Because the email claim is
released when a send does not happen, configuring SMTP later lets
pending confirmations go out instead of being swallowed forever.

## 6. Switching to live (real money)

Only after the test checklist passes **and** the merchant account is
activated:

1. **Complete KYC / activation** on Razorpay (PAN, bank account,
   business details). Live credentials are issued only after
   activation — there is no shortcut around this.
2. **Rotate demo accounts first**: change/remove the seeded demo
   owner/customer passwords and make sure the admin account uses a
   strong, unique password before the site takes real payments.
3. Put the **live** credentials in the deployment's environment
   (not the laptop `.env` you test with): live Key ID/Secret, and
   **regenerate the webhook** for the live backend URL, updating
   `RAZORPAY_WEBHOOK_SECRET`.
4. Set `BACKEND_PUBLIC_URL` to the real deployed backend URL and
   confirm the Dashboard webhook URL matches §3.
5. Restart/redeploy, then run one real, small payment you control
   end-to-end: book → pay → confirmed → email arrives → cancel →
   refund initiated.

## 7. Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Create-order returns **503 "not configured"** | Razorpay env vars are missing/empty in `backend/.env`, or the backend was not restarted after adding them |
| Customer paid but booking stays `pending_payment` | The webhook could not reach the backend (localhost, wrong `BACKEND_PUBLIC_URL`) and the browser verify did not complete — deploy or tunnel the backend (§3) |
| Webhook rejected / nothing confirmed | Webhook secret mismatch — re-copy the issued secret into `.env` exactly, restart, retry. A rejected webhook confirming nothing is the system working as designed |
| No confirmation email | SMTP not configured (check the backend log for `Email skipped`) or wrong App Password — verify with `POST /api/admin/test-email` (§5) |
| Amount differs from what the customer expected | Amount is always `guests x BOOKING_FEE_PER_GUEST` from the stored booking; check that env var |
