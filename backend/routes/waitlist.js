// Waitlist routes — thin: URLs + middleware only,
// logic lives in controllers/waitlistController.js.
const express = require('express');
const { auth, authorize } = require('../middleware/auth');
const {
  joinWaitlist,
  getMyWaitlist,
  getRestaurantWaitlist,
  cancelWaitlist,
} = require('../controllers/waitlistController');

const router = express.Router();

// POST /api/waitlist — any authenticated user joins the waitlist.
router.post('/', auth, joinWaitlist);

// GET /api/waitlist/my — the signed-in user's waitlist entries.
router.get('/my', auth, getMyWaitlist);

// GET /api/waitlist/restaurant/:id — owner of that restaurant (or admin).
router.get('/restaurant/:id', auth, authorize('owner', 'admin'), getRestaurantWaitlist);

// PUT /api/waitlist/:id/cancel — the entry's user, the restaurant's owner, or admin.
router.put('/:id/cancel', auth, cancelWaitlist);

module.exports = router;
