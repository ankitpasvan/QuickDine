// Booking controller.
// Business logic lives here; routes/bookings.js only maps URLs to these functions.
const Booking = require('../models/Booking');
const Restaurant = require('../models/Restaurant');
const Table = require('../models/Table');
const Payment = require('../models/Payment');
const Waitlist = require('../models/Waitlist');
const { createNotification } = require('../utils/notify');

// Side effects of a booking becoming cancelled (shared by cancelBooking and
// updateBookingStatus so a cancellation never skips them):
//  1. Any paid (mock) payment for the booking is marked refunded.
//  2. The earliest still-waiting waitlist entry for the same restaurant /
//     date / time slot is promoted and that user is notified.
// Call only on a real confirmed -> cancelled transition.
const handleCancellation = async (booking) => {
  await Payment.updateMany({ booking: booking._id, status: 'paid' }, { status: 'refunded' });

  const next = await Waitlist.findOne({
    restaurant: booking.restaurant,
    date: booking.date,
    timeSlot: booking.timeSlot,
    status: 'waiting',
  }).sort({ createdAt: 1 });
  if (next) {
    next.status = 'promoted';
    await next.save();
    const restaurant = await Restaurant.findById(booking.restaurant).select('name');
    await createNotification(
      next.user,
      'waitlist_promoted',
      `Good news — a table opened up at ${restaurant ? restaurant.name : 'the restaurant'} for ${
        booking.date.toISOString().slice(0, 10)
      } (${booking.timeSlot}). You have been moved off the waitlist; book it before it goes.`,
      booking._id
    );
  }
};

// Normalise a date to midnight so same-day bookings compare equal regardless of time.
const startOfDay = (value) => {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
};

