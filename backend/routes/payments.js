// Payment routes — thin: URLs + middleware only,
// logic lives in controllers/paymentController.js (Razorpay).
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

// POST /api/payments/:id/refund — admin only. Body: { amount? } (rupees, optional = full refund).
router.post('/:id/refund', auth, authorize('admin'), refundPayment);

// GET /api/payments/my — the signed-in user's payments.
router.get('/my', auth, getMyPayments);

// GET /api/payments/booking/:bookingId — booking owner, restaurant owner, or admin.
router.get('/booking/:bookingId', auth, getPaymentsForBooking);

module.exports = router;
