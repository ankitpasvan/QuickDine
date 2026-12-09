const mongoose = require('mongoose');

const restaurantSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Restaurant name is required'], trim: true },
    slug: { type: String, trim: true, lowercase: true, unique: true, sparse: true },
    description: { type: String, default: '', trim: true },
    cuisine: { type: String, required: [true, 'Cuisine is required'], trim: true },
    location: { type: String, required: [true, 'Location is required'], trim: true },
    address: { type: String, default: '', trim: true },
    chef: { type: String, default: '', trim: true },
    priceRange: { type: String, enum: ['$', '$$', '$$$', '$$$$'], default: '$$' },
    image: { type: String, default: '' },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
    featured: { type: Boolean, default: false },
    exclusive: { type: Boolean, default: false },
    totalSeats: { type: Number, default: 0, min: 0 },
    tags: { type: [String], default: [] },
    availableSlots: { type: [String], default: [] },
  },
  { timestamps: true }
);

restaurantSchema.index({ name: 'text', cuisine: 'text', location: 'text' });

module.exports = mongoose.model('Restaurant', restaurantSchema);
