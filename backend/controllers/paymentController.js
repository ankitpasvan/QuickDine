// Payment controller — Razorpay (real gateway, no mocks).
// Business logic lives here; routes/payments.js only maps URLs to these functions.
//
// PRICING (shared contract, never trust the frontend):
//   payable amount = guests x BOOKING_FEE_PER_GUEST (default Rs 199/guest),
//   currency INR, stored on the booking as totalAmount (rupees).
//   Razorpay order amount = totalAmount x 100 (paise).
//   Every amount in this file is taken from the stored booking / stored
//   payment, never from a request body.
//
// A booking starts in status 'pending_payment' (created by bookingController)
// and becomes 'confirmed' only after Razorpay reports a captured payment
// (checkout verify, or the payment.captured webhook). Expired pending
// bookings are cancelled by the sweeper (bookingController
// sweepExpiredPendingBookings, run from server.js every 5 minutes).
//
// Razorpay access goes through backend/config/razorpay.js only:
//   isRazorpayConfigured(), getRazorpayClient() (lazy, null when
//   unconfigured), getKeyId(), verifyPaymentSignature(orderId, paymentId,
//   signature, secret) (pure HMAC-SHA256 + timingSafeEqual, boolean).
// Keys/secrets live in env vars only (RAZORPAY_KEY_ID,
// RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET). No key or secret is ever
// invented, hardcoded, logged, or sent to the frontend — the frontend
// only ever receives the public key id (keyId) from createOrder.
//
// Mock payments are removed. There is no mock path, no fake
// transaction id, and no payment is ever marked paid without Razorpay
// confirmation.
const crypto = require('crypto');
const Payment = require('../models/Payment');
const Booking = require('../models/Booking');
const { createNotification } = require('../utils/notify');
const {
  isRazorpayConfigured,
  getRazorpayClient,
  getKeyId,
  verifyPaymentSignature,
} = require('../config/razorpay');
// Refund dispatch: the admin refund endpoint below routes to whichever
// gateway the payment was made through. PhonePe/Paytm refund helpers
// throw Errors with .status set (503 unconfigured / 502 gateway failure).
const { refundPhonePePayment } = require('./phonepeController');
const { refundPaytmPayment } = require('./paytmController');

// Razorpay reports methods in lowercase ('upi', 'card', 'netbanking',
// 'wallet', 'emi', 'paylater', ...). The Payment model accepts those
// plus the legacy values ('UPI', 'Card', 'Cash'), and `method` is
// optional — it is unknown at order-creation time and is only set once
// Razorpay reports it (verify / webhook). Unknown methods return null
// and the caller leaves `method` unset rather than failing validation.
const RAZORPAY_METHODS = new Set(['upi', 'card', 'netbanking', 'wallet', 'emi', 'paylater']);
const normaliseMethod = (method) => {
  if (typeof method !== 'string') return null;
  const lower = method.toLowerCase();
  if (lower === 'cash') return 'Cash';
  if (RAZORPAY_METHODS.has(lower)) return lower;
  return null;
};

// Shared transition used by verifyPayment and the payment.captured
// webhook: mark the payment captured and confirm the booking.
// Idempotent and safe to repeat: re-running it after the booking is
// already confirmed does not re-notify the user and does not change
// anything. The user is notified exactly once — on the call that moves
// the booking out of 'pending_payment'.
// Returns { alreadyCaptured, bookingWasPending }.
const confirmCapturedPayment = async (payment, booking, { paymentId, method, signature }) => {
  const alreadyCaptured = payment.status === 'captured';
  const bookingWasPending = booking.status === 'pending_payment';

  if (paymentId) payment.razorpayPaymentId = paymentId;
  const normalisedMethod = normaliseMethod(method);
  if (normalisedMethod) payment.method = normalisedMethod;
  if (signature) payment.razorpaySignature = signature;
  payment.status = 'captured';
  await payment.save();

  if (booking.status !== 'confirmed' || booking.paymentStatus !== 'paid') {
    booking.status = 'confirmed';
    booking.paymentStatus = 'paid';
    await booking.save();
  }

  if (bookingWasPending) {
    const restaurant = booking.restaurant && booking.restaurant.name;
    // skipEmail: the HTML confirmation email below covers this event —
    // no duplicate plain-text copy.
    await createNotification(
      booking.user,
      'payment',
      `Payment of \u20B9${booking.totalAmount} received for your booking at ${
        restaurant || 'the restaurant'
      }. Your table is confirmed.`,
      booking._id,
      { skipEmail: true }
    );
    // HTML booking-confirmation email — best-effort, exactly once
    // (atomic claim in utils/bookingEmail.js); a mail failure or
    // unconfigured SMTP must never break payment confirmation.
    try {
      const { sendBookingConfirmationEmail } = require('../utils/bookingEmail');
      await sendBookingConfirmationEmail(booking._id);
    } catch (err) {
      console.warn('Booking confirmation email failed (payment still confirmed):', err.message);
    }
  }

  return { alreadyCaptured, bookingWasPending };
};

