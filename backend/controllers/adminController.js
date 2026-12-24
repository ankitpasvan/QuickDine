// Admin controller.
// Business logic lives here; routes/admin.js only maps URLs to these functions.
// All admin routes require a signed-in admin (enforced in the route file).
const User = require('../models/User');
const Restaurant = require('../models/Restaurant');
const Booking = require('../models/Booking');
const Table = require('../models/Table');
const { invalidateRestaurantCache } = require('../config/redis');
const { sendEmail, isEmailConfigured } = require('../utils/email');

// GET /api/admin/restaurants/pending — restaurants awaiting approval.
const getPendingRestaurants = async (req, res) => {
  try {
    const restaurants = await Restaurant.find({ status: 'pending' })
      .populate('owner', 'name email')
      .sort({ createdAt: -1 });
    res.json({ success: true, count: restaurants.length, restaurants });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// PUT /api/admin/restaurants/:id/approve
const approveRestaurant = async (req, res) => {
  try {
    const restaurant = await Restaurant.findByIdAndUpdate(
      req.params.id,
      { status: 'approved' },
      { new: true }
    );
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }
    await invalidateRestaurantCache(restaurant._id.toString());
    res.json({ success: true, restaurant });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// PUT /api/admin/restaurants/:id/reject
const rejectRestaurant = async (req, res) => {
  try {
    const restaurant = await Restaurant.findByIdAndUpdate(
      req.params.id,
      { status: 'rejected' },
      { new: true }
    );
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }
    await invalidateRestaurantCache(restaurant._id.toString());
    res.json({ success: true, restaurant });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/admin/users — all users, password hashes never returned.
const getUsers = async (req, res) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    res.json({ success: true, count: users.length, users });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/admin/users — create a new admin account (admin-only, enforced
// in routes/admin.js). Password is hashed by the User model; the hash is
// never returned.
const createAdmin = async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res
        .status(400)
        .json({ success: false, message: 'Name, email and password are required' });
    }
    if (password.length < 6) {
      return res
        .status(400)
        .json({ success: false, message: 'Password must be at least 6 characters' });
    }
    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(400).json({ success: false, message: 'Email already registered' });
    }
    const user = await User.create({
      name,
      email: email.toLowerCase(),
      password,
      role: 'admin',
    });
    res.status(201).json({ success: true, user: user.toPublicJSON() });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/admin/bookings — all bookings, populated.
const getBookings = async (req, res) => {
  try {
    const bookings = await Booking.find()
      .populate('user', 'name email')
      .populate('restaurant', 'name location')
      .populate('table', 'tableNumber capacity type')
      .sort({ createdAt: -1 });
    res.json({ success: true, count: bookings.length, bookings });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/admin/stats — counts: users, restaurants, pending, bookings, tables.
const getStats = async (req, res) => {
  try {
    const [users, restaurants, pending, bookings, tables] = await Promise.all([
      User.countDocuments(),
      Restaurant.countDocuments(),
      Restaurant.countDocuments({ status: 'pending' }),
      Booking.countDocuments(),
      Table.countDocuments(),
    ]);
    res.json({ success: true, stats: { users, restaurants, pending, bookings, tables } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/admin/test-email — send a short test email so the admin can
// verify SMTP (backend/.env) without waiting for a real booking. Body
// { to? } defaults to the signed-in admin's email. 503 when SMTP is not
// configured (nothing is sent — never a fake success); 502 when the
// send itself fails.
const sendTestEmail = async (req, res) => {
  try {
    const to = (req.body && req.body.to) || req.user.email;
    if (!isEmailConfigured()) {
      return res.status(503).json({
        success: false,
        message:
          'SMTP is not configured — set SMTP_HOST/SMTP_USER/SMTP_PASS in backend/.env (see PAYMENTS_SETUP.md)',
      });
    }
    const sent = await sendEmail({
      to,
      subject: 'QuickDine — test email',
      text:
        'Hi,\n\n' +
        'This is a test email from QuickDine. If you are reading this, ' +
        'SMTP is configured correctly and booking confirmation emails ' +
        'will be delivered.\n\n' +
        '— Team QuickDine',
      html:
        '<div style="font-family:Arial,Helvetica,sans-serif;color:#111111;">' +
        '<p style="font-size:22px;font-weight:bold;letter-spacing:0.08em;margin:0 0 16px 0;">' +
        'QUICK<span style="color:#c9a227;">DINE</span></p>' +
        '<p style="font-size:15px;line-height:1.6;">Hi,</p>' +
        '<p style="font-size:15px;line-height:1.6;">This is a test email from QuickDine. ' +
        'If you are reading this, SMTP is configured correctly and booking ' +
        'confirmation emails will be delivered.</p>' +
        '<p style="font-size:14px;">— Team QuickDine</p>' +
        '</div>',
    });
    if (!sent) {
      return res
        .status(502)
        .json({ success: false, message: `Test email could not be sent to ${to}` });
    }
    res.json({ success: true, message: `Test email sent to ${to}` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  getPendingRestaurants,
  approveRestaurant,
  rejectRestaurant,
  getUsers,
  createAdmin,
  getBookings,
  getStats,
  sendTestEmail,
};
