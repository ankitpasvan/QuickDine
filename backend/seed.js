// QuickDine seed script — idempotent: wipes Users, Restaurants, Tables and
// Bookings, then recreates the demo accounts and sample data.
// Usage: npm run seed   (make sure MongoDB is running and .env is set)
//
// FIRST ADMIN: the seed creates NO admin by default. To provision the first
// admin, set ADMIN_EMAIL and ADMIN_PASSWORD in backend/.env (see
// backend/.env.example) and re-run the seed; the admin is created from
// those env values only, and the password is never printed anywhere.
// After the first admin exists, further admin accounts are created by an
// existing admin via POST /api/admin/users — never via the seed.
// No admin credentials are hardcoded anywhere in this file.
//
// Seed restaurants are EXACTLY the 6 restaurants from the reference site's
// public API (REFERENCE_DATA_VERCEL.json): name, slug, description, cuisine,
// priceRange, rating, reviewCount, location, address, image, chef, tags,
// featured, exclusive and totalSeats are copied verbatim from that file.
// Images are the originals downloaded into frontend/public/images/.
// The old Indian seed (Spice Route etc.) is replaced per the user's explicit
// instruction; it is recoverable from /tmp/quickdine3.tar.gz — do NOT delete it.
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('./models/User');
const Restaurant = require('./models/Restaurant');
const Table = require('./models/Table');
const Booking = require('./models/Booking');
const MenuItem = require('./models/MenuItem');
const Review = require('./models/Review');
const Payment = require('./models/Payment');
const Waitlist = require('./models/Waitlist');
const Notification = require('./models/Notification');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/quickdine';

const seedUsers = [
  { name: 'Rahul Sharma', email: 'owner@quickdine.in', password: 'Owner@1234', role: 'owner' },
  { name: 'Demo Customer', email: 'demo@quickdine.in', password: 'Demo@1234', role: 'customer' },
];

