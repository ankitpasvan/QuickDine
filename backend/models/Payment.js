const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Which gateway this attempt went through. Default 'razorpay' so
    // records created before PhonePe/Paytm existed read correctly.
    gateway: {
      type: String,
      enum: ['razorpay', 'phonepe', 'paytm'],
      default: 'razorpay',
      index: true,
    },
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
      enum: ['UPI', 'Card', 'Cash', 'upi', 'card', 'netbanking', 'wallet', 'emi', 'paylater', 'phonepe', 'paytm'],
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
    // PhonePe identifiers: merchantTransactionId is OUR id sent at create
    // time (unique per attempt, used to look the payment up on callback /
    // status check); phonepeTransactionId is PhonePe's id, set once
    // PhonePe reports it. Sparse so non-PhonePe payments are skipped.
    phonepeMerchantTransactionId: { type: String, trim: true, index: true, sparse: true },
    phonepeTransactionId: { type: String, trim: true, index: true, sparse: true },
    // Paytm identifiers: paytmOrderId is OUR order id sent at initiate
    // time; paytmTransactionId is Paytm's TXNID, set once reported.
    paytmOrderId: { type: String, trim: true, index: true, sparse: true },
    paytmTransactionId: { type: String, trim: true, index: true, sparse: true },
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
