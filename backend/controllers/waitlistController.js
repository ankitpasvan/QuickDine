// Waitlist controller.
// Business logic lives here; routes/waitlist.js only maps URLs to these functions.
const Waitlist = require("../models/Waitlist");
const Restaurant = require("../models/Restaurant");

// Normalise a date to midnight so same-day entries compare equal regardless of time.
const startOfDay = (value) => {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
};

const joinWaitlist = async (req, res) => {
  try {
    const { restaurantId, date, timeSlot, guests } = req.body;
    if (!restaurantId || !date || !timeSlot || !guests) {
      return res
        .status(400)
        .json({
          success: false,
          message: "restaurantId, date, timeSlot and guests are required",
        });
    }
    const restaurant = await Restaurant.findById(restaurantId);
    if (!restaurant) {
      return res
        .status(404)
        .json({ success: false, message: "Restaurant not found" });
    }
    if (restaurant.status !== "approved") {
      return res
        .status(400)
        .json({
          success: false,
          message: "Restaurant is not approved for waitlist yet",
        });
    }
    const waitDate = startOfDay(date);
    if (Number.isNaN(waitDate.getTime())) {
      return res.status(400).json({ success: false, message: "Invalid date" });
    }
    if (Number(guests) < 1) {
      return res
        .status(400)
        .json({ success: false, message: "Guest count must be at least 1" });
    }

    const existing = await Waitlist.findOne({
      user: req.user._id,
      restaurant: restaurantId,
      date: waitDate,
      timeSlot,
      status: { $ne: "cancelled" },
    });
    if (existing) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            "You are already on the waitlist for this restaurant, date and time slot",
        });
    }
    const entry = await Waitlist.create({
      user: req.user._id,
      restaurant: restaurantId,
      date: waitDate,
      timeSlot,
      guests: Number(guests),
      status: "waiting",
    });
    const populated = await entry.populate([
      { path: "restaurant", select: "name location" },
      { path: "user", select: "name email" },
    ]);
    res.status(201).json({ success: true, waitlist: populated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/waitlist/my — the signed-in user's waitlist entries, newest first.
const getMyWaitlist = async (req, res) => {
  try {
    const entries = await Waitlist.find({ user: req.user._id })
      .populate("restaurant", "name location image")
      .sort({ date: -1, createdAt: -1 });
    res.json({ success: true, count: entries.length, waitlist: entries });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/waitlist/restaurant/:id — owner of that restaurant (or admin).
const getRestaurantWaitlist = async (req, res) => {
  try {
    const restaurant = await Restaurant.findById(req.params.id);
    if (!restaurant) {
      return res
        .status(404)
        .json({ success: false, message: "Restaurant not found" });
    }
    const isOwner = restaurant.owner.toString() === req.user._id.toString();
    if (!isOwner && req.user.role !== "admin") {
      return res
        .status(403)
        .json({
          success: false,
          message: "Only the restaurant owner can view its waitlist",
        });
    }
    const entries = await Waitlist.find({ restaurant: req.params.id })
      .populate("user", "name email")
      .sort({ date: 1, createdAt: 1 });
    res.json({ success: true, count: entries.length, waitlist: entries });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// PUT /api/waitlist/:id/cancel — the entry's user, the restaurant's owner, or admin.
const cancelWaitlist = async (req, res) => {
  try {
    const entry = await Waitlist.findById(req.params.id).populate(
      "restaurant",
      "owner",
    );
    if (!entry) {
      return res
        .status(404)
        .json({ success: false, message: "Waitlist entry not found" });
    }
    const isOwner = entry.user.toString() === req.user._id.toString();
    const isRestaurantOwner =
      entry.restaurant &&
      entry.restaurant.owner.toString() === req.user._id.toString();
    if (!isOwner && !isRestaurantOwner && req.user.role !== "admin") {
      return res
        .status(403)
        .json({
          success: false,
          message: "You cannot cancel this waitlist entry",
        });
    }
    if (entry.status !== "waiting") {
      return res
        .status(400)
        .json({
          success: false,
          message: `Waitlist entry is already ${entry.status}`,
        });
    }
    entry.status = "cancelled";
    await entry.save();
    res.json({ success: true, waitlist: entry });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = {
  joinWaitlist,
  getMyWaitlist,
  getRestaurantWaitlist,
  cancelWaitlist,
};
