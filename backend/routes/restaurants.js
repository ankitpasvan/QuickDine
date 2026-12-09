// Restaurant + Table routes — thin: URLs + middleware only,
// logic lives in controllers/restaurantController.js.
const express = require('express');
const { auth, authorize } = require('../middleware/auth');
const { uploadImage } = require('../middleware/upload');
const {
  getRestaurants,
  getMyRestaurants,
  getRestaurantById,
  createRestaurant,
  updateRestaurant,
  uploadRestaurantImage,
  deleteRestaurant,
  getRestaurantTables,
  createTable,
} = require('../controllers/restaurantController');

const router = express.Router();

// GET /api/restaurants — public. Only approved by default.
// Query filters: ?cuisine=Indian&location=Delhi&search=spice&priceRange=$$
// Pass ?status=pending (or any status) to list other statuses — owner/admin only.
router.get('/', getRestaurants);

// GET /api/restaurants/owner/mine — owner's own restaurants (any status).
// NOTE: defined before /:id so "mine" is not treated as an id.
router.get('/owner/mine', auth, authorize('owner', 'admin'), getMyRestaurants);

// GET /api/restaurants/:id — public (any status; unapproved ones are visible by direct link).
router.get('/:id', getRestaurantById);

// POST /api/restaurants — owner only. New restaurants start as pending.
router.post('/', auth, authorize('owner', 'admin'), uploadImage, createRestaurant);

// PUT /api/restaurants/:id — owner of that restaurant only (admins may also edit).
router.put('/:id', auth, authorize('owner', 'admin'), uploadImage, updateRestaurant);

// POST /api/restaurants/:id/image — owner only. Upload/replace the restaurant image.
router.post('/:id/image', auth, authorize('owner', 'admin'), uploadImage, uploadRestaurantImage);

// DELETE /api/restaurants/:id — owner of that restaurant only (admins may also delete).
router.delete('/:id', auth, authorize('owner', 'admin'), deleteRestaurant);

// ---- Tables (nested under a restaurant) ----

// GET /api/restaurants/:id/tables — public (cached, 60s).
router.get('/:id/tables', getRestaurantTables);

// POST /api/restaurants/:id/tables — owner of that restaurant only.
router.post('/:id/tables', auth, authorize('owner', 'admin'), createTable);

module.exports = router;