// createdAt is staggered newest-first in reference order so that
// "Default (Newest)" sorting on /search shows L'Artiste first, matching
// the reference listing order.
const seedRestaurants = [
  {
    name: "L'Artiste",
    slug: 'l-artiste',
    description:
      "An avant-garde journey through modern French gastronomy. L'Artiste blends classic French culinary foundations with contemporary visual artistry, resulting in a sensory dining experience that is both theatrical and deeply satisfying. Set in a gorgeous high-ceilinged room with minimal charcoal and gold design language.",
    cuisine: 'French',
    location: 'Manhattan, NY',
    address: '420 Mercer St, New York, NY 10003',
    priceRange: '$$$$',
    image: '/images/restaurant_4.png',
    chef: 'Jean-Pierre Dubois',
    rating: 4.9,
    reviewCount: 124,
    featured: true,
    exclusive: true,
    totalSeats: 20,
    tags: ['Michelin Star', 'Fine Dining', 'Tasting Menu', 'Romantic'],
    availableSlots: ['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30'],
    createdAt: new Date('2026-06-24T07:26:28.287Z'),
  },
  {
    name: 'Kuro Omakase',
    slug: 'kuro-omakase',
    description:
      "An atmospheric, moody sanctuary of premium Japanese gastronomy. Seated at a dark, polished basalt-stone counter, guests experience a deeply focused sushi omakase. Chef Kenji Sato translates the freshest seasonal ingredients directly from Tokyo's fish markets into elegant, edible poetry.",
    cuisine: 'Japanese',
    location: 'Manhattan, NY',
    address: '18 Orchard St, New York, NY 10002',
    priceRange: '$$$$',
    image: '/images/restaurant_2.jpg',
    chef: 'Kenji Sato',
    rating: 4.8,
    reviewCount: 92,
    featured: true,
    exclusive: true,
    totalSeats: 25,
    tags: ['Omakase', 'Basalt Counter', 'Japanese', 'Zen Atmosphere'],
    availableSlots: ['18:00', '20:30'],
    createdAt: new Date('2026-06-23T07:26:28.287Z'),
  },
  {
    name: 'Terraza Cielo',
    slug: 'terraza-cielo',
    description:
      'A sun-drenched rooftop oasis celebrating Italian and Mediterranean lifestyles. Featuring floor-to-ceiling foliage, white marble bistro tables, and panoramic skyline views, Terraza Cielo serves hand-crafted pastas and coastal seafood paired with bright botanical cocktails.',
    cuisine: 'Italian',
    location: 'Manhattan, NY',
    address: '244 Fifth Ave Rooftop, New York, NY 10001',
    priceRange: '$$$',
    image: '/images/restaurant_3.jpg',
    chef: 'Elena Rossi',
    rating: 4.7,
    reviewCount: 205,
    featured: true,
    exclusive: false,
    totalSeats: 30,
    tags: ['Rooftop', 'Skyline Views', 'Handmade Pasta', 'Craft Cocktails'],
    availableSlots: ['12:00', '13:00', '17:00', '18:00', '19:00', '20:00', '21:00'],
    createdAt: new Date('2026-06-22T07:26:28.287Z'),
  },
  {
    name: 'Ember Grille',
    slug: 'ember-grille',
    description:
      'An upscale modern steakhouse with exposed brick walls, leather booths, and warm, industrial-chic pendant lighting. Offering Prime dry-aged cuts grilled over live hickory and cherrywood embers. Gourmet dining elevated into a sophisticated nocturnal experience.',
    cuisine: 'Steakhouse',
    location: 'Manhattan, NY',
    address: '320 Bowery, New York, NY 10012',
    priceRange: '$$$$',
    image: '/images/restaurant_1.png',
    chef: 'Marcus Vance',
    rating: 4.6,
    reviewCount: 142,
    featured: false,
    exclusive: false,
    totalSeats: 35,
    tags: ['Dry-Aged Beef', 'Wood Fire', 'Moody Lighting', 'Wine Room'],
    availableSlots: ['17:00', '18:00', '19:00', '20:00', '21:00', '22:00'],
    createdAt: new Date('2026-06-21T07:26:28.287Z'),
  },
  {
    name: 'Flora Garden',
    slug: 'flora-garden',
    description:
      'A bright, airy conservatory celebrating organic, plant-forward gastronomy. Nestled under glass ceilings with floor-to-ceiling botanicals, Flora Garden transforms fresh seasonal crops into delicate, high-end editorial culinary works of art.',
    cuisine: 'Vegetarian',
    location: 'Manhattan, NY',
    address: '90 Grand St, New York, NY 10013',
    priceRange: '$$$',
    image: '/images/restaurant_6.png',
    chef: 'Chloe Mercer',
    rating: 4.8,
    reviewCount: 110,
    featured: false,
    exclusive: false,
    totalSeats: 40,
    tags: ['Plant-Based', 'Glasshouse', 'Organic', 'Bright & Airy'],
    availableSlots: ['11:30', '13:00', '14:30', '17:30', '19:00', '20:30'],
    createdAt: new Date('2026-06-20T07:26:28.287Z'),
  },
  {
    name: "L'Essence",
    slug: 'l-essence',
    description:
      "An intimate, Parisian-inspired fine dining chamber wrapped in dark velvet and soft golden candle glow. L'Essence specializes in meticulous plating of haute gastronomy, creating a rich sensory dialogue between modern culinary innovation and classic romance.",
    cuisine: 'French',
    location: 'Manhattan, NY',
    address: '115 Greenwich St, New York, NY 10006',
    priceRange: '$$$$',
    image: '/images/restaurant_5.png',
    chef: 'Jean-Luc Picard',
    rating: 4.9,
    reviewCount: 88,
    featured: true,
    exclusive: false,
    totalSeats: 45,
    tags: ['Romantic', 'Velvet Booths', 'Candlelit', 'Haute Cuisine'],
    availableSlots: ['18:00', '19:00', '20:00', '21:00', '22:00'],
    createdAt: new Date('2026-06-19T07:26:28.287Z'),
  },
];

