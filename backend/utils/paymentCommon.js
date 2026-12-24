// Shared payment invariants for ALL gateways (Razorpay / PhonePe / Paytm).
//
// Razorpay's original flow lives in controllers/paymentController.js and
// keeps its own confirm helper; PhonePe and Paytm controllers use the
// helpers here so every gateway obeys the same rules:
//   - amount ALWAYS from the stored booking.totalAmount (rupees), never
//     from a request body;
//   - a booking is confirmed ONLY after the gateway itself reports a
//     captured/successful payment (callback signature/checksum verified
//     AND/OR server-to-server status check — each controller's job);
//   - confirm is idempotent: duplicate callbacks/status checks change
//     nothing, notify nobody twice, and send the confirmation email
//     exactly once (utils/bookingEmail.js claims it atomically);
//   - one live payment attempt per booking: starting a new attempt
//     cancels older created/pending/failed attempts (captured/refunded
//     history is never touched).
const Payment = require('../models/Payment');
const Booking = require('../models/Booking');
const { createNotification } = require('./notify');

// Frontend origin the gateway browser-redirect returns to. Local dev
// default matches the Vite dev server; production sets FRONTEND_URL.
const getFrontendUrl = () =>
  (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '');

// Public origin of THIS backend, used to build gateway callback URLs.
// Gateways call the callback server-to-server, so in production this
// must be the deployed backend origin (https://...). Locally it falls
// back to localhost — the browser redirect still returns to the app and
// the status-check endpoint confirms the payment, but a gateway's
// server-to-server callback cannot reach localhost (use a tunnel or
// deploy to test callbacks; see PAYMENTS_SETUP.md).
const getBackendPublicUrl = () =>
  (process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/+$/, '');

// Where the browser lands after a redirect-gateway payment. The
// frontend re-fetches the booking (and calls the gateway status
// endpoint) before showing anything as confirmed — the query params
// alone never prove payment.
const paymentReturnUrl = ({ gateway, bookingId, result }) =>
  `${getFrontendUrl()}/my-bookings?payment=${result}&gateway=${gateway}&bookingId=${bookingId}`;

// Load a booking and apply the same guards Razorpay's createOrder uses.
// Returns { booking } on success (restaurant populated with name) or
// { error: { status, message } } — callers return the error as JSON.
const loadPayableBooking = async (bookingId, userId) => {
  if (!bookingId) {
    return { error: { status: 400, message: 'bookingId is required' } };
  }
  const booking = await Booking.findById(bookingId).populate('restaurant', 'name');
  if (!booking) {
    return { error: { status: 404, message: 'Booking not found' } };
  }
  if (booking.user.toString() !== userId.toString()) {
    return { error: { status: 403, message: 'You can only pay for your own booking' } };
  }
  if (booking.status === 'cancelled') {
    return { error: { status: 400, message: 'Cannot pay for a cancelled booking' } };
  }
  if (booking.status === 'confirmed') {
    return { error: { status: 400, message: 'This booking is already confirmed and paid' } };
  }
  if (booking.status !== 'pending_payment') {
    return {
      error: {
        status: 400,
        message: `Booking is not awaiting payment (status: ${booking.status})`,
      },
    };
  }
  if (booking.paymentExpiresAt && Date.now() > new Date(booking.paymentExpiresAt).getTime()) {
    return { error: { status: 400, message: 'Payment window has expired for this booking' } };
  }
  if (
    booking.totalAmount === undefined ||
    booking.totalAmount === null ||
    Number.isNaN(Number(booking.totalAmount)) ||
    Number(booking.totalAmount) <= 0
  ) {
    return { error: { status: 500, message: 'Booking has no payable amount set' } };
  }
  const alreadyCaptured = await Payment.findOne({ booking: booking._id, status: 'captured' });
  if (alreadyCaptured) {
    return { error: { status: 400, message: 'This booking has already been paid' } };
  }
  return { booking };
};

// Cancel older live attempts so only one live payment exists per booking.
const supersedeLivePayments = async (bookingId) => {
  await Payment.updateMany(
    { booking: bookingId, status: { $in: ['created', 'pending', 'failed'] } },
    { $set: { status: 'cancelled' } }
  );
};

// The one confirm transition for redirect gateways. Call ONLY after the
// gateway has been verified server-side (checksum/signature + status).
//   payment      — Payment document for this attempt
//   booking      — Booking document (restaurant populated with name if
//                  available, for the notification text)
//   gatewayTxnId — the gateway's own transaction id (stored on
//                  payment.transactionId; controllers also set their
//                  gateway-specific id field before/after calling)
//   method       — optional, must already be a Payment.method enum value
// Idempotent. Notifies + emails exactly once: only on the call that
// moves the booking out of 'pending_payment'. The plain-text
// notification email copy is skipped because the HTML confirmation
// email covers this event (no duplicate emails).
// Returns { alreadyCaptured, bookingWasPending }.
const confirmGatewayPayment = async ({ payment, booking, gatewayTxnId, method }) => {
  const alreadyCaptured = payment.status === 'captured';
  const bookingWasPending = booking.status === 'pending_payment';

  if (gatewayTxnId) payment.transactionId = gatewayTxnId;
  if (method) payment.method = method;
  payment.status = 'captured';
  await payment.save();

  if (booking.status !== 'confirmed' || booking.paymentStatus !== 'paid') {
    booking.status = 'confirmed';
    booking.paymentStatus = 'paid';
    await booking.save();
  }

  if (bookingWasPending) {
    const restaurantName =
      booking.restaurant && typeof booking.restaurant === 'object' ? booking.restaurant.name : null;
    await createNotification(
      booking.user,
      'payment',
      `Payment of ₹${booking.totalAmount} received for your booking at ${
        restaurantName || 'the restaurant'
      }. Your table is confirmed.`,
      booking._id,
      { skipEmail: true }
    );
    // HTML confirmation email — best-effort; a mail failure (or SMTP not
    // configured) must never break payment confirmation. Required lazily
    // so this module never hard-depends on the mailer at load time.
    try {
      const { sendBookingConfirmationEmail } = require('./bookingEmail');
      await sendBookingConfirmationEmail(booking._id);
    } catch (err) {
      console.warn('Booking confirmation email failed (payment still confirmed):', err.message);
    }
  }

  return { alreadyCaptured, bookingWasPending };
};

// Mark an attempt failed (gateway reported failure). The booking stays
// pending_payment and retryable until its payment window expires.
// Never downgrades a captured payment.
const markPaymentFailed = async (payment, gatewayTxnId) => {
  if (!payment || payment.status === 'captured') return payment;
  if (gatewayTxnId) payment.transactionId = gatewayTxnId;
  payment.status = 'failed';
  await payment.save();
  return payment;
};

module.exports = {
  getFrontendUrl,
  getBackendPublicUrl,
  paymentReturnUrl,
  loadPayableBooking,
  supersedeLivePayments,
  confirmGatewayPayment,
  markPaymentFailed,
};
