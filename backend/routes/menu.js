// Menu routes — thin: URLs + middleware only,
// logic lives in controllers/menuController.js.
const express = require('express');
const { auth, authorize } = require('../middleware/auth');
const {
  getMenu,
  createMenuItem,
  updateMenuItem,
  deleteMenuItem,
} = require('../controllers/menuController');

// Nested under /api/restaurants/:id/menu — needs mergeParams for :id.
const nestedRouter = express.Router({ mergeParams: true });

// GET /api/restaurants/:id/menu — public.
nestedRouter.get('/', getMenu);

// POST /api/restaurants/:id/menu — owner of that restaurant (or admin).
nestedRouter.post('/', auth, authorize('owner', 'admin'), createMenuItem);

// Top-level menu routes under /api/menu.
const router = express.Router();

// PUT /api/menu/:id — owner of the item's restaurant (or admin).
router.put('/:id', auth, authorize('owner', 'admin'), updateMenuItem);

// DELETE /api/menu/:id — owner of the item's restaurant (or admin).
router.delete('/:id', auth, authorize('owner', 'admin'), deleteMenuItem);

module.exports = { nestedRouter, router };
