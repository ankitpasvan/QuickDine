// Booking routes — thin: URLs + middleware only,
// logic lives in controllers/bookingController.js.
const express = require('express');
const { auth, authorize } = require('../middleware/auth');
const {
  createBooking,
  getMyBookings,
  getOwnerBookings,
  cancelBooking,
  updateBookingStatus,
} = require('../controllers/bookingController');

const router = express.Router();

// POST /api/bookings — customer (any authenticated user). Rejects double-booking.
router.post('/', auth, createBooking);

// GET /api/bookings/my — the signed-in customer's bookings, populated.
router.get('/my', auth, getMyBookings);

// GET /api/bookings/owner — bookings for the signed-in owner's restaurants.
router.get('/owner', auth, authorize('owner', 'admin'), getOwnerBookings);

// PUT /api/bookings/:id/cancel — the booking's customer, or the restaurant's owner.
router.put('/:id/cancel', auth, cancelBooking);

// PUT /api/bookings/:id/status — restaurant owner sets confirmed/completed/cancelled.
router.put('/:id/status', auth, authorize('owner', 'admin'), updateBookingStatus);

module.exports = router;