// 4 tables per restaurant: capacities 2, 4, 6, 8.
const tablePlan = [
  { tableNumber: 1, capacity: 2, type: 'Indoor' },
  { tableNumber: 2, capacity: 4, type: 'Indoor' },
  { tableNumber: 3, capacity: 6, type: 'Outdoor' },
  { tableNumber: 4, capacity: 8, type: 'VIP' },
];

// 3 cuisine-appropriate menu items per restaurant.
const menuPlans = [
  [
    { name: 'Coq au Vin', description: 'Braised chicken in red wine with mushrooms and pearl onions.', price: 1450, category: 'Main Course', isVeg: false },
    { name: 'Duck Confit', description: 'Slow-cooked duck leg, crispy skin, parsnip puree.', price: 1650, category: 'Main Course', isVeg: false },
    { name: 'Crème Brûlée', description: 'Vanilla bean custard with a caramelised sugar crust.', price: 450, category: 'Desserts', isVeg: true },
  ],
  [
    { name: 'Omakase Tasting (12 pc)', description: "Chef's choice of twelve seasonal nigiri and specialities.", price: 4200, category: 'Main Course', isVeg: false },
    { name: 'Salmon Nigiri (2 pc)', description: 'Fresh salmon over seasoned sushi rice, wasabi and soy.', price: 650, category: 'Starters', isVeg: false },
    { name: 'Miso Soup', description: 'Classic miso broth with tofu, wakame and spring onion.', price: 250, category: 'Starters', isVeg: true },
  ],
  [
    { name: 'Burrata e Pomodoro', description: 'Creamy burrata, heirloom tomatoes, basil and olive oil.', price: 850, category: 'Starters', isVeg: true },
    { name: 'Tagliatelle al Tartufo', description: 'Hand-cut pasta with black truffle and parmesan cream.', price: 1250, category: 'Main Course', isVeg: true },
    { name: 'Tiramisu', description: 'Espresso-soaked ladyfingers, mascarpone and cocoa.', price: 550, category: 'Desserts', isVeg: true },
  ],
  [
    { name: 'Dry-Aged Ribeye', description: 'Prime dry-aged ribeye grilled over hickory embers.', price: 2800, category: 'Main Course', isVeg: false },
    { name: 'Hickory Smoked Brisket', description: 'Slow-smoked brisket with cherrywood glaze.', price: 1950, category: 'Main Course', isVeg: false },
    { name: 'Truffle Fries', description: 'Crisp fries tossed in truffle oil and parmesan.', price: 450, category: 'Starters', isVeg: true },
  ],
  [
    { name: 'Garden Mezze Bowl', description: 'Seasonal vegetables, grains, hummus and herb oil.', price: 750, category: 'Main Course', isVeg: true },
    { name: 'Wild Mushroom Risotto', description: 'Carnaroli rice, wild mushrooms, truffle and parmesan.', price: 950, category: 'Main Course', isVeg: true },
    { name: 'Citrus Olive Oil Cake', description: 'Moist olive oil cake with citrus and whipped cream.', price: 500, category: 'Desserts', isVeg: true },
  ],
  [
    { name: 'Escargots de Bourgogne', description: 'Burgundy snails in garlic-herb butter, six pieces.', price: 1100, category: 'Starters', isVeg: false },
    { name: 'Lobster Bisque', description: 'Silky lobster bisque with cognac cream.', price: 950, category: 'Starters', isVeg: false },
    { name: 'Chocolate Soufflé', description: 'Dark chocolate soufflé with vanilla crème anglaise.', price: 650, category: 'Desserts', isVeg: true },
  ],
];

