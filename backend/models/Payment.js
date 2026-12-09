const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
  {
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
    },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },

    amount: { type: Number, required: [true, "Amount is required"], min: 0 },
    method: {
      type: String,

      enum: [
        "UPI",
        "Card",
        "Cash",
        "upi",
        "card",
        "netbanking",
        "wallet",
        "emi",
        "paylater",
      ],
    },
    status: {
      type: String,

      enum: [
        "pending",
        "paid",
        "failed",
        "refunded",
        "created",
        "captured",
        "cancelled",
        "refund_initiated",
      ],
      default: "pending",
    },
    transactionId: { type: String, default: "", trim: true },

    razorpayOrderId: { type: String, default: "", trim: true, index: true },
    razorpayPaymentId: { type: String, trim: true, index: true, sparse: true },
    razorpaySignature: { type: String, default: "", trim: true },
    refundId: { type: String, default: "", trim: true },
    refundStatus: {
      type: String,
      enum: ["none", "initiated", "processed", "failed"],
      default: "none",
    },
    // Refund amount in RUPEES (same unit as `amount`).
    refundAmount: { type: Number, min: 0 },
  },
  { timestamps: true },
);

module.exports = mongoose.model("Payment", paymentSchema);
