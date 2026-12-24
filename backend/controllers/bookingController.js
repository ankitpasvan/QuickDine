const Booking = require("../models/Booking");
const Restaurant = require("../models/Restaurant");
const Table = require("../models/Table");
const Payment = require("../models/Payment");
const Waitlist = require("../models/Waitlist");
const { createNotification } = require("../utils/notify");
const { getRazorpayClient } = require("../config/razorpay");
const { findRestaurantByIdOrSlug } = require("./restaurantController");

const DEFAULT_BOOKING_FEE_PER_GUEST = 199;
const DEFAULT_PAYMENT_TIMEOUT_MINUTES = 15;

const getBookingFeePerGuest = () => {
  const raw = Number(process.env.BOOKING_FEE_PER_GUEST);
  if (!process.env.BOOKING_FEE_PER_GUEST || Number.isNaN(raw) || raw < 1) {
    return DEFAULT_BOOKING_FEE_PER_GUEST;
  }
  return raw;
};

const getPaymentTimeoutMinutes = () => {
  const raw = Number(process.env.BOOKING_PAYMENT_TIMEOUT_MINUTES);
  if (
    !process.env.BOOKING_PAYMENT_TIMEOUT_MINUTES ||
    Number.isNaN(raw) ||
    raw <= 0
  ) {
    return DEFAULT_PAYMENT_TIMEOUT_MINUTES;
  }
  return raw;
};

const handleCancellation = async (booking) => {
  const capturedPayments = await Payment.find({
    booking: booking._id,
    status: "captured",
  });
  for (const payment of capturedPayments) {
    try {
      const razorpay = getRazorpayClient();
      if (!razorpay) {
        throw new Error(
          "Razorpay is not configured — refund cannot be initiated yet",
        );
      }
      if (!payment.razorpayPaymentId) {
        throw new Error(
          "Payment has no Razorpay payment id — refund cannot be initiated",
        );
      }
      // Payment.amount is in RUPEES; Razorpay takes paise.
      const refund = await razorpay.payments.refund(payment.razorpayPaymentId, {
        amount: Math.round(payment.amount * 100),
      });
      payment.refundId = refund && refund.id ? refund.id : "";
      payment.refundStatus = "initiated";
      payment.refundAmount = payment.amount;
      payment.status = "refund_initiated";
      await payment.save();
    } catch (err) {
      console.error(
        `Refund failed for payment ${payment._id} (Razorpay):`,
        err.message,
      );
      payment.refundStatus = "failed";
      await payment.save();
    }
  }

  await Payment.updateMany(
    { booking: booking._id, status: "paid" },
    { status: "cancelled" },
  );

  const next = await Waitlist.findOne({
    restaurant: booking.restaurant,
    date: booking.date,
    timeSlot: booking.timeSlot,
    status: "waiting",
  }).sort({ createdAt: 1 });
  if (next) {
    next.status = "promoted";
    await next.save();
    const restaurant = await Restaurant.findById(booking.restaurant).select(
      "name",
    );
    await createNotification(
      next.user,
      "waitlist_promoted",
      `Good news — a table opened up at ${restaurant ? restaurant.name : "the restaurant"} for ${booking.date
        .toISOString()
        .slice(
          0,
          10,
        )} (${booking.timeSlot}). You have been moved off the waitlist; book it before it goes.`,
      booking._id,
    );
  }
};

