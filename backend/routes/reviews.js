// Review routes — thin: URLs + middleware only,
// logic lives in controllers/reviewController.js.
const express = require('express');
const { auth } = require('../middleware/auth');
const {
  createReview,
  getRestaurantReviews,
  getMyReviews,
  deleteReview,
} = require('../controllers/reviewController');

// Nested under /api/restaurants/:id/reviews — needs mergeParams for :id.
const nestedRouter = express.Router({ mergeParams: true });

// POST /api/restaurants/:id/reviews — any authenticated user.
nestedRouter.post('/', auth, createReview);

// GET /api/restaurants/:id/reviews — public.
nestedRouter.get('/', getRestaurantReviews);

// Top-level review routes under /api/reviews.
const router = express.Router();

// GET /api/reviews/my — the signed-in user's own reviews.
router.get('/my', auth, getMyReviews);

// DELETE /api/reviews/:id — the review's author, or an admin.
router.delete('/:id', auth, deleteReview);

module.exports = { nestedRouter, router };
