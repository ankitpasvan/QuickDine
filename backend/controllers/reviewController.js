// Review controller — reviews & ratings.
// Business logic lives here; routes/reviews.js only maps URLs to these functions.
const Review = require('../models/Review');
const Restaurant = require('../models/Restaurant');
const Booking = require('../models/Booking');
const { createNotification } = require('../utils/notify');
const { findRestaurantByIdOrSlug } = require('./restaurantController');

// Recompute a restaurant's average rating from its reviews (1 decimal,
// 0 when it has no reviews) and store it on the Restaurant document.
const recomputeRestaurantRating = async (restaurantId) => {
  const result = await Review.aggregate([
    { $match: { restaurant: restaurantId } },
    { $group: { _id: null, avg: { $avg: '$rating' } } },
  ]);
  const rating = result.length ? Math.round(result[0].avg * 10) / 10 : 0;
  await Restaurant.findByIdAndUpdate(restaurantId, { rating });
  return rating;
};

// POST /api/restaurants/:id/reviews — any authenticated user.
// Body: { rating (1-5, required), comment?, bookingId? }.
// With bookingId: only the booking's customer may review it, once.
// PRODUCT DECISION (kept deliberately): booking-less reviews are allowed —
// a user may review a restaurant without a booking. The seed sample
// reviews and the restaurant detail page depend on this. What is enforced
// instead is one review per user per restaurant (unique index on
// { user, restaurant } in models/Review.js), plus one review per booking
// when bookingId is supplied.
const createReview = async (req, res) => {
  // Declared BEFORE try: the catch block below references bookingId to
  // distinguish the two duplicate-key cases, and a const declared inside
  // try is not visible in catch (that scoping mistake crashed the server
  // with ReferenceError on duplicate reviews — fixed 2026-12-10).
  const restaurantId = req.params.id;
  const { rating, comment, bookingId } = req.body;
  try {

    if (rating === undefined || rating === null) {
      return res.status(400).json({ success: false, message: 'Rating is required' });
    }
    if (!Number.isInteger(Number(rating)) || Number(rating) < 1 || Number(rating) > 5) {
      return res.status(400).json({ success: false, message: 'Rating must be a whole number from 1 to 5' });
    }

    const restaurant = await findRestaurantByIdOrSlug(restaurantId);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }

    let booking = null;
    if (bookingId) {
      booking = await Booking.findById(bookingId);
      if (!booking) {
        return res.status(404).json({ success: false, message: 'Booking not found' });
      }
      if (booking.restaurant.toString() !== restaurant._id.toString()) {
        return res.status(400).json({ success: false, message: 'Booking is for a different restaurant' });
      }
      if (booking.user.toString() !== req.user._id.toString()) {
        return res
          .status(403)
          .json({ success: false, message: 'Only the customer who made the booking can review it' });
      }
      const existing = await Review.findOne({ booking: bookingId });
      if (existing) {
        return res.status(400).json({ success: false, message: 'This booking has already been reviewed' });
      }
    }

    const review = await Review.create({
      user: req.user._id,
      restaurant: restaurant._id,
      booking: booking ? booking._id : null,
      rating: Number(rating),
      comment: comment || '',
    });
    const newRating = await recomputeRestaurantRating(restaurant._id);

    // Notify the restaurant owner about the new review.
    await createNotification(
      restaurant.owner,
      'review',
      `${req.user.name} left a ${rating}-star review on ${restaurant.name}.`,
      booking ? booking._id : null
    );

    const populated = await review.populate([
      { path: 'user', select: 'name' },
      { path: 'restaurant', select: 'name' },
    ]);
    res.status(201).json({ success: true, review: populated, restaurantRating: newRating });
  } catch (err) {
    if (err.code === 11000) {
      // Duplicate key: either the per-booking index (bookingId supplied)
      // or the per-user-per-restaurant index (booking-less review).
      if (bookingId) {
        return res.status(400).json({ success: false, message: 'This booking has already been reviewed' });
      }
      return res.status(400).json({ success: false, message: 'You have already reviewed this restaurant' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/restaurants/:id/reviews — public, newest first.
const getRestaurantReviews = async (req, res) => {
  try {
    const restaurant = await findRestaurantByIdOrSlug(req.params.id);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }
    const reviews = await Review.find({ restaurant: restaurant._id })
      .populate('user', 'name')
      .sort({ createdAt: -1 });
    res.json({ success: true, count: reviews.length, reviews });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/reviews/my — the signed-in user's own reviews.
const getMyReviews = async (req, res) => {
  try {
    const reviews = await Review.find({ user: req.user._id })
      .populate('restaurant', 'name location image')
      .populate('booking', 'date timeSlot')
      .sort({ createdAt: -1 });
    res.json({ success: true, count: reviews.length, reviews });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// DELETE /api/reviews/:id — the review's author, or an admin.
const deleteReview = async (req, res) => {
  try {
    const review = await Review.findById(req.params.id);
    if (!review) {
      return res.status(404).json({ success: false, message: 'Review not found' });
    }
    const isAuthor = review.user.toString() === req.user._id.toString();
    if (!isAuthor && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'You can only delete your own review' });
    }
    const restaurantId = review.restaurant;
    await review.deleteOne();
    const newRating = await recomputeRestaurantRating(restaurantId);
    res.json({ success: true, message: 'Review deleted', restaurantRating: newRating });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = { createReview, getRestaurantReviews, getMyReviews, deleteReview };
