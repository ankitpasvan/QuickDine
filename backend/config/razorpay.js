// Razorpay configuration + payment signature verification.
// Lazy and crash-proof: the Razorpay SDK is required INSIDE
// getRazorpayClient(), so the server starts fine with no keys set and
// with the SDK not installed. Never put real keys in this file — they
// come only from environment variables (see backend/.env.example).
const crypto = require('crypto');

const getKeyId = () => process.env.RAZORPAY_KEY_ID || '';
const getKeySecret = () => process.env.RAZORPAY_KEY_SECRET || '';

// True only when both a key id and a key secret are present.
const isRazorpayConfigured = () => Boolean(getKeyId() && getKeySecret());

let cachedClient = null;

// Returns a configured Razorpay client, or null when the keys are absent
// OR the `razorpay` package is not installed. Never throws.
const getRazorpayClient = () => {
  if (!isRazorpayConfigured()) return null;
  if (cachedClient) return cachedClient;
  try {
    const Razorpay = require('razorpay');
    cachedClient = new Razorpay({ key_id: getKeyId(), key_secret: getKeySecret() });
    return cachedClient;
  } catch (err) {
    return null;
  }
};

// Verifies a Razorpay checkout signature: HMAC-SHA256 of
// `orderId|paymentId` with the key secret, compared in constant time.
// Pure function — returns false on any malformed input, never throws.
const verifyPaymentSignature = (orderId, paymentId, signature, secret) => {
  try {
    if (
      typeof orderId !== 'string' ||
      typeof paymentId !== 'string' ||
      typeof signature !== 'string' ||
      typeof secret !== 'string' ||
      !orderId ||
      !paymentId ||
      !signature ||
      !secret
    ) {
      return false;
    }
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    const expectedBuf = Buffer.from(expected, 'utf8');
    const signatureBuf = Buffer.from(signature, 'utf8');
    if (expectedBuf.length !== signatureBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, signatureBuf);
  } catch (err) {
    return false;
  }
};

module.exports = {
  isRazorpayConfigured,
  getRazorpayClient,
  getKeyId,
  verifyPaymentSignature,
};
