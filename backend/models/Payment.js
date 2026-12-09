const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Amount is in RUPEES in this document (Razorpay takes paise:
    // order/refund amounts are amount x 100).
    amount: { type: Number, required: [true, 'Amount is required'], min: 0 },
    method: {
      type: String,
      // OPTIONAL: unknown at order-creation time — Razorpay reports the
      // method only after checkout, so createOrder's Payment.create
      // (no method) must not fail validation. Legacy values kept for
      // old records; Razorpay reports lowercase methods ('upi', 'card',
      // 'netbanking', 'wallet', 'emi', 'paylater') — all accepted.
      enum: ['UPI', 'Card', 'Cash', 'upi', 'card', 'netbanking', 'wallet', 'emi', 'paylater'],
    },
    status: {
      type: String,
      // Existing values preserved: pending, paid, failed, refunded.
      // Razorpay lifecycle values added: created (order created),
      // captured (payment captured), cancelled (closed out without a
      // refund), refund_initiated (refund requested, awaiting webhook).
      enum: ['pending', 'paid', 'failed', 'refunded', 'created', 'captured', 'cancelled', 'refund_initiated'],
      default: 'pending',
    },
    transactionId: { type: String, default: '', trim: true },
    // Razorpay identifiers. razorpayPaymentId has no default so it stays
    // undefined until a real payment exists — that is what makes the
    // sparse index meaningful (docs without a payment are skipped).
    razorpayOrderId: { type: String, default: '', trim: true, index: true },
    razorpayPaymentId: { type: String, trim: true, index: true, sparse: true },
    razorpaySignature: { type: String, default: '', trim: true },
    refundId: { type: String, default: '', trim: true },
    refundStatus: {
      type: String,
      enum: ['none', 'initiated', 'processed', 'failed'],
      default: 'none',
    },
    // Refund amount in RUPEES (same unit as `amount`).
    refundAmount: { type: Number, min: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Payment', paymentSchema);
