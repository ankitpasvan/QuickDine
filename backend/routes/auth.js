// Auth routes — thin: URLs + middleware only, logic lives in controllers/authController.js.
const express = require('express');
const { auth } = require('../middleware/auth');
const { register, login, logout, getMe, getSession } = require('../controllers/authController');

const router = express.Router();

// POST /api/auth/register — name, email, password, role (customer | owner).
router.post('/register', register);

// POST /api/auth/login — returns token + user.
router.post('/login', login);

// POST /api/auth/logout — revokes the calling token (auth required).
router.post('/logout', auth, logout);

// GET /api/auth/me — current user (protected).
router.get('/me', auth, getMe);

// GET /api/auth/session — current user + token expiry (for auto-logout).
router.get('/session', auth, getSession);

module.exports = router;
