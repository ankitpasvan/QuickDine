// Payment routes — thin: URLs + middleware only,
// logic lives in controllers/paymentController.js.
const express = require('express');
const { auth } = require('../middleware/auth');
const {
  createPayment,
  getMyPayments,
  getPaymentsForBooking,
} = require('../controllers/paymentController');

const router = express.Router();

// POST /api/payments/create — the booking's customer (or admin). MOCK only.
router.post('/create', auth, createPayment);

// GET /api/payments/my — the signed-in user's payments.
router.get('/my', auth, getMyPayments);

// GET /api/payments/booking/:bookingId — booking owner, restaurant owner, or admin.
router.get('/booking/:bookingId', auth, getPaymentsForBooking);

module.exports = router;
