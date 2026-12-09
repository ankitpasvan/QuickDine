const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { isTokenRevoked } = require('../utils/tokenDenylist');

// Verify JWT from `Authorization: Bearer <token>` and attach req.user.
const auth = async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authorized — no token provided' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    // Revoked (logged-out) tokens are rejected even though their
    // signature is still valid. Tokens issued before jti existed have
    // no jti and are unaffected — they simply expire.
    if (decoded.jti && isTokenRevoked(decoded.jti)) {
      return res.status(401).json({ success: false, message: 'Not authorized — token has been revoked' });
    }
    const user = await User.findById(decoded.id).select('-password');
    if (!user) {
      return res.status(401).json({ success: false, message: 'Not authorized — user not found' });
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Not authorized — invalid or expired token' });
  }
};

// Allow only the given roles (use after `auth`).
const authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res
      .status(403)
      .json({ success: false, message: `Forbidden — requires role: ${roles.join(' or ')}` });
  }
  next();
};

module.exports = { auth, authorize };
