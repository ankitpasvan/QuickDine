const mongoose = require('mongoose');

const reviewSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: 'Restaurant', required: true },
    // Optional: when given, the review is tied to one specific booking.
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null },
    rating: { type: Number, required: [true, 'Rating is required'], min: 1, max: 5 },
    comment: { type: String, default: '', trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);

// One review per booking: a booking can only be reviewed once.
// (Reviews without a booking ref are not covered by this index.)
reviewSchema.index({ booking: 1 }, { unique: true, partialFilterExpression: { booking: { $type: 'objectId' } } });

// One review per user per restaurant: a user may review a restaurant once.
// Booking-less reviews are still allowed (product decision — see
// reviewController.js); this index only stops the same user reviewing the
// same restaurant twice, with or without a booking.
reviewSchema.index({ user: 1, restaurant: 1 }, { unique: true });

module.exports = mongoose.model('Review', reviewSchema);
