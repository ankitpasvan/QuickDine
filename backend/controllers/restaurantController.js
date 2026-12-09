// Restaurant + Table controller.
// Business logic lives here; routes/restaurants.js only maps URLs to these functions.
//
// NOTE on caching: restaurant list / detail / tables are cached cache-aside
// (Redis, 60s TTL, fail-open). Slot availability is NEVER cached — the
// double-booking check in bookingController.js always reads MongoDB live.
// Writes below invalidate the affected cache keys.
const jwt = require('jsonwebtoken');
const Restaurant = require('../models/Restaurant');
const User = require('../models/User');
const Table = require('../models/Table');
const Booking = require('../models/Booking');
const MenuItem = require('../models/MenuItem');
const Review = require('../models/Review');
const Waitlist = require('../models/Waitlist');
const Payment = require('../models/Payment');
const Notification = require('../models/Notification');
const { isTokenRevoked } = require('../utils/tokenDenylist');
const { saveImage } = require('../utils/imageUpload');
const {
  getCache,
  setCache,
  invalidateRestaurantCache,
  listKey,
  detailKey,
  tablesKey,
} = require('../config/redis');

// Resolve a restaurant by Mongo _id OR by slug (e.g. "kuro-omakase").
// Returns the Mongoose query so callers may chain .populate().
// Only getRestaurantById did this before; every other :id endpoint used
// findById directly, so a slug URL 500'd with a Mongoose CastError —
// found live 2026-12-10: opening /restaurant/kuro-omakase showed
// "Cast to ObjectId failed..." because the tables endpoint crashed and
// the detail page loads restaurant + tables together.
const findRestaurantByIdOrSlug = (id) => {
  const mongoose = require('mongoose');
  return mongoose.Types.ObjectId.isValid(id)
    ? Restaurant.findById(id)
    : Restaurant.findOne({ slug: String(id).toLowerCase() });
};

// GET /api/restaurants — public. Only approved by default.
// Query filters: ?cuisine=Indian&location=Delhi&search=spice&priceRange=$$
// Pass ?status=pending (or any status) to list other statuses — owner/admin only.
// Availability filter: ?date=YYYY-MM-DD&guests=N returns only restaurants
// with at least one table of capacity >= guests that has no (confirmed)
// booking on that date. date/guests listings are never served from cache.
const getRestaurants = async (req, res) => {
  try {
    const { cuisine, location, search, priceRange, status, date, guests } = req.query;
    const filter = {};

    if (status) {
      // Listing non-approved restaurants is restricted to signed-in owners
      // and admins: the JWT must verify AND the role must come from the DB.
      // A bare "Bearer " header (or any unverified token) is not enough.
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : null;
      if (!token) {
        return res.status(401).json({ success: false, message: 'Sign in to list restaurants by status' });
      }
      let decoded;
      try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
      } catch (err) {
        return res.status(401).json({ success: false, message: 'Invalid or expired token' });
      }
      // A logged-out (revoked) token must not list by status either.
      if (decoded.jti && isTokenRevoked(decoded.jti)) {
        return res.status(401).json({ success: false, message: 'Invalid or expired token' });
      }
      const user = await User.findById(decoded.id).select('-password');
      if (!user) {
        return res.status(401).json({ success: false, message: 'User not found' });
      }
      if (user.role !== 'owner' && user.role !== 'admin') {
        return res.status(403).json({ success: false, message: 'Forbidden — owner or admin only' });
      }
      filter.status = status;
      // Owners see only their own restaurants; admins see all.
      if (user.role === 'owner') {
        filter.owner = user._id;
      }
    } else {
      filter.status = 'approved';
    }

    if (cuisine) filter.cuisine = new RegExp(cuisine, 'i');
    if (location) filter.location = new RegExp(location, 'i');
    if (priceRange) filter.priceRange = priceRange;
    if (search) {
      filter.$or = [
        { name: new RegExp(search, 'i') },
        { cuisine: new RegExp(search, 'i') },
        { location: new RegExp(search, 'i') },
      ];
    }

    // Availability filter (?date=YYYY-MM-DD&guests=N): keep only restaurants
    // with at least one table of capacity >= guests (when guests is given)
    // that has NO confirmed booking on that date (any slot). Booking dates
    // are stored at local midnight (see bookingController startOfDay), so
    // the requested date is normalised the same way before comparing.
    let availabilityDate = null;
    let minGuests = null;
    if (date !== undefined || guests !== undefined) {
      if (date !== undefined) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
        if (!m) {
          return res.status(400).json({ success: false, message: 'Invalid date format (expected YYYY-MM-DD)' });
        }
        const parsed = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
        if (
          parsed.getFullYear() !== Number(m[1]) ||
          parsed.getMonth() !== Number(m[2]) - 1 ||
          parsed.getDate() !== Number(m[3])
        ) {
          return res.status(400).json({ success: false, message: 'Invalid date' });
        }
        availabilityDate = parsed;
        availabilityDate.setHours(0, 0, 0, 0);
      }
      if (guests !== undefined) {
        minGuests = Number(guests);
        if (!Number.isInteger(minGuests) || minGuests < 1) {
          return res.status(400).json({ success: false, message: 'Guests must be a positive whole number' });
        }
      }
      const tables = await Table.find({ capacity: { $gte: minGuests || 1 } }).select('_id restaurant');
      const tablesByRestaurant = new Map();
      for (const t of tables) {
        const key = t.restaurant.toString();
        if (!tablesByRestaurant.has(key)) tablesByRestaurant.set(key, []);
        tablesByRestaurant.get(key).push(t._id.toString());
      }
      let bookedTableIds = new Set();
      if (availabilityDate) {
        const booked = await Booking.find({
          date: availabilityDate,
          status: 'confirmed',
        }).select('table');
        bookedTableIds = new Set(booked.map((b) => b.table.toString()));
      }
      const availableIds = [];
      for (const [restaurantId, tableIds] of tablesByRestaurant) {
        if (tableIds.some((id) => !bookedTableIds.has(id))) availableIds.push(restaurantId);
      }
      filter._id = { $in: availableIds };
    }

    // Public (approved-only) listings are cached; status-filtered listings
    // (owner/admin views) and date/guests-filtered listings always read
    // live from MongoDB — availability must never come from a stale cache.
    const cacheable = !status && date === undefined && guests === undefined;
    const key = cacheable ? listKey({ cuisine, location, search, priceRange }) : null;
    if (cacheable) {
      const cached = await getCache(key);
      if (cached) return res.json(cached);
    }

    const restaurants = await Restaurant.find(filter)
      .populate('owner', 'name email')
      .sort({ rating: -1, createdAt: -1 });
    const payload = { success: true, count: restaurants.length, restaurants };
    if (cacheable) await setCache(key, payload);
    res.json(payload);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/restaurants/owner/mine — owner's own restaurants (any status).
