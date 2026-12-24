// PhonePe controller — PG v2 Standard Checkout (real gateway, no mocks).
// Business logic lives here; routes only map URLs to these functions.
// API/config details and doc URLs: backend/config/phonepe.js.
//
// FLOW (website Standard Checkout):
//   1. createPhonePePayment (auth): create a PhonePe order for the stored
//      booking.totalAmount (rupees -> paise), return PhonePe's hosted
//      checkout redirectUrl; the frontend sends the browser there.
//   2. The browser returns to paymentFlow.merchantUrls.redirectUrl — our
//      own /api/payments/phonepe/callback?merchantOrderId=... — which
//      server-to-server checks the order status, confirms if PhonePe says
//      COMPLETED, then 302s to the frontend /my-bookings. The redirect
//      itself proves nothing; only the status check does.
//   3. PhonePe ALSO posts a server-to-server webhook (checkout.order.* /
//      pg.refund.*) to the webhook URL configured in the Dashboard —
//      point it at the same /callback path. Authenticity is the SHA
//      Authorization header (SHA256(username:password)); even then, a
//      reported success is re-verified with the Order Status API before
//      anything is confirmed. Webhook + redirect + status endpoint are
//      all idempotent and may race each other safely.
//   4. phonePeStatus (auth): the frontend polls this after returning;
//      same status-check-and-confirm logic.
//
// PRICING (shared contract, never trust the frontend): payable amount =
// stored booking.totalAmount (guests x Rs 199, rupees); PhonePe amount =
// totalAmount x 100 (paise, minimum 100). A booking becomes 'confirmed'
// ONLY via confirmGatewayPayment after PhonePe itself reports COMPLETED
// with a matching amount. Unconfigured -> clear 503, exactly like
// Razorpay. No mock path, no fake transaction id, nothing is ever marked
// paid on a browser's or a callback payload's word alone.
const crypto = require('crypto');
const Payment = require('../models/Payment');
const Booking = require('../models/Booking');
const {
  isPhonePeConfigured,
  isPhonePeCallbackConfigured,
  getPhonePeConfig,
  verifyCallbackAuthorization,
  phonePeApiRequest,
} = require('../config/phonepe');
const {
  getFrontendUrl,
  getBackendPublicUrl,
  paymentReturnUrl,
  loadPayableBooking,
  supersedeLivePayments,
  confirmGatewayPayment,
  markPaymentFailed,
} = require('../utils/paymentCommon');

const NOT_CONFIGURED = 'Payments are not configured — PhonePe credentials are missing';

// merchantOrderId constraints (docs): unique per order, max 63 chars,
// no special characters except "_" and "-". Ours embeds the booking id
// for traceability plus time + randomness so retries never collide.
// Stored on Payment.phonepeMerchantTransactionId (our id; PhonePe calls
// it merchantOrderId) and used for every callback/status/refund lookup.
const newMerchantOrderId = (bookingId) =>
  `qd_${bookingId}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

// merchantRefundId constraints (docs): unique, max 63 chars.
const newMerchantRefundId = (paymentId) =>
  `qdr_${paymentId}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

// Server-to-server Order Status check — the only source of truth for
// whether money was taken. GET /checkout/v2/order/{merchantOrderId}/status
// returns { orderId, state: PENDING|COMPLETED|FAILED, amount (paise),
// paymentDetails: [{ transactionId, state, amount, paymentMode }] }.
// Normalised here; throws (with .status) on gateway failure.
const fetchOrderStatus = async (merchantOrderId) => {
  const data = await phonePeApiRequest(
    `/checkout/v2/order/${encodeURIComponent(merchantOrderId)}/status?details=false`
  );
  const details = Array.isArray(data.paymentDetails) ? data.paymentDetails : [];
  const completedAttempt = details.find((d) => d && d.state === 'COMPLETED');
  const latestAttempt = completedAttempt || details[details.length - 1] || null;
  return {
    state: typeof data.state === 'string' ? data.state.toUpperCase() : '',
    amountPaise: data.amount === undefined || data.amount === null ? null : Number(data.amount),
    orderId: data.orderId || null,
    transactionId: (latestAttempt && latestAttempt.transactionId) || data.orderId || null,
  };
};

