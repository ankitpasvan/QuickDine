const MenuItem = require("../models/MenuItem");
const Restaurant = require("../models/Restaurant");

// The restaurant's owner, or an admin, may manage its menu.
const canManageMenu = (restaurant, user) =>
  restaurant.owner.toString() === user._id.toString() || user.role === "admin";

const loadRestaurantOr404 = async (restaurantId, res) => {
  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) {
    res.status(404).json({ success: false, message: "Restaurant not found" });
    return null;
  }
  return restaurant;
};

// GET /api/restaurants/:id/menu — public. ?available=true filters to available items.
const getMenu = async (req, res) => {
  try {
    const restaurant = await loadRestaurantOr404(req.params.id, res);
    if (!restaurant) return;
    const filter = { restaurant: req.params.id };
    if (req.query.available === "true") filter.available = true;
    const items = await MenuItem.find(filter).sort({ category: 1, name: 1 });
    res.json({ success: true, count: items.length, menu: items });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/restaurants/:id/menu — owner of that restaurant (or admin).
const createMenuItem = async (req, res) => {
  try {
    const restaurant = await loadRestaurantOr404(req.params.id, res);
    if (!restaurant) return;
    if (!canManageMenu(restaurant, req.user)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Only the restaurant owner can add menu items",
        });
    }
    const { name, description, price, category, isVeg, image, available } =
      req.body;
    if (!name || price === undefined || price === null) {
      return res
        .status(400)
        .json({ success: false, message: "Name and price are required" });
    }
    if (Number(price) < 0 || Number.isNaN(Number(price))) {
      return res
        .status(400)
        .json({ success: false, message: "Price must be 0 or more" });
    }
    const item = await MenuItem.create({
      restaurant: req.params.id,
      name,
      description: description || "",
      price: Number(price),
      category: category || "Main Course",
      isVeg: Boolean(isVeg),
      image: image || "",
      available: available === undefined ? true : Boolean(available),
    });
    res.status(201).json({ success: true, menuItem: item });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// PUT /api/menu/:id — owner of the item's restaurant (or admin).
const updateMenuItem = async (req, res) => {
  try {
    const item = await MenuItem.findById(req.params.id).populate(
      "restaurant",
      "owner",
    );
    if (!item) {
      return res
        .status(404)
        .json({ success: false, message: "Menu item not found" });
    }
    if (!canManageMenu(item.restaurant, req.user)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Only the restaurant owner can edit menu items",
        });
    }
    const { name, description, price, category, isVeg, image, available } =
      req.body;
    if (
      price !== undefined &&
      (Number(price) < 0 || Number.isNaN(Number(price)))
    ) {
      return res
        .status(400)
        .json({ success: false, message: "Price must be 0 or more" });
    }
    if (name !== undefined) item.name = name;
    if (description !== undefined) item.description = description;
    if (price !== undefined) item.price = Number(price);
    if (category !== undefined) item.category = category;
    if (isVeg !== undefined) item.isVeg = Boolean(isVeg);
    if (image !== undefined) item.image = image;
    if (available !== undefined) item.available = Boolean(available);
    await item.save();
    res.json({ success: true, menuItem: item });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// DELETE /api/menu/:id — owner of the item's restaurant (or admin).
const deleteMenuItem = async (req, res) => {
  try {
    const item = await MenuItem.findById(req.params.id).populate(
      "restaurant",
      "owner",
    );
    if (!item) {
      return res
        .status(404)
        .json({ success: false, message: "Menu item not found" });
    }
    if (!canManageMenu(item.restaurant, req.user)) {
      return res
        .status(403)
        .json({
          success: false,
          message: "Only the restaurant owner can delete menu items",
        });
    }
    await item.deleteOne();
    res.json({ success: true, message: "Menu item deleted" });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

module.exports = { getMenu, createMenuItem, updateMenuItem, deleteMenuItem };
