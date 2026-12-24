require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const path = require('path');
const multer = require('multer');
const connectDB = require('./config/db');
const { initRedis, isRedisReady } = require('./config/redis');

const authRoutes = require('./routes/auth');
const { sweepExpiredPendingBookings } = require('./controllers/bookingController');
const restaurantRoutes = require('./routes/restaurants');
const bookingRoutes = require('./routes/bookings');
const adminRoutes = require('./routes/admin');
const reviewRoutes = require('./routes/reviews');
const menuRoutes = require('./routes/menu');
const paymentRoutes = require('./routes/payments');
const waitlistRoutes = require('./routes/waitlist');
const notificationRoutes = require('./routes/notifications');

const app = express();
const PORT = process.env.PORT || 5000;

// Security headers.
app.use(helmet());

// CORS allowlist from env (comma-separated). Default is the local Vite
// dev frontend; production sets CORS_ORIGIN to the deployed frontend
// origin(s). Requests with no Origin (curl, server-to-server) are allowed.
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error(`CORS: origin ${origin} is not allowed`));
    },
  })
);

// Razorpay webhook needs the RAW body to verify its X-Razorpay-Signature
// header (HMAC-SHA256 over the exact bytes Razorpay sent). Mount
// express.raw() for this path BEFORE the global express.json() parser:
// body-parser skips re-parsing when req._body is already set, so the
// webhook handler receives req.body as a Buffer.
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));

// Keep JSON bodies small — the API takes no large payloads (images go
// through Multer, not JSON).
app.use(express.json({ limit: '100kb' }));

// PhonePe / Paytm callbacks arrive as application/x-www-form-urlencoded
// POSTs (the gateway posts the result back). Parse those too — the
// Razorpay webhook above is unaffected (raw parser already claimed
// application/json for that path).
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

// Rate limiting: a generous general limiter, plus a stricter one on
// /api/auth/* (login/register) to slow credential stuffing. Limits are
// per IP per 15 minutes; a 429 tells the client to back off.
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests — please try again later' },
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many login/register attempts — please try again later' },
});
app.use(generalLimiter);
app.use('/api/auth', authLimiter);

// Locally stored restaurant images (Cloudinary fallback) are served here.
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Health endpoints.
app.get('/', (req, res) => {
  res.json({ success: true, message: 'QuickDine API is running', status: 'ok' });
});
app.get('/api/health', (req, res) => {
  const mongoStates = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  const mongoState = mongoStates[mongoose.connection.readyState] || 'unknown';
  res.json({
    success: true,
    status: 'ok',
    mongo: mongoState,
    redis: isRedisReady() ? 'connected' : process.env.REDIS_URL ? 'unavailable' : 'not configured',
  });
});

// API routes.
app.use('/api/auth', authRoutes);
app.use('/api/restaurants', restaurantRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/admin', adminRoutes);
// Reviews & menu are nested under /api/restaurants (mergeParams routers)
// and also have top-level routes under /api/reviews and /api/menu.
app.use('/api/restaurants/:id/reviews', reviewRoutes.nestedRouter);
app.use('/api/reviews', reviewRoutes.router);
app.use('/api/restaurants/:id/menu', menuRoutes.nestedRouter);
app.use('/api/menu', menuRoutes.router);
app.use('/api/payments', paymentRoutes);
app.use('/api/waitlist', waitlistRoutes);
app.use('/api/notifications', notificationRoutes);

// 404 for unknown API routes.
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: 'API route not found' });
});

// Central error handler.
app.use((err, req, res, next) => {
  // Multer upload errors (e.g. file too large) are client errors, not 500s.
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `Image is too large (max ${process.env.UPLOAD_MAX_MB || 5} MB)`
        : err.message;
    return res.status(400).json({ success: false, message });
  }
  if (err && err.message && err.message.startsWith('Only image files')) {
    return res.status(400).json({ success: false, message: err.message });
  }
  // Mongoose validation failures are client errors, not 500s.
  if (err && err.name === 'ValidationError') {
    return res.status(400).json({ success: false, message: err.message });
  }
  // Duplicate key (e.g. duplicate slug / email) is a client error.
  if (err && err.code === 11000) {
    const field = err.keyValue ? Object.keys(err.keyValue).join(', ') : 'field';
    return res.status(400).json({ success: false, message: `Duplicate value for ${field}` });
  }
  console.error(err.stack || err.message);
  const status = err.status || 500;
  res.status(status).json({ success: false, message: err.message || 'Internal server error' });
});

const start = async () => {
  // Redis is optional and fail-open: initRedis() never throws and never
  // blocks startup — the app runs uncached if Redis is down or unset.
  initRedis();
  await connectDB();
  app.listen(PORT, () => {
    console.log(`QuickDine API running on port ${PORT}`);
    // Expire unpaid pending_payment bookings every 5 minutes. Started
    // here (inside the listen callback) so requiring server.js in tests
    // does not start the sweeper as a side effect. .unref() so the
    // timer alone never keeps the process alive. The typeof guard is
    // for safety only — bookingController is expected to export
    // sweepExpiredPendingBookings.
    if (typeof sweepExpiredPendingBookings === 'function') {
      setInterval(() => {
        Promise.resolve(sweepExpiredPendingBookings()).catch((err) =>
          console.error('Expired-booking sweep failed:', err.message)
        );
      }, 5 * 60 * 1000).unref();
    } else {
      console.warn('sweepExpiredPendingBookings is not exported by bookingController — expired pending bookings will not be swept');
    }
  });
};

start();

module.exports = app;