const sendCancellationEmailIfConfirmed = async (booking, wasConfirmed) => {
  if (!wasConfirmed) return;
  try {
    const { sendBookingCancellationEmail } = require("../utils/bookingEmail");
    await sendBookingCancellationEmail(booking._id);
  } catch (err) {
    console.warn("Booking cancellation email failed:", err.message);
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
    const {
      restaurantId,
      tableId,
      date,
      timeSlot,
      startTime,
      endTime,
      guests,
      specialRequests,
    } = req.body;
    if (!restaurantId || !tableId || !date || !timeSlot || !guests) {
      return res.status(400).json({
        success: false,
        message:
          "restaurantId, tableId, date, timeSlot and guests are required",
      });
    }

    const restaurant = await findRestaurantByIdOrSlug(restaurantId);
    if (!restaurant) {
      return res
        .status(404)
        .json({ success: false, message: "Restaurant not found" });
    }
    if (restaurant.status !== "approved") {
      return res.status(400).json({
        success: false,
        message: "Restaurant is not approved for bookings yet",
      });
    }

    const table = await Table.findById(tableId);
    if (!table || table.restaurant.toString() !== restaurant._id.toString()) {
      return res.status(404).json({
        success: false,
        message: "Table not found for this restaurant",
      });
    }
    if (table.status !== "available") {
      return res
        .status(400)
        .json({ success: false, message: "Table is not available" });
    }
    if (guests > table.capacity) {
      return res.status(400).json({
        success: false,
        message: `Guest count (${guests}) exceeds table capacity (${table.capacity})`,
      });
    }

    const bookingDate = startOfDay(date);
    if (Number.isNaN(bookingDate.getTime())) {
      return res.status(400).json({ success: false, message: "Invalid date" });
    }

    const clash = await Booking.findOne({
      table: tableId,
      date: bookingDate,
      timeSlot,
      $or: [
        { status: "confirmed" },
        { status: "pending_payment", paymentExpiresAt: { $gt: new Date() } },
      ],
    });
    if (clash) {
      return res.status(400).json({
        success: false,
        message: "This table is already booked for that date and time slot",
      });
    }

    const feePerGuest = getBookingFeePerGuest();
    const paymentTimeoutMinutes = getPaymentTimeoutMinutes();
    const booking = await Booking.create({
      user: req.user._id,
      restaurant: restaurant._id,
      table: tableId,
      date: bookingDate,
      timeSlot,
      startTime,
      endTime,
      guests,
      specialRequests,
      status: "pending_payment",
      totalAmount: Number(guests) * feePerGuest,
      currency: "INR",
      paymentStatus: "unpaid",
      paymentExpiresAt: new Date(
        Date.now() + paymentTimeoutMinutes * 60 * 1000,
      ),
    });

    // Notify the customer that the table is reserved pending payment.
    await createNotification(
      req.user._id,
      "booking_created",
      `Your table at ${restaurant.name} is reserved for ${bookingDate.toISOString().slice(0, 10)} (${timeSlot}) for ${guests} guest(s). Complete payment of ₹${booking.totalAmount} within ${paymentTimeoutMinutes} minutes to confirm it.`,
      booking._id,
    );

    const populated = await booking.populate([
      { path: "restaurant", select: "name location cuisine" },
      { path: "table", select: "tableNumber capacity type" },
      { path: "user", select: "name email" },
    ]);
    res.status(201).json({ success: true, booking: populated });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(400).json({
        success: false,
        message: "This table is already booked for that date and time slot",
      });
    }
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/bookings/my — the signed-in customer's bookings, populated.
const getMyBookings = async (req, res) => {
  try {
    const bookings = await Booking.find({ user: req.user._id })
      .populate("restaurant", "name location cuisine image")
      .populate("table", "tableNumber capacity type")
      .sort({ date: -1, createdAt: -1 });
    res.json({ success: true, count: bookings.length, bookings });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/bookings/owner — bookings for the signed-in owner's restaurants.
const getOwnerBookings = async (req, res) => {
  try {
    const myRestaurants = await Restaurant.find({ owner: req.user._id }).select(
      "_id",
    );
    const bookings = await Booking.find({
      restaurant: { $in: myRestaurants.map((r) => r._id) },
    })
      .populate("user", "name email")
      .populate("restaurant", "name location")
      .populate("table", "tableNumber capacity type")
      .sort({ date: -1, createdAt: -1 });
    res.json({ success: true, count: bookings.length, bookings });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// PUT /api/bookings/:id/cancel — the booking's customer, or the restaurant's owner.
const cancelBooking = async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id).populate(
      "restaurant",
      "owner name",
    );
    if (!booking) {
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    }
    const isOwner = booking.user.toString() === req.user._id.toString();
    const isRestaurantOwner =
      booking.restaurant &&
      booking.restaurant.owner.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "admin";
    if (!isOwner && !isRestaurantOwner && !isAdmin) {
      return res
        .status(403)
        .json({ success: false, message: "You cannot cancel this booking" });
    }
    if (booking.status === "cancelled") {
      return res
        .status(400)
        .json({ success: false, message: "Booking is already cancelled" });
    }
    const wasConfirmed = booking.status === "confirmed";
    booking.status = "cancelled";
    await booking.save();

    await handleCancellation(booking);
    await createNotification(
      booking.user,
      "booking_cancelled",
      `Your booking at ${booking.restaurant ? booking.restaurant.name : "the restaurant"} for ${booking.date
        .toISOString()
        .slice(0, 10)} (${booking.timeSlot}) has been cancelled.`,
      booking._id,

      { skipEmail: wasConfirmed },
    );
    await sendCancellationEmailIfConfirmed(booking, wasConfirmed);
    res.json({ success: true, booking });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// PUT /api/bookings/:id/status — restaurant owner sets confirmed/completed/cancelled.
const updateBookingStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!["confirmed", "completed", "cancelled"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be confirmed, completed or cancelled",
      });
    }
    const booking = await Booking.findById(req.params.id).populate(
      "restaurant",
      "owner name",
    );
    if (!booking) {
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    }
    const isRestaurantOwner =
      booking.restaurant &&
      booking.restaurant.owner.toString() === req.user._id.toString();
    if (req.user.role !== "admin" && !isRestaurantOwner) {
      return res.status(403).json({
        success: false,
        message: "You can only update bookings for your restaurant",
      });
    }
    if (status === "confirmed") {
      // A booking may only be confirmed once payment is captured — never
      // on an unpaid / pending_payment booking.
      const capturedPayment = await Payment.findOne({
        booking: booking._id,
        status: "captured",
      });
      if (!capturedPayment) {
        return res.status(400).json({
          success: false,
          message:
            "Booking cannot be confirmed: no captured payment exists for it",
        });
      }
    }
    const wasCancelled = booking.status === "cancelled";
    const wasConfirmed = booking.status === "confirmed";
    booking.status = status;
    await booking.save();

    if (status === "cancelled" && !wasCancelled) {
      await handleCancellation(booking);
      await createNotification(
        booking.user,
        "booking_cancelled",
        `Your booking at ${booking.restaurant ? booking.restaurant.name : "the restaurant"} for ${booking.date
          .toISOString()
          .slice(0, 10)} (${booking.timeSlot}) has been cancelled.`,
        booking._id,
        { skipEmail: wasConfirmed },
      );
      await sendCancellationEmailIfConfirmed(booking, wasConfirmed);
    }
    res.json({ success: true, booking });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

const sweepExpiredPendingBookings = async () => {
  const expired = await Booking.find({
    status: "pending_payment",
    paymentExpiresAt: { $lt: new Date() },
  });
  for (const booking of expired) {
    booking.status = "cancelled";
    await booking.save();
    await handleCancellation(booking);
    await createNotification(
      booking.user,
      "booking_cancelled",
      `Your booking for ${booking.date.toISOString().slice(0, 10)} (${booking.timeSlot}) was cancelled because payment was not completed in time.`,
      booking._id,
    );
  }
  return expired.length;
};

module.exports = {
  createBooking,
  getMyBookings,
  getOwnerBookings,
  cancelBooking,
  updateBookingStatus,
  sweepExpiredPendingBookings,
};