// POST /api/payments/create-order — the booking's customer. Auth.
// Body: { bookingId } ONLY — any amount sent by the frontend is ignored.
// The booking must belong to the caller, be status 'pending_payment',
// and not be expired. Creates a Razorpay order for the booking's stored
// totalAmount and a new Payment (status 'created', one per attempt).
// Older live (non-captured) payments for the booking are cancelled so
// only one live order exists. 503 when Razorpay is not configured.
const createOrder = async (req, res) => {
  try {
    const { bookingId } = req.body;
    if (!bookingId) {
      return res.status(400).json({ success: false, message: 'bookingId is required' });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    if (booking.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'You can only pay for your own booking' });
    }
    if (booking.status === 'cancelled') {
      return res.status(400).json({ success: false, message: 'Cannot pay for a cancelled booking' });
    }
    if (booking.status === 'confirmed') {
      return res.status(400).json({ success: false, message: 'This booking is already confirmed and paid' });
    }
    if (booking.status !== 'pending_payment') {
      return res
        .status(400)
        .json({ success: false, message: `Booking is not awaiting payment (status: ${booking.status})` });
    }
    if (booking.paymentExpiresAt && Date.now() > new Date(booking.paymentExpiresAt).getTime()) {
      return res
        .status(400)
        .json({ success: false, message: 'Payment window has expired for this booking' });
    }
    // Amount comes from the stored booking only — never the request.
    if (
      booking.totalAmount === undefined ||
      booking.totalAmount === null ||
      Number.isNaN(Number(booking.totalAmount)) ||
      Number(booking.totalAmount) <= 0
    ) {
      return res
        .status(500)
        .json({ success: false, message: 'Booking has no payable amount set' });
    }
    // A captured payment for this booking means it was already paid
    // (defensive — a paid booking should already be 'confirmed').
    const alreadyCaptured = await Payment.findOne({ booking: booking._id, status: 'captured' });
    if (alreadyCaptured) {
      return res.status(400).json({ success: false, message: 'This booking has already been paid' });
    }

    if (!isRazorpayConfigured()) {
      return res
        .status(503)
        .json({ success: false, message: 'Payments are not configured — Razorpay keys are missing' });
    }
    const client = getRazorpayClient();
    if (!client) {
      return res
        .status(503)
        .json({ success: false, message: 'Payments are not configured — Razorpay keys are missing' });
    }

    const amountPaise = Math.round(Number(booking.totalAmount) * 100);
    let order;
    try {
      order = await client.orders.create({
        amount: amountPaise,
        currency: 'INR',
        receipt: `qd_${booking._id}`,
      });
    } catch (err) {
      return res
        .status(502)
        .json({ success: false, message: `Failed to create Razorpay order: ${err.message}` });
    }

    // Supersede older live attempts: only one live order per booking.
    // Captured / refunded payments are history and are never cancelled.
    await Payment.updateMany(
      { booking: booking._id, status: { $in: ['created', 'pending', 'failed'] } },
      { $set: { status: 'cancelled' } }
    );

    const payment = await Payment.create({
      booking: booking._id,
      user: req.user._id,
      gateway: 'razorpay',
      amount: Number(booking.totalAmount), // rupees in the document
      status: 'created',
      razorpayOrderId: order.id,
      refundStatus: 'none',
    });

    // `amount` here is paise (order.amount) — exactly what Razorpay
    // Checkout expects in its options.
    res.status(201).json({
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: getKeyId(),
      bookingId: booking._id,
      paymentId: payment._id,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/payments/verify — the booking's customer. Auth.
// Body: { razorpay_order_id, razorpay_payment_id, razorpay_signature, bookingId }.
// 1. Verifies the checkout signature server-side (wrong/missing -> 400,
//    booking is NOT confirmed). 2. Fetches the payment from Razorpay and
//    requires status 'captured' — captured ONLY (a payment in any other
//    state, e.g. 'authorized', is not treated as paid: an authorized
//    payment can still fail capture, so confirming on it would confirm
//    a booking no money was taken for). On success the payment is marked
//    captured and the booking confirmed + paymentStatus 'paid', and the
//    user is notified once. On a Razorpay fetch failure -> 502 and the
//    booking stays pending_payment. Idempotent: a payment already
//    'captured' for this order returns success without re-confirming
//    the booking or notifying again.
const verifyPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, bookingId } = req.body;
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !bookingId) {
      return res.status(400).json({
        success: false,
        message: 'razorpay_order_id, razorpay_payment_id, razorpay_signature and bookingId are required',
      });
    }

    const booking = await Booking.findById(bookingId).populate('restaurant', 'name');
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    if (booking.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'You can only verify payment for your own booking' });
    }
    if (booking.status === 'cancelled') {
      return res.status(400).json({ success: false, message: 'Booking is cancelled' });
    }

    if (!isRazorpayConfigured()) {
      return res
        .status(503)
        .json({ success: false, message: 'Payments are not configured — Razorpay keys are missing' });
    }
    const client = getRazorpayClient();
    if (!client) {
      return res
        .status(503)
        .json({ success: false, message: 'Payments are not configured — Razorpay keys are missing' });
    }

    // Signature first: a bad signature never reaches Razorpay and never
    // confirms anything.
    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      return res
        .status(503)
        .json({ success: false, message: 'Payments are not configured — Razorpay secret is missing' });
    }
    const signatureValid = verifyPaymentSignature(
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      secret
    );
    if (!signatureValid) {
      return res.status(400).json({ success: false, message: 'Invalid payment signature' });
    }

    const payment = await Payment.findOne({ razorpayOrderId: razorpay_order_id });
    if (!payment) {
      return res.status(404).json({ success: false, message: 'No payment order found for this order id' });
    }
    if (payment.booking.toString() !== booking._id.toString()) {
      return res.status(400).json({ success: false, message: 'Payment order does not belong to this booking' });
    }
    if (payment.status === 'cancelled') {
      return res
        .status(400)
        .json({ success: false, message: 'This payment order was superseded — please create a new order' });
    }

    // Idempotent: already captured + booking already confirmed/paid.
    if (
      payment.status === 'captured' &&
      booking.status === 'confirmed' &&
      booking.paymentStatus === 'paid'
    ) {
      return res.json({ success: true, message: 'Payment already verified', payment, booking });
    }

    // Confirm against Razorpay's own record, not the client's claim.
    let fetched;
    try {
      fetched = await client.payments.fetch(razorpay_payment_id);
    } catch (err) {
      return res
        .status(502)
        .json({ success: false, message: `Could not fetch payment from Razorpay: ${err.message}` });
    }
    if (!fetched || fetched.id !== razorpay_payment_id || fetched.order_id !== razorpay_order_id) {
      return res.status(400).json({ success: false, message: 'Payment does not match this order' });
    }
    if (fetched.currency && fetched.currency !== 'INR') {
      return res.status(400).json({ success: false, message: 'Payment currency does not match the booking' });
    }
    // Never trust the amount the client reports — it must equal the
    // stored booking total (paise).
    if (fetched.amount !== Math.round(Number(booking.totalAmount) * 100)) {
      return res
        .status(400)
        .json({ success: false, message: 'Payment amount does not match the booking total' });
    }
    if (fetched.status !== 'captured') {
      if (fetched.status === 'failed') {
        payment.status = 'failed';
        await payment.save();
      }
      return res
        .status(400)
        .json({ success: false, message: `Payment is not captured (status: ${fetched.status})` });
    }

    await confirmCapturedPayment(payment, booking, {
      paymentId: fetched.id,
      method: fetched.method,
      signature: razorpay_signature,
    });
    res.json({ success: true, payment, booking });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/payments/webhook — PUBLIC (no auth middleware). Razorpay
