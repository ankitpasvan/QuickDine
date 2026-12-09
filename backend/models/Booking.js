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
    status: { type: String, enum: ['confirmed', 'cancelled', 'completed'], default: 'confirmed' },
    specialRequests: { type: String, default: '', trim: true, maxlength: 500 },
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
