// Payment routes — thin: URLs + middleware only,
// logic lives in controllers/paymentController.js (Razorpay),
// controllers/phonepeController.js and controllers/paytmController.js.
const express = require('express');
const { auth, authorize } = require('../middleware/auth');
const {
  createOrder,
  verifyPayment,
  webhookHandler,
  refundPayment,
  getMyPayments,
  getPaymentsForBooking,
} = require('../controllers/paymentController');
const {
  createPhonePePayment,
  phonePeCallback,
  phonePeStatus,
} = require('../controllers/phonepeController');
const {
  createPaytmPayment,
  paytmCallback,
  paytmStatus,
} = require('../controllers/paytmController');

const router = express.Router();

// POST /api/payments/create-order — the booking's customer. Body: { bookingId } only.
router.post('/create-order', auth, createOrder);

// POST /api/payments/verify — the booking's customer. Body: Razorpay
// checkout response + bookingId.
router.post('/verify', auth, verifyPayment);

// POST /api/payments/webhook — PUBLIC, no auth. Authenticity comes from
// the X-Razorpay-Signature header (verified in the controller against
// the raw body — server.js mounts express.raw() for this path before
// express.json()). Do NOT add auth here: Razorpay has no JWT.
router.post('/webhook', webhookHandler);

// --- PhonePe (PG v2 Standard Checkout, redirect flow) --------------------
// POST /api/payments/phonepe/create — the booking's customer. Body:
// { bookingId } only. Returns { redirectUrl } to send the browser to
// PhonePe. 503 while PhonePe credentials are not configured.
router.post('/phonepe/create', auth, createPhonePePayment);

// GET+POST /api/payments/phonepe/callback — PUBLIC, no auth. POST is
// PhonePe's server-to-server webhook (SHA Authorization header verified
// in the controller); GET is the browser returning from PhonePe checkout
// (proves nothing by itself — controller status-checks, then redirects
// to the frontend). Do NOT add auth: PhonePe has no JWT.
router.get('/phonepe/callback', phonePeCallback);
router.post('/phonepe/callback', phonePeCallback);

// GET /api/payments/phonepe/status/:bookingId — booking owner. Server-to-
// server status check; confirms the booking if PhonePe reports paid.
router.get('/phonepe/status/:bookingId', auth, phonePeStatus);

// --- Paytm (redirect flow) ------------------------------------------------
// POST /api/payments/paytm/create — the booking's customer. Body:
// { bookingId } only. Returns { txnUrl, formParams } — the frontend
// auto-submits a form POST to txnUrl. 503 while Paytm credentials are
// not configured.
router.post('/paytm/create', auth, createPaytmPayment);

// POST /api/payments/paytm/callback — PUBLIC, no auth. Paytm posts the
// result back through the browser (form-encoded, CHECKSUMHASH verified
// in the controller), which then redirects to the frontend. Do NOT add
// auth: Paytm has no JWT.
router.post('/paytm/callback', paytmCallback);

// GET /api/payments/paytm/status/:bookingId — booking owner. Server-to-
// server status check; confirms the booking if Paytm reports paid.
router.get('/paytm/status/:bookingId', auth, paytmStatus);

// POST /api/payments/:id/refund — admin only. Body: { amount? } (rupees, optional = full refund).
// Dispatches to the gateway the payment was made through.
router.post('/:id/refund', auth, authorize('admin'), refundPayment);

// GET /api/payments/my — the signed-in user's payments.
router.get('/my', auth, getMyPayments);

// GET /api/payments/booking/:bookingId — booking owner, restaurant owner, or admin.
router.get('/booking/:bookingId', auth, getPaymentsForBooking);

module.exports = router;
