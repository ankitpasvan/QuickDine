// Notification routes — thin: URLs + middleware only,
// logic lives in controllers/notificationController.js.
const express = require('express');
const { auth } = require('../middleware/auth');
const {
  getMyNotifications,
  markRead,
  markAllRead,
} = require('../controllers/notificationController');

const router = express.Router();

// GET /api/notifications/my — the signed-in user's notifications.
router.get('/my', auth, getMyNotifications);

// PUT /api/notifications/read-all — mark all of the user's notifications read.
// NOTE: defined before /:id/read so "read-all" is not treated as an id.
router.put('/read-all', auth, markAllRead);

// PUT /api/notifications/:id/read — mark one notification read (own only).
router.put('/:id/read', auth, markRead);

module.exports = router;
