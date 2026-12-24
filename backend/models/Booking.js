const mongoose = require('mongoose');

const bookingSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: 'Restaurant', required: true },
    table: { type: mongoose.Schema.Types.ObjectId, ref: 'Table', required: true },
    date: { type: Date, required: [true, 'Booking date is required'] },
    timeSlot: { type: String, required: [true, 'Time slot is required'], trim: true },
    startTime: { type: String, default: '', trim: true },
    endTime: { type: String, default: '', trim: true },
    guests: { type: Number, required: [true, 'Guest count is required'], min: 1 },
    status: {
      type: String,
      enum: ['confirmed', 'cancelled', 'completed', 'pending_payment'],
      default: 'confirmed',
    },
    specialRequests: { type: String, default: '', trim: true, maxlength: 500 },
    // Razorpay pricing (server-side only — never from the frontend):
    // totalAmount = guests x BOOKING_FEE_PER_GUEST (rupees), currency INR.
    // Set at creation; the Razorpay order amount is totalAmount x 100 (paise).
    totalAmount: { type: Number, min: 0 },
    currency: { type: String, default: 'INR', trim: true },
    // Deadline for completing payment; a pending_payment booking past this
    // time is cancelled by the sweeper (status 'cancelled', not 'expired').
    paymentExpiresAt: { type: Date },
    paymentStatus: {
      type: String,
      enum: ['unpaid', 'paid', 'refunded', 'failed'],
      default: 'unpaid',
    },
    // Email idempotency stamps (utils/bookingEmail.js): set atomically
    // when the HTML confirmation / cancellation email is claimed, so
    // duplicate verify/webhook deliveries can never send it twice.
    // Null = not sent yet.
    confirmationEmailSentAt: { type: Date, default: null },
    cancellationEmailSentAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Guard against double-booking the same table for the same date + time slot
// (the route also checks this explicitly and returns a clear 400).
bookingSchema.index(
  { table: 1, date: 1, timeSlot: 1 },
  { unique: true, partialFilterExpression: { status: 'confirmed' } }
);

module.exports = mongoose.model('Booking', bookingSchema);
