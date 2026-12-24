// Admin routes — thin: URLs + middleware only,
// logic lives in controllers/adminController.js.
const express = require('express');
const { auth, authorize } = require('../middleware/auth');
const {
  getPendingRestaurants,
  approveRestaurant,
  rejectRestaurant,
  getUsers,
  createAdmin,
  getBookings,
  getStats,
  sendTestEmail,
} = require('../controllers/adminController');

const router = express.Router();

// All admin routes require a signed-in admin.
router.use(auth, authorize('admin'));

// GET /api/admin/restaurants/pending — restaurants awaiting approval.
router.get('/restaurants/pending', getPendingRestaurants);

// PUT /api/admin/restaurants/:id/approve
router.put('/restaurants/:id/approve', approveRestaurant);

// PUT /api/admin/restaurants/:id/reject
router.put('/restaurants/:id/reject', rejectRestaurant);

// GET /api/admin/users — all users, password hashes never returned.
router.get('/users', getUsers);

// POST /api/admin/users — create a new admin account (admin-only).
router.post('/users', createAdmin);

// GET /api/admin/bookings — all bookings, populated.
router.get('/bookings', getBookings);

// GET /api/admin/stats — counts: users, restaurants, pending, bookings, tables.
router.get('/stats', getStats);

// POST /api/admin/test-email — send a test email to verify SMTP setup
// (admin-only via the router middleware above; 503 until SMTP is set).
router.post('/test-email', sendTestEmail);

module.exports = router;
