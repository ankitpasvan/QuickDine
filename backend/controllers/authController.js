// Auth controller — register / login / logout / me / session.
// Business logic lives here; routes/auth.js only maps URLs to these functions.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { revokeToken } = require('../utils/tokenDenylist');

// Token lifetime comes from .env (JWT_EXPIRES_IN, default 2h) so the
// frontend can auto-log the user out when the token expires — see
// GET /api/auth/session below. A fixed 7d lifetime is no longer used.
// Each token carries a `jti` so POST /api/auth/logout can revoke exactly
// this token (see utils/tokenDenylist.js).
const signToken = (user) =>
  jwt.sign({ id: user._id, role: user.role, jti: crypto.randomUUID() }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '2h',
  });

// POST /api/auth/register — name, email, password, role (customer | owner).
// Admin accounts are created only via the seed script, never via this endpoint.
const register = async (req, res) => {
  try {
    const { name, email, password, role } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email and password are required' });
    }

    const allowedRole = role === 'owner' ? 'owner' : 'customer';

    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(400).json({ success: false, message: 'Email already registered' });
    }

    const user = await User.create({ name, email: email.toLowerCase(), password, role: allowedRole });
    res.status(201).json({
      success: true,
      token: signToken(user),
      user: user.toPublicJSON(),
    });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (err.code === 11000) {
      return res.status(400).json({ success: false, message: 'Email already registered' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/auth/login — returns token + user.
const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required' });
    }

    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    res.json({ success: true, token: signToken(user), user: user.toPublicJSON() });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/auth/logout — revokes the calling token (auth required).
// The token's jti is denylisted until its expiry, so the token stops
// working immediately even though its signature is still valid.
// Tokens issued before jti existed carry no jti and cannot be revoked
// this way — they simply expire (max 2h by default).
const logout = (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const decoded = token ? jwt.decode(token) : null;
  if (decoded && decoded.jti && decoded.exp) {
    revokeToken(decoded.jti, decoded.exp * 1000);
  }
  res.json({ success: true });
};

// GET /api/auth/me — current user (protected).
const getMe = (req, res) => {
  res.json({ success: true, user: req.user });
};

// GET /api/auth/session — current user + when the current token expires.
// The frontend uses expiresAt to auto-log the user out when the token
// (and therefore the session) ends. `exp` in the JWT payload is in seconds.
const getSession = (req, res) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const decoded = token ? jwt.decode(token) : null;
  const expiresAt = decoded && decoded.exp ? new Date(decoded.exp * 1000).toISOString() : null;
  res.json({ success: true, user: req.user, expiresAt });
};

module.exports = { register, login, logout, getMe, getSession };