// POST /api/bookings — customer (any authenticated user). Rejects double-booking.
const createBooking = async (req, res) => {
  try {
    const { restaurantId, tableId, date, timeSlot, startTime, endTime, guests, specialRequests } = req.body;
    if (!restaurantId || !tableId || !date || !timeSlot || !guests) {
      return res
        .status(400)
        .json({ success: false, message: 'restaurantId, tableId, date, timeSlot and guests are required' });
    }

    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) {
      return res.status(404).json({ success: false, message: 'Restaurant not found' });
    }
    if (restaurant.status !== 'approved') {
      return res.status(400).json({ success: false, message: 'Restaurant is not approved for bookings yet' });
    }

    const table = await Table.findById(tableId);
    if (!table || table.restaurant.toString() !== restaurantId) {
      return res.status(404).json({ success: false, message: 'Table not found for this restaurant' });
    }
    if (table.status !== 'available') {
      return res.status(400).json({ success: false, message: 'Table is not available' });
    }
    if (guests > table.capacity) {
      return res
        .status(400)
        .json({ success: false, message: `Guest count (${guests}) exceeds table capacity (${table.capacity})` });
    }

    const bookingDate = startOfDay(date);
    if (Number.isNaN(bookingDate.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid date' });
    }

    // Double-booking check: same table + same date + same time slot, still confirmed.
    // Always reads MongoDB live — never cached.
    const clash = await Booking.findOne({
      table: tableId,
      date: bookingDate,
      timeSlot,
      status: 'confirmed',
    });
    if (clash) {
      return res
        .status(400)
        .json({ success: false, message: 'This table is already booked for that date and time slot' });
    }

    const booking = await Booking.create({
      user: req.user._id,
      restaurant: restaurantId,
      table: tableId,
      date: bookingDate,
      timeSlot,
      startTime,
      endTime,
      guests,
      specialRequests,
    });

    // Notify the customer that the booking was created.
    await createNotification(
      req.user._id,
      'booking_created',
      `Your table at ${restaurant.name} is booked for ${bookingDate.toISOString().slice(0, 10)} (${timeSlot}) for ${guests} guest(s).`,
      booking._id
    );

    const populated = await booking.populate([
      { path: 'restaurant', select: 'name location cuisine' },
      { path: 'table', select: 'tableNumber capacity type' },
      { path: 'user', select: 'name email' },
    ]);
    res.status(201).json({ success: true, booking: populated });
  } catch (err) {
    if (err.code === 11000) {
      return res
        .status(400)
        .json({ success: false, message: 'This table is already booked for that date and time slot' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/bookings/my — the signed-in customer's bookings, populated.
const getMyBookings = async (req, res) => {
  try {
    const bookings = await Booking.find({ user: req.user._id })
      .populate('restaurant', 'name location cuisine image')
      .populate('table', 'tableNumber capacity type')
      .sort({ date: -1, createdAt: -1 });
    res.json({ success: true, count: bookings.length, bookings });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/bookings/owner — bookings for the signed-in owner's restaurants.
const getOwnerBookings = async (req, res) => {
  try {
    const myRestaurants = await Restaurant.find({ owner: req.user._id }).select('_id');
    const bookings = await Booking.find({ restaurant: { $in: myRestaurants.map((r) => r._id) } })
      .populate('user', 'name email')
      .populate('restaurant', 'name location')
      .populate('table', 'tableNumber capacity type')
      .sort({ date: -1, createdAt: -1 });
    res.json({ success: true, count: bookings.length, bookings });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// PUT /api/bookings/:id/cancel — the booking's customer, or the restaurant's owner.
const cancelBooking = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id).populate('restaurant', 'owner name');
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    const isOwner = booking.user.toString() === req.user._id.toString();
    const isRestaurantOwner =
      booking.restaurant && booking.restaurant.owner.toString() === req.user._id.toString();
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isRestaurantOwner && !isAdmin) {
      return res.status(403).json({ success: false, message: 'You cannot cancel this booking' });
    }
    if (booking.status === 'cancelled') {
      return res.status(400).json({ success: false, message: 'Booking is already cancelled' });
    }
    booking.status = 'cancelled';
    await booking.save();
    // Paid mock payments are refunded; the earliest waitlisted user for this
    // restaurant/date/time slot is promoted and notified.
    await handleCancellation(booking);
    await createNotification(
      booking.user,
      'booking_cancelled',
      `Your booking at ${booking.restaurant ? booking.restaurant.name : 'the restaurant'} for ${booking.date
        .toISOString()
        .slice(0, 10)} (${booking.timeSlot}) has been cancelled.`,
      booking._id
    );
    res.json({ success: true, booking });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// PUT /api/bookings/:id/status — restaurant owner sets confirmed/completed/cancelled.
const updateBookingStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['confirmed', 'completed', 'cancelled'].includes(status)) {
      return res
        .status(400)
        .json({ success: false, message: 'Status must be confirmed, completed or cancelled' });
    }
    const booking = await Booking.findById(req.params.id).populate('restaurant', 'owner name');
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }
    const isRestaurantOwner =
      booking.restaurant && booking.restaurant.owner.toString() === req.user._id.toString();
    if (req.user.role !== 'admin' && !isRestaurantOwner) {
      return res.status(403).json({ success: false, message: 'You can only update bookings for your restaurant' });
    }
    const wasCancelled = booking.status === 'cancelled';
    booking.status = status;
    await booking.save();
    // A status change TO cancelled runs the same side effects as a cancel:
    // refund paid mock payments + promote the earliest waitlisted user.
    if (status === 'cancelled' && !wasCancelled) {
      await handleCancellation(booking);
      await createNotification(
        booking.user,
        'booking_cancelled',
        `Your booking at ${booking.restaurant ? booking.restaurant.name : 'the restaurant'} for ${booking.date
          .toISOString()
          .slice(0, 10)} (${booking.timeSlot}) has been cancelled.`,
        booking._id
      );
    }
    res.json({ success: true, booking });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  createBooking,
  getMyBookings,
  getOwnerBookings,
  cancelBooking,
  updateBookingStatus,
};
