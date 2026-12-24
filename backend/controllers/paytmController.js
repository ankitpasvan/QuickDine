// Payment controller — Paytm Payment Gateway (hosted checkout).
// Business logic lives here; routes/payments.js only maps URLs to
// these functions. Razorpay's flow lives in paymentController.js;
// shared invariants (guards, confirm, fail) live in
// utils/paymentCommon.js so every gateway obeys the same rules.
//
// FLOW (Paytm hosted page, per official docs — see config/paytm.js
// header for URLs):
//   1. createPaytmPayment (auth): initiateTransaction server-to-server
//      -> txnToken (valid 15 minutes). The frontend auto-submits a
//      form POST {mid, orderId, txnToken} to showPaymentPage.
//   2. The customer pays on Paytm's page; Paytm POSTs the result
//      (form-encoded: ORDERID, MID, TXNID, TXNAMOUNT, STATUS,
//      CHECKSUMHASH, ...) to our callbackUrl — paytmCallback.
//   3. paytmCallback verifies CHECKSUMHASH, then confirms ONLY after
//      a server-to-server Transaction Status check also reports
//      TXN_SUCCESS with the exact booking amount. It always answers
//      with a 302 back to the frontend — never a 500 to the browser.
//   4. paytmStatus (auth) is the frontend's reconciliation path: it
//      re-checks the latest attempt with the status API and confirms
//      the same way. Query params alone never prove payment.
//
// PRICING (shared contract, never trust the frontend): payable amount
// = booking.totalAmount (rupees, guests x Rs 199), sent to Paytm as a
// string with two decimals (txnAmount.value, currency INR). Every
// amount here comes from the stored booking / stored payment, never
// from a request body, and gateway-reported amounts are validated
// against the stored total before anything is confirmed.
//
// FAIL-SAFE: with no PAYTM_MERCHANT_ID / PAYTM_MERCHANT_KEY set, every
// entry point returns a clear 503 (exactly like Razorpay) and nothing
// is confirmed or faked. Real/live money additionally needs the
// merchant account activated by Paytm (KYC) with production
// credentials — test (staging) credentials dropped into env just work.
//
// Paytm access goes through backend/config/paytm.js only:
// isPaytmConfigured(), getPaytmConfig(), generateChecksum(),
// verifyChecksum(). HTTP is global fetch (Node 22) — no new deps.
// The merchant key is never logged or sent to the frontend; the
// frontend only receives mid + orderId + txnToken for the form post.
const crypto = require('crypto');
const Payment = require('../models/Payment');
const Booking = require('../models/Booking');
const {
  isPaytmConfigured,
  getPaytmConfig,
  generateChecksum,
  verifyChecksum,
} = require('../config/paytm');
const {
  getBackendPublicUrl,
  paymentReturnUrl,
  loadPayableBooking,
  supersedeLivePayments,
  confirmGatewayPayment,
  markPaymentFailed,
} = require('../utils/paymentCommon');

// Paytm amounts are strings in rupees with two decimals ("398.00").
const formatAmount = (rupees) => Number(rupees).toFixed(2);

// Gateway-reported amount vs stored total, compared in paise so
// "398", "398.0" and "398.00" all match a stored 398 — and nothing
// else does.
const amountsMatch = (gatewayAmount, storedRupees) => {
  const gateway = Number(gatewayAmount);
  const stored = Number(storedRupees);
  if (Number.isNaN(gateway) || Number.isNaN(stored)) return false;
  return Math.round(gateway * 100) === Math.round(stored * 100);
};

// Unique-per-attempt ids. Paytm orderId: alphanumeric plus "@", "-",
// "_", "." — max 50 characters. Ours stay well inside that.
const newOrderId = () =>
  `QD_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
const newRefundRefId = () =>
  `QDR_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;

