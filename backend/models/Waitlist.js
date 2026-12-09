const mongoose = require('mongoose');

const waitlistSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: 'Restaurant', required: true },
    date: { type: Date, required: [true, 'Date is required'] },
    timeSlot: { type: String, required: [true, 'Time slot is required'], trim: true },
    guests: { type: Number, required: [true, 'Guest count is required'], min: 1 },
    status: {
      type: String,
      enum: ['waiting', 'promoted', 'cancelled'],
      default: 'waiting',
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Waitlist', waitlistSchema);