// calls this; authenticity comes from the X-Razorpay-Signature header,
// not from a JWT. server.js mounts express.raw() for this path BEFORE
// the global express.json(), so req.body is the raw Buffer — the
// signature is an HMAC-SHA256 over those exact bytes with
// RAZORPAY_WEBHOOK_SECRET, compared with timingSafeEqual. The JSON is
// parsed only AFTER the signature verifies. Handlers are idempotent:
// repeating an event changes nothing and notifies nobody twice.
// Amounts from the webhook are never trusted — they are validated
// against the stored booking total where applicable.
const webhookHandler = async (req, res) => {
  try {
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : typeof req.body === 'string'
        ? Buffer.from(req.body, 'utf8')
        : null;
    if (!rawBody) {
      return res.status(400).json({ success: false, message: 'Webhook requires a raw JSON body' });
    }

    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) {
      return res
        .status(503)
        .json({ success: false, message: 'Webhook secret is not configured' });
    }
    const signature = req.headers['x-razorpay-signature'];
    if (!signature) {
      return res.status(400).json({ success: false, message: 'Missing X-Razorpay-Signature header' });
    }
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const signatureBuffer = Buffer.from(signature, 'utf8');
    const expectedBuffer = Buffer.from(expected, 'utf8');
    if (
      signatureBuffer.length !== expectedBuffer.length ||
      !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
    ) {
      return res.status(400).json({ success: false, message: 'Invalid webhook signature' });
    }

    let event;
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch (err) {
      return res.status(400).json({ success: false, message: 'Invalid webhook JSON' });
    }

    const payload = event.payload || {};
    const paymentEntity = payload.payment && payload.payment.entity;
    const refundEntity = payload.refund && payload.refund.entity;

    if (event.event === 'payment.captured') {
      if (!paymentEntity || !paymentEntity.order_id) {
        return res.json({ success: true, message: 'payment.captured ignored — no payment entity' });
      }
      const payment = await Payment.findOne({ razorpayOrderId: paymentEntity.order_id });
      if (!payment) {
        return res.json({ success: true, message: 'payment.captured ignored — unknown order' });
      }
      // A superseded (cancelled) order must never confirm a booking,
      // even if Razorpay later reports it captured.
      if (payment.status === 'cancelled') {
        return res.json({ success: true, message: 'payment.captured ignored — order was superseded' });
      }
      if (payment.status === 'captured') {
        return res.json({ success: true, message: 'payment.captured already processed' });
      }
      const booking = await Booking.findById(payment.booking).populate('restaurant', 'name');
      if (!booking) {
        return res.json({ success: true, message: 'payment.captured ignored — booking not found' });
      }
      // Validate the webhook amount against the stored booking total
      // (paise). A mismatch is not confirmed — it is ignored and logged.
      if (
        paymentEntity.amount !== undefined &&
        paymentEntity.amount !== Math.round(Number(booking.totalAmount) * 100)
      ) {
        console.warn(
          `Webhook payment.captured amount mismatch for booking ${booking._id}: ` +
            `webhook ${paymentEntity.amount} paise vs stored ${Math.round(Number(booking.totalAmount) * 100)} paise — ignored`
        );
        return res.json({ success: true, message: 'payment.captured ignored — amount mismatch' });
      }
      await confirmCapturedPayment(payment, booking, {
        paymentId: paymentEntity.id,
        method: paymentEntity.method,
      });
      return res.json({ success: true, message: 'payment.captured processed' });
    }

    if (event.event === 'payment.failed') {
      if (!paymentEntity || !paymentEntity.order_id) {
        return res.json({ success: true, message: 'payment.failed ignored — no payment entity' });
      }
      const payment = await Payment.findOne({ razorpayOrderId: paymentEntity.order_id });
      if (!payment) {
        return res.json({ success: true, message: 'payment.failed ignored — unknown order' });
      }
      // Never downgrade a captured payment. The booking stays
      // pending_payment so the customer can retry until expiry.
      if (payment.status !== 'captured') {
        payment.status = 'failed';
        if (paymentEntity.id) payment.razorpayPaymentId = paymentEntity.id;
        await payment.save();
      }
      return res.json({ success: true, message: 'payment.failed processed' });
    }

    if (event.event === 'refund.processed') {
      if (!refundEntity || !refundEntity.payment_id) {
        return res.json({ success: true, message: 'refund.processed ignored — no refund entity' });
      }
      const payment = await Payment.findOne({ razorpayPaymentId: refundEntity.payment_id });
      if (!payment) {
        return res.json({ success: true, message: 'refund.processed ignored — unknown payment' });
      }
      if (payment.refundStatus !== 'processed') {
        payment.refundId = refundEntity.id;
        payment.refundStatus = 'processed';
        payment.refundAmount =
          refundEntity.amount !== undefined ? refundEntity.amount / 100 : payment.refundAmount;
        payment.status = 'refunded';
        await payment.save();
        const booking = await Booking.findById(payment.booking);
        if (booking && booking.paymentStatus !== 'refunded') {
          booking.paymentStatus = 'refunded';
          await booking.save();
        }
      }
      return res.json({ success: true, message: 'refund.processed processed' });
    }

    if (event.event === 'refund.failed') {
      if (!refundEntity || !refundEntity.payment_id) {
        return res.json({ success: true, message: 'refund.failed ignored — no refund entity' });
      }
      const payment = await Payment.findOne({ razorpayPaymentId: refundEntity.payment_id });
      if (!payment) {
        return res.json({ success: true, message: 'refund.failed ignored — unknown payment' });
      }
      payment.refundId = refundEntity.id;
      payment.refundStatus = 'failed';
      await payment.save();
      return res.json({ success: true, message: 'refund.failed processed' });
    }

    return res.json({ success: true, message: `Event ${event.event || 'unknown'} ignored` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/payments/:id/refund — admin only (auth + authorize('admin')).
// Body: { amount? } — partial refund in RUPEES, optional (omitted =
// full refund of the stored payment amount). The payment must be
// 'captured' and must not already have a refund 'initiated' or
// 'processed' (a 'failed' refund may be retried). Dispatches to the
// gateway the payment was made through (payment.gateway): Razorpay
// below, PhonePe/Paytm via their controllers' refund helpers. Stores
// refundId, refundStatus 'initiated' and refundAmount (rupees), and
// moves the payment to 'refund_initiated'. Gateway webhooks/callbacks
// later settle refundStatus. 503 when the relevant gateway is not
// configured.
const refundPayment = async (req, res) => {
  try {
    const payment = await Payment.findById(req.params.id);
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }
    if (payment.status !== 'captured') {
      return res
        .status(400)
        .json({ success: false, message: `Only a captured payment can be refunded (status: ${payment.status})` });
    }
    if (['initiated', 'processed'].includes(payment.refundStatus)) {
      return res
        .status(400)
        .json({ success: false, message: `Refund already ${payment.refundStatus} for this payment` });
    }

    let refundAmountRupees = Number(payment.amount);
    if (req.body && req.body.amount !== undefined && req.body.amount !== null) {
      refundAmountRupees = Number(req.body.amount);
      if (Number.isNaN(refundAmountRupees) || refundAmountRupees <= 0) {
        return res.status(400).json({ success: false, message: 'Refund amount must be greater than 0' });
      }
      if (refundAmountRupees > Number(payment.amount)) {
        return res
          .status(400)
          .json({ success: false, message: 'Refund amount cannot exceed the payment amount' });
      }
    }

    // Redirect gateways: refund through the gateway that took the money.
    // Their helpers set refundId/refundStatus/refundAmount/status and
    // throw Errors with .status (503 unconfigured, 502 gateway failure).
    if (payment.gateway === 'phonepe' || payment.gateway === 'paytm') {
      const refundFn = payment.gateway === 'phonepe' ? refundPhonePePayment : refundPaytmPayment;
      try {
        const { refundId } = await refundFn(payment, refundAmountRupees);
        return res.json({
          success: true,
          payment,
          refundId,
          refundStatus: payment.refundStatus,
          refundAmount: payment.refundAmount,
        });
      } catch (err) {
        return res
          .status(err.status || 502)
          .json({ success: false, message: err.message });
      }
    }

    if (!isRazorpayConfigured()) {
      return res
        .status(503)
        .json({ success: false, message: 'Payments are not configured — Razorpay keys are missing' });
    }
    const client = getRazorpayClient();
    if (!client) {
      return res
        .status(503)
        .json({ success: false, message: 'Payments are not configured — Razorpay keys are missing' });
    }
    if (!payment.razorpayPaymentId) {
      return res.status(400).json({ success: false, message: 'Payment has no Razorpay payment id' });
    }

    let refund;
    try {
      if (req.body && req.body.amount !== undefined && req.body.amount !== null) {
        refund = await client.payments.refund(payment.razorpayPaymentId, {
          amount: Math.round(refundAmountRupees * 100),
        });
      } else {
        refund = await client.payments.refund(payment.razorpayPaymentId);
      }
    } catch (err) {
      return res
        .status(502)
        .json({ success: false, message: `Failed to create Razorpay refund: ${err.message}` });
    }

    payment.refundId = refund.id;
    payment.refundStatus = 'initiated';
    payment.refundAmount = refundAmountRupees;
    payment.status = 'refund_initiated';
    await payment.save();

    res.json({
      success: true,
      payment,
      refundId: refund.id,
      refundStatus: payment.refundStatus,
      refundAmount: payment.refundAmount,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/payments/my — the signed-in user's payments, newest first.
// Full payment documents are returned, so the Razorpay fields
// (razorpayOrderId, razorpayPaymentId, status, refundStatus, method)
// come back with every payment.
const getMyPayments = async (req, res) => {
  try {
    const payments = await Payment.find({ user: req.user._id })
      .populate('booking', 'date timeSlot status totalAmount paymentStatus')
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

module.exports = {
  createOrder,
  verifyPayment,
  webhookHandler,
  refundPayment,
  getMyPayments,
  getPaymentsForBooking,
};