// Signed JSON POST to a Paytm API. The checksum is computed over the
// exact JSON string of `body`, and that same string is embedded in
// the envelope verbatim — re-serialising would break the signature.
// Returns the parsed response `body` object; throws an Error with a
// clear message on network failure, non-JSON response, or a missing
// body (callers turn that into 502 / a pending redirect).
const paytmSignedPost = async (url, body, config) => {
  const bodyString = JSON.stringify(body);
  const signature = generateChecksum(bodyString, config.merchantKey);
  if (!signature) {
    throw new Error('Could not generate Paytm checksum — check PAYTM_MERCHANT_KEY');
  }
  const head = { channelId: config.channelId, signature };
  const payload = `{"body":${bodyString},"head":${JSON.stringify(head)}}`;

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new Error(`Paytm API request failed: ${err.message}`);
  }

  let data = null;
  try {
    data = await response.json();
  } catch (err) {
    data = null;
  }
  if (!data || typeof data.body !== 'object' || data.body === null) {
    throw new Error(`Paytm API returned an unreadable response (HTTP ${response.status})`);
  }
  return data.body;
};

// Server-to-server Transaction Status check — the authoritative
// answer for an orderId. Returns Paytm's response body:
// resultInfo.resultStatus is TXN_SUCCESS / TXN_FAILURE / PENDING /
// NO_RECORD_FOUND, with txnId and txnAmount (rupees string).
const fetchPaytmTxnStatus = async (orderId, config) =>
  paytmSignedPost(
    `${config.gatewayHost}/v3/order/status`,
    { mid: config.merchantId, orderId },
    config
  );

// Shared confirm gate for callback + status endpoint: given Paytm's
// status-API body, confirm only on TXN_SUCCESS with an amount that
// exactly matches the stored booking total. Returns one of
// 'confirmed' | 'failed' | 'pending'. Never confirms on the
// callback's word alone, and never downgrades a captured payment.
const settleFromStatusBody = async ({ payment, booking, statusBody }) => {
  const resultStatus =
    statusBody && statusBody.resultInfo ? statusBody.resultInfo.resultStatus : null;
  const txnId = statusBody && statusBody.txnId ? String(statusBody.txnId) : '';

  if (resultStatus === 'TXN_SUCCESS') {
    if (
      statusBody.orderId &&
      String(statusBody.orderId) !== String(payment.paytmOrderId)
    ) {
      console.warn(
        `Paytm status orderId mismatch for payment ${payment._id}: ` +
          `status ${statusBody.orderId} vs stored ${payment.paytmOrderId} — not confirmed`
      );
      return 'pending';
    }
    if (!amountsMatch(statusBody.txnAmount, booking.totalAmount)) {
      console.warn(
        `Paytm status amount mismatch for booking ${booking._id}: ` +
          `Paytm ${statusBody.txnAmount} vs stored ${booking.totalAmount} — not confirmed`
      );
      return 'pending';
    }
    if (txnId) payment.paytmTransactionId = txnId;
    await confirmGatewayPayment({
      payment,
      booking,
      gatewayTxnId: txnId || payment.paytmTransactionId || '',
      method: 'paytm',
    });
    return 'confirmed';
  }

  if (resultStatus === 'TXN_FAILURE') {
    if (txnId) payment.paytmTransactionId = txnId;
    await markPaymentFailed(payment, txnId);
    return 'failed';
  }

  // PENDING / NO_RECORD_FOUND / anything else: not final yet.
  return 'pending';
};