const seed = async () => {
  // Production guard: never wipe a production database by accident.
  // Re-seeding production requires an explicit opt-in, set before running.
  if (process.env.NODE_ENV === 'production' && process.env.FORCE_SEED !== 'true') {
    console.error(
      'Refusing to seed: NODE_ENV=production and FORCE_SEED is not "true". ' +
        'Set FORCE_SEED=true to wipe and re-seed production deliberately.'
    );
    process.exit(1);
  }

  await mongoose.connect(MONGO_URI);
  console.log('Connected to MongoDB');

  // Idempotent reset.
  await Booking.deleteMany({});
  await Table.deleteMany({});
  await Restaurant.deleteMany({});
  await User.deleteMany({});
  await MenuItem.deleteMany({});
  await Review.deleteMany({});
  await Payment.deleteMany({});
  await Waitlist.deleteMany({});
  await Notification.deleteMany({});

  const users = await User.create(seedUsers);
  const byEmail = Object.fromEntries(users.map((u) => [u.email, u]));
  const owner = byEmail['owner@quickdine.in'];
  console.log(`Created ${users.length} users`);

  // First admin — env-driven only, never hardcoded. If BOTH ADMIN_EMAIL and
  // ADMIN_PASSWORD are set, create the admin (password is hashed by the
  // User model); otherwise create no admin at all.
  let adminCount = 0;
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = (process.env.ADMIN_PASSWORD || '').trim();
  if (adminEmail && adminPassword) {
    await User.create({
      name: 'QuickDine Admin',
      email: adminEmail,
      password: adminPassword,
      role: 'admin',
    });
    adminCount = 1;
    console.log(`Admin account created for ${adminEmail}`);
  } else {
    console.warn(
      'ADMIN_EMAIL/ADMIN_PASSWORD not set — no admin account created. Set them in backend/.env and re-run seed.'
    );
  }

  let tableCount = 0;
  const createdRestaurants = [];
  for (let i = 0; i < seedRestaurants.length; i++) {
    const restaurant = await Restaurant.create({
      ...seedRestaurants[i],
      owner: owner._id,
      status: 'approved',
    });
    createdRestaurants.push(restaurant);
    const tables = tablePlan.map((t) => ({ ...t, restaurant: restaurant._id }));
    await Table.create(tables);
    tableCount += tables.length;
    console.log(`  ${restaurant.name} — ${tables.length} tables`);
  }

  // Sample menus — 3 items per restaurant.
  let menuCount = 0;
  for (let i = 0; i < createdRestaurants.length; i++) {
    const items = menuPlans[i].map((m) => ({ ...m, restaurant: createdRestaurants[i]._id }));
    await MenuItem.create(items);
    menuCount += items.length;
  }
  console.log(`Created ${menuCount} menu items`);

  // Sample reviews from the demo customer (generic demo wording, no booking
  // ref — general reviews). One review per user per restaurant (unique
  // index in models/Review.js), so at most one entry per restaurant here.
  // The reference ratings/reviewCounts are the authoritative values, so
  // they are re-asserted below: without this, the review average would
  // overwrite the exact reference ratings.
  const demo = byEmail['demo@quickdine.in'];
  const byName = Object.fromEntries(createdRestaurants.map((r) => [r.name, r]));
  const seedReviews = [
    { restaurant: byName["L'Artiste"]._id, rating: 5, comment: 'Theatrical French fine dining — every course felt like a piece of art.' },
    { restaurant: byName['Kuro Omakase']._id, rating: 5, comment: 'A calm, focused omakase. The fish was impossibly fresh.' },
    { restaurant: byName['Terraza Cielo']._id, rating: 4, comment: 'Lovely rooftop, great pasta and skyline views.' },
    { restaurant: byName['Flora Garden']._id, rating: 5, comment: 'Bright, fresh and creative — the best vegetarian meal in the city.' },
  ];
  await Review.create(seedReviews.map((r) => ({ ...r, user: demo._id })));
  for (const r of seedRestaurants) {
    await Restaurant.findByIdAndUpdate(byName[r.name]._id, {
      rating: r.rating,
      reviewCount: r.reviewCount,
    });
  }
  console.log(`Created ${seedReviews.length} sample reviews`);

  console.log(`Seed complete: ${users.length + adminCount} users, ${seedRestaurants.length} restaurants, ${tableCount} tables, ${menuCount} menu items, ${seedReviews.length} reviews`);
  // Demo accounts: emails only — passwords are never printed in seed logs.
  console.log('Accounts:');
  console.log('  owner    owner@quickdine.in');
  console.log('  customer demo@quickdine.in');
  await mongoose.disconnect();
};

seed().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
