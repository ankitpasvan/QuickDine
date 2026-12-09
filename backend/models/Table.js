const mongoose = require('mongoose');

const tableSchema = new mongoose.Schema(
  {
    restaurant: { type: mongoose.Schema.Types.ObjectId, ref: 'Restaurant', required: true },
    tableNumber: { type: Number, required: [true, 'Table number is required'], min: 1 },
    capacity: { type: Number, required: [true, 'Capacity is required'], min: 1 },
    type: { type: String, enum: ['Indoor', 'Outdoor', 'VIP'], default: 'Indoor' },
    status: { type: String, enum: ['available', 'unavailable', 'maintenance'], default: 'available' },
  },
  { timestamps: true }
);

// One table number per restaurant.
tableSchema.index({ restaurant: 1, tableNumber: 1 }, { unique: true });

module.exports = mongoose.model('Table', tableSchema);