// POST /api/payments/paytm/create — the booking's customer. Auth.
// Body: { bookingId } ONLY — any amount sent by the frontend is
// ignored. Creates a Payment attempt (status 'created'), supersedes
// older live attempts, and calls initiateTransaction for a txnToken.
// Success -> 201 with the showPaymentPage txnUrl + formParams the
// frontend auto-submits. Gateway failure -> payment marked failed,
// 502. 503 when Paytm is not configured. Never confirms anything.
const createPaytmPayment = async (req, res) => {
  try {
    const { bookingId } = req.body || {};
    const { booking, error } = await loadPayableBooking(bookingId, req.user._id);
    if (error) {
      return res.status(error.status).json({ success: false, message: error.message });
    }

    if (!isPaytmConfigured()) {
      return res.status(503).json({
        success: false,
        message: 'Payments are not configured — Paytm merchant credentials are missing',
      });
    }
    const config = getPaytmConfig();

    const orderId = newOrderId();
    await supersedeLivePayments(booking._id);
    const payment = await Payment.create({
      booking: booking._id,
      user: req.user._id,
      gateway: 'paytm',
      amount: Number(booking.totalAmount), // rupees in the document
      status: 'created',
      paytmOrderId: orderId,
      refundStatus: 'none',
    });

    let initiateBody;
    try {
      initiateBody = await paytmSignedPost(
        `${config.checkoutHost}/theia/api/v1/initiateTransaction` +
          `?mid=${encodeURIComponent(config.merchantId)}` +
          `&orderId=${encodeURIComponent(orderId)}`,
        {
          requestType: 'Payment',
          mid: config.merchantId,
          websiteName: config.website,
          orderId,
          txnAmount: { value: formatAmount(booking.totalAmount), currency: 'INR' },
          userInfo: { custId: `CUST_${req.user._id}` },
          callbackUrl: `${getBackendPublicUrl()}/api/payments/paytm/callback`,
        },
        config
      );
    } catch (err) {
      await markPaymentFailed(payment);
      return res
        .status(502)
        .json({ success: false, message: `Failed to initiate Paytm payment: ${err.message}` });
    }

    const resultInfo = initiateBody.resultInfo || {};
    if (!initiateBody.txnToken || resultInfo.resultStatus === 'F') {
      await markPaymentFailed(payment);
      return res.status(502).json({
        success: false,
        message:
          `Paytm could not initiate the payment` +
          (resultInfo.resultMsg ? `: ${resultInfo.resultMsg}` : ''),
      });
    }

    // Frontend auto-submits a form POST of formParams to txnUrl.
    const txnUrl =
      `${config.checkoutHost}/theia/api/v1/showPaymentPage` +
      `?mid=${encodeURIComponent(config.merchantId)}` +
      `&orderId=${encodeURIComponent(orderId)}`;
    return res.status(201).json({
      success: true,
      gateway: 'paytm',
      txnUrl,
      formParams: {
        mid: config.merchantId,
        orderId,
        txnToken: initiateBody.txnToken,
      },
      bookingId: booking._id,
      paymentId: payment._id,
      amount: Number(booking.totalAmount),
      orderId,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/payments/paytm/callback — PUBLIC (no auth middleware).
// Paytm POSTs here form-encoded via the customer's browser after the
// hosted payment page. Authenticity comes from CHECKSUMHASH over all
// received params, verified with the merchant key — and even then we
// confirm only after the server-to-server status check agrees.
// ALWAYS ends in a 302 to the frontend return URL (success / failed /
// pending); the browser must never see a 500 from this handler.
// Idempotent: duplicate callbacks change nothing.
const paytmCallback = async (req, res) => {
  const params = req.body && typeof req.body === 'object' ? req.body : {};
  const orderId = typeof params.ORDERID === 'string' ? params.ORDERID : '';

  // Best-effort booking lookup purely so the redirect can carry the
  // bookingId. This trusts nothing: no state changes on this lookup,
  // and confirmation below still requires checksum + status check.
  let payment = null;
  let booking = null;
  try {
    if (orderId) {
      payment = await Payment.findOne({ paytmOrderId: orderId });
      if (payment) {
        booking = await Booking.findById(payment.booking).populate('restaurant', 'name');
      }
    }
  } catch (err) {
    payment = null;
    booking = null;
  }
  const bookingId = booking ? booking._id : '';
  const redirect = (result) =>
    res.redirect(302, paymentReturnUrl({ gateway: 'paytm', bookingId, result }));

  try {
    // Already confirmed (duplicate callback, or the status endpoint
    // beat us to it): success, change nothing.
    if (booking && booking.status === 'confirmed' && booking.paymentStatus === 'paid') {
      return redirect('success');
    }

    if (!isPaytmConfigured()) {
      return redirect('failed');
    }
    const config = getPaytmConfig();

    // Checksum first: a bad/missing CHECKSUMHASH confirms nothing.
    if (!verifyChecksum(params, config.merchantKey, params.CHECKSUMHASH)) {
      console.warn(`Paytm callback checksum verification failed for order ${orderId || '(none)'}`);
      return redirect('failed');
    }
    if (params.MID !== config.merchantId) {
      console.warn(`Paytm callback MID mismatch for order ${orderId}`);
      return redirect('failed');
    }
    if (!payment || !booking) {
      return redirect('failed');
    }
    // A superseded attempt must never confirm a booking; a newer
    // attempt (or the status endpoint) decides the outcome.
    if (payment.status === 'cancelled') {
      return redirect('pending');
    }
    if (payment.status === 'captured') {
      return redirect('success');
    }

    const callbackTxnId = typeof params.TXNID === 'string' ? params.TXNID : '';

    if (params.STATUS === 'TXN_SUCCESS') {
      // Callback amount must match the stored total before we even
      // ask Paytm — a mismatch is never confirmed.
      if (!amountsMatch(params.TXNAMOUNT, booking.totalAmount)) {
        console.warn(
          `Paytm callback amount mismatch for booking ${booking._id}: ` +
            `callback ${params.TXNAMOUNT} vs stored ${booking.totalAmount} — not confirmed`
        );
        return redirect('failed');
      }
      // Don't trust the callback alone: server-to-server status check.
      let statusBody;
      try {
        statusBody = await fetchPaytmTxnStatus(orderId, config);
      } catch (err) {
        // Gateway unreachable — payment may still be good; the
        // frontend status check will reconcile. Never fake success.
        console.warn(`Paytm status check failed in callback for order ${orderId}: ${err.message}`);
        return redirect('pending');
      }
      if (callbackTxnId && !statusBody.txnId) statusBody.txnId = callbackTxnId;
      const outcome = await settleFromStatusBody({ payment, booking, statusBody });
      return redirect(
        outcome === 'confirmed' ? 'success' : outcome === 'failed' ? 'failed' : 'pending'
      );
    }

    if (params.STATUS === 'TXN_FAILURE') {
      if (callbackTxnId) payment.paytmTransactionId = callbackTxnId;
      await markPaymentFailed(payment, callbackTxnId);
      return redirect('failed');
    }

    // PENDING or anything unexpected: not final.
    return redirect('pending');
  } catch (err) {
    console.warn(`Paytm callback error for order ${orderId || '(none)'}: ${err.message}`);
    return redirect('pending');
  }
};

// GET /api/payments/paytm/status/:bookingId — booking owner. Auth.
// Reconciliation path for the frontend after the redirect (and for
// callbacks that never arrived). Already confirmed+paid -> confirmed
// (even if Paytm is unconfigured). Otherwise the latest Paytm attempt
// is checked server-to-server and settled exactly like the callback.
const paytmStatus = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.bookingId).populate('restaurant', 'name');
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    if (booking.user.toString() !== req.user._id.toString()) {
      return res
        .status(403)
        .json({ success: false, message: 'You can only check payment status for your own booking' });
    }

    const payment = await Payment.findOne({ booking: booking._id, gateway: 'paytm' }).sort({
      createdAt: -1,
    });

    if (booking.status === 'confirmed' && booking.paymentStatus === 'paid') {
      return res.json({ success: true, status: 'confirmed', booking, payment: payment || null });
    }

    if (!isPaytmConfigured()) {
      return res.status(503).json({
        success: false,
        message: 'Payments are not configured — Paytm merchant credentials are missing',
      });
    }

    if (!payment) {
      return res.json({ success: true, status: 'pending', booking, payment: null });
    }
    // Superseded attempt: never confirm from it; a newer attempt (any
    // gateway) is the live one.
    if (payment.status === 'cancelled') {
      return res.json({ success: true, status: 'pending', booking, payment });
    }

    const config = getPaytmConfig();
    let statusBody;
    try {
      statusBody = await fetchPaytmTxnStatus(payment.paytmOrderId, config);
    } catch (err) {
      return res.status(502).json({
        success: false,
        status: 'pending',
        message: `Could not fetch payment status from Paytm: ${err.message}`,
        booking,
        payment,
      });
    }

    const outcome = await settleFromStatusBody({ payment, booking, statusBody });
    return res.json({ success: true, status: outcome, booking, payment });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// Refund a captured Paytm payment. NOT an express handler — called by
// the shared refund route. Throws an Error with .status set:
// 503 unconfigured, 400 invalid request, 502 gateway failure.
// Paytm refunds are ASYNC: the sync response only registers the
// refund (resultStatus PENDING), it does not mean money reached the
// customer's bank — so we record refundStatus 'initiated' /
// status 'refund_initiated', never 'refunded' synchronously.
const refundPaytmPayment = async (payment, amountRupees) => {
  const fail = (status, message) => {
    const err = new Error(message);
    err.status = status;
    return err;
  };

  if (!payment) throw fail(400, 'Payment is required');
  const amount = Number(amountRupees);
  if (Number.isNaN(amount) || amount <= 0) {
    throw fail(400, 'Refund amount must be greater than 0');
  }
  if (amount > Number(payment.amount)) {
    throw fail(400, 'Refund amount cannot exceed the payment amount');
  }
  if (payment.status !== 'captured') {
    throw fail(400, `Only a captured payment can be refunded (status: ${payment.status})`);
  }
  if (['initiated', 'processed'].includes(payment.refundStatus)) {
    throw fail(400, `Refund already ${payment.refundStatus} for this payment`);
  }
  const txnId = payment.paytmTransactionId || payment.transactionId;
  if (!payment.paytmOrderId || !txnId) {
    throw fail(400, 'Payment has no Paytm order/transaction id to refund against');
  }
  if (!isPaytmConfigured()) {
    throw fail(503, 'Payments are not configured — Paytm merchant credentials are missing');
  }
  const config = getPaytmConfig();

  const refId = newRefundRefId();
  let refundBody;
  try {
    refundBody = await paytmSignedPost(
      `${config.gatewayHost}/refund/apply`,
      {
        mid: config.merchantId,
        txnType: 'REFUND',
        orderId: payment.paytmOrderId,
        txnId,
        refId,
        refundAmount: formatAmount(amount),
      },
      config
    );
  } catch (err) {
    throw fail(502, `Failed to create Paytm refund: ${err.message}`);
  }

  const resultInfo = refundBody.resultInfo || {};
  if (resultInfo.resultStatus === 'TXN_FAILURE') {
    throw fail(
      502,
      `Paytm refund failed` + (resultInfo.resultMsg ? `: ${resultInfo.resultMsg}` : '')
    );
  }

  // Registered with Paytm (async). Prefer Paytm's refundId; fall back
  // to our refId, which is also what refund-status enquiries use.
  const refundId = refundBody.refundId ? String(refundBody.refundId) : refId;
  payment.refundId = refundId;
  payment.refundStatus = 'initiated';
  payment.refundAmount = amount;
  payment.status = 'refund_initiated';
  await payment.save();

  return { refundId };
};

module.exports = {
  createPaytmPayment,
  paytmCallback,
  paytmStatus,
  refundPaytmPayment,
};