// Apply a verified Order Status result to a payment+booking pair.
// Returns 'confirmed' | 'failed' | 'pending'. Rules:
//   - a superseded (cancelled) attempt NEVER confirms, even if PhonePe
//     later reports it COMPLETED (a newer attempt owns the booking);
//   - COMPLETED confirms only when the amount equals the stored booking
//     total in paise — a mismatch is logged and left pending, never
//     confirmed on a wrong amount;
//   - FAILED marks the attempt failed (booking stays retryable);
//   - anything else (PENDING, unknown, amount mismatch) is pending.
// confirmGatewayPayment / markPaymentFailed are idempotent, so duplicate
// webhooks, redirects and status polls change nothing twice.
const applyOrderStatus = async ({ payment, booking, status }) => {
  if (payment.status === 'captured' && booking.status === 'confirmed') return 'confirmed';
  if (payment.status === 'cancelled') {
    if (status.state === 'COMPLETED') {
      console.warn(
        `PhonePe order ${payment.phonepeMerchantTransactionId} reported COMPLETED ` +
          `but the payment was superseded — booking ${booking._id} not confirmed from it`
      );
    }
    return 'pending';
  }
  if (status.state === 'COMPLETED') {
    const expectedPaise = Math.round(Number(booking.totalAmount) * 100);
    if (status.amountPaise !== expectedPaise) {
      console.warn(
        `PhonePe amount mismatch for booking ${booking._id}: ` +
          `PhonePe ${status.amountPaise} paise vs stored ${expectedPaise} paise — not confirmed`
      );
      return 'pending';
    }
    if (status.transactionId) payment.phonepeTransactionId = status.transactionId;
    await confirmGatewayPayment({
      payment,
      booking,
      gatewayTxnId: status.transactionId,
      method: 'phonepe',
    });
    return 'confirmed';
  }
  if (status.state === 'FAILED') {
    if (status.transactionId) payment.phonepeTransactionId = status.transactionId;
    await markPaymentFailed(payment, status.transactionId);
    return 'failed';
  }
  return 'pending';
};