const getMyRestaurants = async (req, res) => {
  try {
    const restaurants = await Restaurant.find({ owner: req.user._id }).sort({ createdAt: -1 });
    res.json({ success: true, count: restaurants.length, restaurants });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/restaurants/:id — public (any status; unapproved ones are visible by direct link).
// Accepts a Mongo _id or a slug (e.g. /api/restaurants/l-artiste).
const getRestaurantById = async (req, res) => {
  try {
    const key = detailKey(req.params.id);
    const cached = await getCache(key);
    if (cached) return res.json(cached);
    const restaurant = await findRestaurantByIdOrSlug(req.params.id).populate('owner', 'name email');
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }
    const payload = { success: true, restaurant };
    await setCache(key, payload);
    res.json(payload);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/restaurants — owner only. New restaurants start as pending.
// Accepts JSON { ..., image: "<url>" } or multipart form-data with an
// `image` file field (Multer; Cloudinary when configured, else /uploads).
const createRestaurant = async (req, res) => {
  try {
    const { name, description, cuisine, location, address, priceRange, chef, slug, totalSeats } = req.body;
    let { image } = req.body;
    if (!name || !cuisine || !location) {
      return res.status(400).json({ success: false, message: 'Name, cuisine and location are required' });
    }
    if (req.file) {
      const saved = await saveImage(req.file, req);
      if (saved) image = saved.url;
    }
    // rating / reviewCount / featured / exclusive are NEVER accepted from
    // the request body: they are server-controlled (schema defaults are
    // rating 0, reviewCount 0, featured false, exclusive false; rating is
    // recomputed from reviews, featured/exclusive are admin-only data).
    // Only an admin-side seed or admin action sets them.
    const restaurant = await Restaurant.create({
      name,
      description,
      cuisine,
      location,
      address,
      priceRange,
      image,
      chef,
      slug: slug ? slug.toLowerCase() : undefined,
      totalSeats,
      owner: req.user._id,
      status: 'pending',
    });
    await invalidateRestaurantCache();
    res.status(201).json({ success: true, restaurant });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (err.code === 11000) {
      return res.status(400).json({ success: false, message: 'A restaurant with that slug already exists' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

// PUT /api/restaurants/:id — owner of that restaurant only (admins may also edit).
const updateRestaurant = async (req, res) => {
  try {
    const restaurant = await findRestaurantByIdOrSlug(req.params.id);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }
    if (req.user.role !== 'admin' && restaurant.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'You can only edit your own restaurant' });
    }
    // Only these fields may be changed by the caller. rating / reviewCount
    // are recomputed from reviews server-side, and featured / exclusive are
    // admin-controlled — none of the four is ever taken from the request body.
    const updatable = ['name', 'description', 'cuisine', 'location', 'address', 'priceRange', 'image', 'chef', 'slug', 'totalSeats'];
    updatable.forEach((field) => {
      if (req.body[field] !== undefined) restaurant[field] = req.body[field];
    });
    if (req.file) {
      const saved = await saveImage(req.file, req);
      if (saved) restaurant.image = saved.url;
    }
    await restaurant.save();
    await invalidateRestaurantCache(restaurant._id.toString());
    res.json({ success: true, restaurant });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (err.code === 11000) {
      return res.status(400).json({ success: false, message: 'A restaurant with that slug already exists' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/restaurants/:id/image — owner only. Upload/replace the restaurant image.
// multipart form-data, single `image` file (images only, max UPLOAD_MAX_MB).
const uploadRestaurantImage = async (req, res) => {
  try {
    const restaurant = await findRestaurantByIdOrSlug(req.params.id);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }
    if (req.user.role !== 'admin' && restaurant.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'You can only edit your own restaurant' });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No image file provided (field name: image)' });
    }
    const saved = await saveImage(req.file, req);
    if (!saved) {
      return res.status(500).json({ success: false, message: 'Image upload failed' });
    }
    restaurant.image = saved.url;
    await restaurant.save();
    await invalidateRestaurantCache(restaurant._id.toString());
    res.json({ success: true, restaurant, imageUrl: saved.url, provider: saved.provider });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// DELETE /api/restaurants/:id — owner of that restaurant only (admins may also delete).
const deleteRestaurant = async (req, res) => {
  try {
    const restaurant = await findRestaurantByIdOrSlug(req.params.id);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }
    if (req.user.role !== 'admin' && restaurant.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'You can only delete your own restaurant' });
    }
    // Cascade: nothing that references this restaurant may survive it.
    // Payments / Notifications reference the restaurant only via their
    // booking, so collect the booking ids first, then delete by them.
    const bookingIds = (await Booking.find({ restaurant: restaurant._id }).select('_id')).map((b) => b._id);
    await Booking.deleteMany({ restaurant: restaurant._id });
    await MenuItem.deleteMany({ restaurant: restaurant._id });
    await Review.deleteMany({ restaurant: restaurant._id });
    await Waitlist.deleteMany({ restaurant: restaurant._id });
    await Payment.deleteMany({ booking: { $in: bookingIds } });
    await Notification.deleteMany({ booking: { $in: bookingIds } });
    await Table.deleteMany({ restaurant: restaurant._id });
    await restaurant.deleteOne();
    await invalidateRestaurantCache(restaurant._id.toString());
    res.json({ success: true, message: 'Restaurant and its tables, bookings, menu items, reviews, waitlist entries, payments and notifications deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/restaurants/:id/tables — public (cached, 60s).
const getRestaurantTables = async (req, res) => {
  try {
    const key = tablesKey(req.params.id);
    const cached = await getCache(key);
    if (cached) return res.json(cached);
    const restaurant = await findRestaurantByIdOrSlug(req.params.id);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }
    const tables = await Table.find({ restaurant: restaurant._id }).sort({ tableNumber: 1 });
    const payload = { success: true, count: tables.length, tables };
    await setCache(key, payload);
    res.json(payload);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/restaurants/:id/tables — owner of that restaurant only.
const createTable = async (req, res) => {
  try {
    const restaurant = await findRestaurantByIdOrSlug(req.params.id);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }
    if (req.user.role !== 'admin' && restaurant.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'You can only add tables to your own restaurant' });
    }
    const { tableNumber, capacity, type, status } = req.body;
    if (!tableNumber || !capacity) {
      return res.status(400).json({ success: false, message: 'tableNumber and capacity are required' });
    }
    const table = await Table.create({ restaurant: restaurant._id, tableNumber, capacity, type, status });
    await invalidateRestaurantCache(restaurant._id.toString());
    res.status(201).json({ success: true, table });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({ success: false, message: 'A table with that number already exists for this restaurant' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  findRestaurantByIdOrSlug,
  getRestaurants,
  getMyRestaurants,
  getRestaurantById,
  createRestaurant,
  updateRestaurant,
  uploadRestaurantImage,
  deleteRestaurant,
  getRestaurantTables,
  createTable,
};
