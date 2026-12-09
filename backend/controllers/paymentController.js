// Payment controller — MOCK payments only.
// Business logic lives here; routes/payments.js only maps URLs to these functions.
//
// MOCK MODE: no real money moves and no real payment gateway is called.
// createPayment generates a fake transaction id (MOCK_...) and marks the
// payment paid immediately, simulating a successful gateway response.
// Real Razorpay keys have NOT been provided: RAZORPAY_KEY_ID /
// RAZORPAY_KEY_SECRET are empty placeholders in .env.example. Until real
// keys are provided and this controller is rewired to the Razorpay SDK,
// every payment stays a mock.
const crypto = require('crypto');
const Payment = require('../models/Payment');
const Booking = require('../models/Booking');
const { createNotification } = require('../utils/notify');

// POST /api/payments/create — the booking's customer (or admin).
// Body: { bookingId, amount, method: UPI | Card | Cash }.
const createPayment = async (req, res) => {
  try {
    const { bookingId, amount, method } = req.body;
    if (!bookingId || amount === undefined || amount === null || !method) {
      return res.status(400).json({ success: false, message: 'bookingId, amount and method are required' });
    }
    if (!['UPI', 'Card', 'Cash'].includes(method)) {
      return res.status(400).json({ success: false, message: 'Method must be UPI, Card or Cash' });
    }
    if (Number(amount) <= 0 || Number.isNaN(Number(amount))) {
      return res.status(400).json({ success: false, message: 'Amount must be greater than 0' });
    }

    const booking = await Booking.findById(bookingId).populate('restaurant', 'name');
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    const isOwner = booking.user.toString() === req.user._id.toString();
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'You can only pay for your own booking' });
    }
    if (booking.status === 'cancelled') {
      return res.status(400).json({ success: false, message: 'Cannot pay for a cancelled booking' });
    }

    // Duplicate-payment guard: a booking can only be paid once while a
    // paid payment stands. (A payment refunded by a cancellation no longer
    // blocks a fresh payment — see bookingController handleCancellation.)
    const alreadyPaid = await Payment.findOne({ booking: booking._id, status: 'paid' });
    if (alreadyPaid) {
      return res.status(400).json({ success: false, message: 'This booking has already been paid' });
    }

    // NOTE — no server-side amount-vs-total check here, deliberately:
    // Booking has NO total/price field anywhere (no menu items are
    // attached to a booking and no pricing rule exists in the codebase —
    // a booking is a table reservation, not an order), so there is no
    // server-side total to compare `amount` against. Inventing a price
    // would be a made-up charge. The amount is validated > 0 only, and
    // the payment stays a mock until a real priced order/pricing rule is
    // defined. If a booking total is added later, compare here and
    // return 400 on mismatch before creating the payment.

    // MOCK gateway: pretend the gateway succeeded instantly.
    const transactionId = `MOCK_${Date.now()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const payment = await Payment.create({
      booking: booking._id,
      user: req.user._id,
      amount: Number(amount),
      method,
      status: 'paid', // mock gateway success — no real money moved
      transactionId,
    });

    await createNotification(
      req.user._id,
      'payment',
      `Payment of ₹${Number(amount)} (${method}) received for your booking at ${
        booking.restaurant ? booking.restaurant.name : 'the restaurant'
      }. Transaction: ${transactionId}.`,
      booking._id
    );

    res.status(201).json({ success: true, payment });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/payments/my — the signed-in user's payments, newest first.
const getMyPayments = async (req, res) => {
  try {
    const payments = await Payment.find({ user: req.user._id })
      .populate('booking', 'date timeSlot status')
      .populate({ path: 'booking', populate: { path: 'restaurant', select: 'name' } })
      .sort({ createdAt: -1 });
    res.json({ success: true, count: payments.length, payments });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/payments/booking/:bookingId — booking owner, restaurant owner, or admin.
const getPaymentsForBooking = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.bookingId).populate('restaurant', 'owner');
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    const isBookingOwner = booking.user.toString() === req.user._id.toString();
    const isRestaurantOwner =
      booking.restaurant && booking.restaurant.owner.toString() === req.user._id.toString();
    if (!isBookingOwner && !isRestaurantOwner && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'You cannot view payments for this booking' });
    }
    const payments = await Payment.find({ booking: booking._id }).sort({ createdAt: -1 });
    res.json({ success: true, count: payments.length, payments });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = { createPayment, getMyPayments, getPaymentsForBooking };