// POST /api/payments/phonepe/create — the booking's customer. Auth.
// Body: { bookingId } ONLY — any amount sent by the frontend is ignored.
// Creates a PhonePe Standard Checkout order (POST /checkout/v2/pay) and
// a Payment (status 'created', one per attempt; older live attempts are
// superseded first). The browser-return redirectUrl points back at our
// callback path with the merchantOrderId attached (PhonePe's redirect
// carries no documented payload, so the id must ride in the URL for the
// return handler to know which order to status-check). Nothing is
// confirmed here. 503 unconfigured, 502 on gateway failure.
const createPhonePePayment = async (req, res) => {
  try {
    const { booking, error } = await loadPayableBooking(req.body && req.body.bookingId, req.user._id);
    if (error) return res.status(error.status).json({ success: false, message: error.message });

    if (!isPhonePeConfigured()) {
      return res.status(503).json({ success: false, message: NOT_CONFIGURED });
    }

    const amountPaise = Math.round(Number(booking.totalAmount) * 100);
    const merchantTransactionId = newMerchantOrderId(booking._id);
    const callbackUrl = `${getBackendPublicUrl()}/api/payments/phonepe/callback`;

    // Order expiry: align with the booking's payment window, clamped to
    // PhonePe's documented expireAfter range (300–3600 seconds).
    let expireAfter = 900;
    if (booking.paymentExpiresAt) {
      const secondsLeft = Math.floor((new Date(booking.paymentExpiresAt).getTime() - Date.now()) / 1000);
      expireAfter = Math.min(3600, Math.max(300, secondsLeft));
    }

    await supersedeLivePayments(booking._id);
    const payment = await Payment.create({
      booking: booking._id,
      user: req.user._id,
      gateway: 'phonepe',
      amount: Number(booking.totalAmount), // rupees in the document
      status: 'created',
      phonepeMerchantTransactionId: merchantTransactionId,
      refundStatus: 'none',
    });

    let order;
    try {
      order = await phonePeApiRequest('/checkout/v2/pay', {
        method: 'POST',
        body: {
          merchantOrderId: merchantTransactionId,
          amount: amountPaise,
          expireAfter,
          paymentFlow: {
            type: 'PG_CHECKOUT',
            merchantUrls: {
              redirectUrl: `${callbackUrl}?merchantOrderId=${encodeURIComponent(merchantTransactionId)}`,
            },
          },
          metaInfo: { udf1: String(booking._id) },
        },
      });
    } catch (err) {
      await markPaymentFailed(payment);
      return res
        .status(err.status === 503 ? 503 : 502)
        .json({ success: false, message: `Failed to create PhonePe payment: ${err.message}` });
    }

    if (!order || typeof order.redirectUrl !== 'string' || !order.redirectUrl) {
      await markPaymentFailed(payment);
      return res
        .status(502)
        .json({ success: false, message: 'PhonePe did not return a checkout redirect URL' });
    }

    res.status(201).json({
      success: true,
      gateway: 'phonepe',
      redirectUrl: order.redirectUrl,
      bookingId: booking._id,
      paymentId: payment._id,
      amount: Number(booking.totalAmount),
      merchantTransactionId,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Shared tail for browser returns (GET redirect / form POST): look the
// attempt up, status-check it server-to-server if it is still live, and
// 302 to the frontend. The browser's arrival proves nothing — without a
// COMPLETED status from PhonePe the result is 'pending'/'failed' and the
// frontend re-checks via phonePeStatus before showing anything.
const handleBrowserReturn = async (req, res, merchantOrderId) => {
  const genericReturn = `${getFrontendUrl()}/my-bookings?payment=pending&gateway=phonepe`;
  if (!merchantOrderId) return res.redirect(302, genericReturn);

  const payment = await Payment.findOne({ phonepeMerchantTransactionId: merchantOrderId });
  if (!payment) return res.redirect(302, genericReturn);
  const booking = await Booking.findById(payment.booking).populate('restaurant', 'name');
  if (!booking) return res.redirect(302, genericReturn);

  let result = 'pending';
  if (booking.status === 'confirmed' && booking.paymentStatus === 'paid') {
    result = 'success';
  } else if (payment.status === 'failed') {
    result = 'failed';
  } else if (payment.status !== 'cancelled' && isPhonePeConfigured()) {
    try {
      const status = await fetchOrderStatus(merchantOrderId);
      const applied = await applyOrderStatus({ payment, booking, status });
      result = applied === 'confirmed' ? 'success' : applied;
    } catch (err) {
      // Status check unreachable: confirm nothing, land as pending; the
      // webhook and the frontend's status poll settle it.
      console.warn(`PhonePe status check on browser return failed for ${merchantOrderId}: ${err.message}`);
      result = 'pending';
    }
  }
  return res.redirect(
    302,
    paymentReturnUrl({ gateway: 'phonepe', bookingId: booking._id, result })
  );
};

// Refund webhook events (pg.refund.completed / pg.refund.failed): settle
// the refund the admin initiated via refundPhonePePayment. Looked up by
// the original merchantOrderId in the payload. Idempotent.
const handleRefundWebhook = async (payload, event) => {
  const merchantOrderId = payload.originalMerchantOrderId || payload.merchantOrderId;
  if (!merchantOrderId) return { success: true, message: `${event} ignored — no order id` };
  const payment = await Payment.findOne({ phonepeMerchantTransactionId: merchantOrderId });
  if (!payment) return { success: true, message: `${event} ignored — unknown order` };

  const state = typeof payload.state === 'string' ? payload.state.toUpperCase() : '';
  if (event === 'pg.refund.completed' || state === 'COMPLETED') {
    if (payment.refundStatus !== 'processed') {
      if (payload.refundId) payment.refundId = payload.refundId;
      payment.refundStatus = 'processed';
      if (payload.amount !== undefined && payload.amount !== null) {
        payment.refundAmount = Number(payload.amount) / 100; // paise -> rupees
      }
      payment.status = 'refunded';
      await payment.save();
      const booking = await Booking.findById(payment.booking);
      if (booking && booking.paymentStatus !== 'refunded') {
        booking.paymentStatus = 'refunded';
        await booking.save();
      }
    }
    return { success: true, status: 'refunded', message: 'pg.refund.completed processed' };
  }
  if (payment.refundStatus !== 'processed') {
    if (payload.refundId) payment.refundId = payload.refundId;
    payment.refundStatus = 'failed';
    await payment.save();
  }
  return { success: true, status: 'refund_failed', message: 'pg.refund.failed processed' };
};

// POST|GET /api/payments/phonepe/callback — PUBLIC (no auth middleware).
// Two callers share this path, distinguished by shape:
//   a) PhonePe webhook (server-to-server JSON POST with the SHA
//      Authorization header): verify the header against the configured
//      PHONEPE_CALLBACK_USERNAME/PASSWORD — invalid or unconfigured ->
//      400 and NOTHING is confirmed. Then, for order events, re-verify
//      with the Order Status API before confirming (payload.state is
//      PhonePe's documented field to rely on, but a status check is the
//      belt to the webhook's braces). Answers 200 JSON, idempotently.
//   b) Browser return (GET redirect from PhonePe checkout, or a form
//      POST): no Authorization header and no event payload — handled by
//      handleBrowserReturn, answering 302 to the frontend.
// A request carrying an Authorization header is always treated as (a):
// a bad header never falls through to the trusting browser path.
const phonePeCallback = async (req, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string' && body) {
      try {
        body = JSON.parse(body);
      } catch (err) {
        body = {};
      }
    }
    body = body && typeof body === 'object' ? body : {};
    const authorization = req.headers.authorization;
    const isWebhook = Boolean(authorization) || typeof body.event === 'string' || Boolean(body.payload);

    if (!isWebhook) {
      const merchantOrderId =
        (req.query && (req.query.merchantOrderId || req.query.merchantTransactionId)) ||
        body.merchantOrderId ||
        body.merchantTransactionId ||
        null;
      return await handleBrowserReturn(req, res, merchantOrderId);
    }

    // --- Webhook path: authenticity first, fail closed. ---
    if (!isPhonePeCallbackConfigured()) {
      return res.status(400).json({
        success: false,
        message: 'PhonePe callback credentials are not configured — webhook rejected',
      });
    }
    const valid = verifyCallbackAuthorization(
      authorization,
      process.env.PHONEPE_CALLBACK_USERNAME,
      process.env.PHONEPE_CALLBACK_PASSWORD
    );
    if (!valid) {
      return res.status(400).json({ success: false, message: 'Invalid PhonePe callback authorization' });
    }

    const event = typeof body.event === 'string' ? body.event : '';
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : body;

    // If a merchant id is configured (partner integrations), a webhook
    // for a different merchant is not ours.
    const configuredMerchantId = getPhonePeConfig().merchantId;
    if (configuredMerchantId && payload.merchantId && payload.merchantId !== configuredMerchantId) {
      return res.status(400).json({ success: false, message: 'PhonePe callback merchant mismatch' });
    }

    if (event.startsWith('pg.refund.')) {
      return res.json(await handleRefundWebhook(payload, event));
    }

    const merchantOrderId = payload.merchantOrderId || payload.originalMerchantOrderId;
    if (!merchantOrderId) {
      return res.json({ success: true, message: 'PhonePe webhook ignored — no merchantOrderId' });
    }
    const payment = await Payment.findOne({ phonepeMerchantTransactionId: merchantOrderId });
    if (!payment) {
      return res.json({ success: true, message: 'PhonePe webhook ignored — unknown order' });
    }
    if (payment.status === 'cancelled') {
      return res.json({ success: true, message: 'PhonePe webhook ignored — order was superseded' });
    }
    const booking = await Booking.findById(payment.booking).populate('restaurant', 'name');
    if (!booking) {
      return res.json({ success: true, message: 'PhonePe webhook ignored — booking not found' });
    }
    if (payment.status === 'captured' && booking.status === 'confirmed') {
      return res.json({ success: true, status: 'confirmed', message: 'PhonePe webhook already processed' });
    }

    // Rely on payload.state for what PhonePe is reporting (docs), but
    // confirm only after our own Order Status check agrees. If the
    // status API is unreachable/unconfigured, confirm nothing and ack
    // as pending — the status endpoint / a duplicate webhook settles it.
    const reportedState = typeof payload.state === 'string' ? payload.state.toUpperCase() : '';
    if (!isPhonePeConfigured()) {
      return res.json({
        success: true,
        status: 'pending',
        message: 'PhonePe webhook received but status verification is not configured',
      });
    }
    let status;
    try {
      status = await fetchOrderStatus(merchantOrderId);
    } catch (err) {
      console.warn(`PhonePe status check on webhook failed for ${merchantOrderId}: ${err.message}`);
      return res.json({ success: true, status: 'pending', message: 'PhonePe status check failed — left pending' });
    }
    // If PhonePe's status API has not caught up with its own webhook
    // yet (still PENDING), trust neither into a confirm nor a failure:
    // stay pending. A FAILED webhook with a FAILED status marks failed;
    // a COMPLETED status confirms regardless of event ordering.
    const applied = await applyOrderStatus({ payment, booking, status });
    return res.json({
      success: true,
      status: applied,
      message: `PhonePe webhook processed (event ${event || 'unknown'}, reported ${reportedState || 'unknown'})`,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/payments/phonepe/status/:bookingId — the booking's customer.
// Auth. The frontend polls this after returning from PhonePe checkout
// (and it is the safety net when the webhook cannot reach us, e.g. local
// dev). Already confirmed+paid answers immediately, even unconfigured.
// Otherwise the latest PhonePe attempt is status-checked server-to-
// server: COMPLETED + amount match confirms, FAILED marks failed,
// anything else stays pending.
const phonePeStatus = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.bookingId).populate('restaurant', 'name');
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    if (booking.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'You can only check payment for your own booking' });
    }

    const latestPayment = await Payment.findOne({ booking: booking._id, gateway: 'phonepe' }).sort({
      createdAt: -1,
    });

    if (booking.status === 'confirmed' && booking.paymentStatus === 'paid') {
      return res.json({ success: true, status: 'confirmed', booking, payment: latestPayment || null });
    }
    if (!isPhonePeConfigured()) {
      return res.status(503).json({ success: false, message: NOT_CONFIGURED });
    }
    if (!latestPayment || !latestPayment.phonepeMerchantTransactionId) {
      return res.json({ success: true, status: 'pending', booking, payment: null });
    }
    if (latestPayment.status === 'cancelled') {
      // Superseded by a newer attempt (possibly another gateway): this
      // attempt must never confirm the booking.
      return res.json({ success: true, status: 'pending', booking, payment: latestPayment });
    }
    if (latestPayment.status === 'failed') {
      return res.json({ success: true, status: 'failed', booking, payment: latestPayment });
    }

    let status;
    try {
      status = await fetchOrderStatus(latestPayment.phonepeMerchantTransactionId);
    } catch (err) {
      return res
        .status(err.status === 503 ? 503 : 502)
        .json({ success: false, message: `Could not fetch payment status from PhonePe: ${err.message}` });
    }
    const applied = await applyOrderStatus({ payment: latestPayment, booking, status });
    return res.json({ success: true, status: applied, booking, payment: latestPayment });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// Initiate a PhonePe refund for a captured payment. NOT an Express
// handler — the admin refund route calls this for gateway 'phonepe'
// payments. amountRupees is the (full or partial) refund in RUPEES;
// PhonePe takes paise. POST /payments/v2/refund with a unique
// merchantRefundId + originalMerchantOrderId (our merchantOrderId).
// PhonePe's refund is asynchronous (response state PENDING; final state
// arrives via pg.refund.completed/failed webhook), so this records
// refundStatus 'initiated' / status 'refund_initiated' and never marks
// the payment refunded synchronously.
// Throws an Error with .status: 503 unconfigured, 400 invalid request,
// 502 gateway failure. Returns { refundId } on success.
const refundPhonePePayment = async (payment, amountRupees) => {
  const fail = (message, status) => {
    const err = new Error(message);
    err.status = status;
    return err;
  };

  if (!payment || !payment.phonepeMerchantTransactionId) {
    throw fail('Payment has no PhonePe merchant order id', 400);
  }
  if (payment.gateway && payment.gateway !== 'phonepe') {
    throw fail('Payment was not made via PhonePe', 400);
  }
  const amount = Number(amountRupees);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw fail('Refund amount must be greater than 0', 400);
  }
  if (amount > Number(payment.amount)) {
    throw fail('Refund amount cannot exceed the payment amount', 400);
  }
  const amountPaise = Math.round(amount * 100);
  if (amountPaise < 100) {
    // Docs: refund amount minimum value is 100 paise (Rs 1).
    throw fail('Refund amount must be at least Rs 1', 400);
  }
  if (!isPhonePeConfigured()) {
    throw fail(NOT_CONFIGURED, 503);
  }

  let refund;
  try {
    refund = await phonePeApiRequest('/payments/v2/refund', {
      method: 'POST',
      body: {
        merchantRefundId: newMerchantRefundId(payment._id),
        originalMerchantOrderId: payment.phonepeMerchantTransactionId,
        amount: amountPaise,
      },
    });
  } catch (err) {
    if (err.status === 503) throw err;
    throw fail(`Failed to create PhonePe refund: ${err.message}`, 502);
  }
  if (!refund || !refund.refundId) {
    throw fail('PhonePe did not return a refund id', 502);
  }

  payment.refundId = refund.refundId;
  payment.refundStatus = 'initiated';
  payment.refundAmount = amount;
  payment.status = 'refund_initiated';
  await payment.save();

  return { refundId: refund.refundId };
};

module.exports = {
  createPhonePePayment,
  phonePeCallback,
  phonePeStatus,
  refundPhonePePayment,
};
