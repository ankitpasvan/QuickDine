// QuickDine backend integration tests (supertest + jest).
//
// Run on the LAPTOP (MongoDB must be running on localhost:27017):
//   cd backend && npm test
//
// Last run on the laptop 2026-12-10: 8 tests passed. A 9th test (duplicate
// review regression) was added after a live crash was found and fixed the
// same day — run the suite again after any controller change.
//
// Database safety: the tests connect ONLY to `quickdine_test`
// (MONGO_URI pinned in tests/setup.js before server.js is required). They
// create their own data, wipe the collections before each test, and drop
// the whole test database in afterAll. The dev database `quickdine` is
// never touched.

const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

// server.js starts listening and connects to MongoDB at require time;
// setup.js (jest `setupFiles`) has already pinned MONGO_URI to the test
// database and PORT to 0 (random free port) before this require runs.
const app = require('../server');

const User = require('../models/User');
const Restaurant = require('../models/Restaurant');
const Table = require('../models/Table');
const Booking = require('../models/Booking');
const Review = require('../models/Review');

// Mirror authController.js signToken(): { id, role, jti }, same secret,
// same 2h lifetime. Tests sign their own tokens instead of logging in,
// so setup stays independent of the login endpoint.
const signToken = (user) =>
  jwt.sign(
    { id: user._id, role: user.role, jti: crypto.randomUUID() },
    process.env.JWT_SECRET,
    { expiresIn: '2h' }
  );

const waitForMongo = async (timeoutMs = 15000) => {
  const started = Date.now();
  while (mongoose.connection.readyState !== 1) {
    if (Date.now() - started > timeoutMs) {
      throw new Error(
        `MongoDB did not connect within ${timeoutMs}ms — is MongoDB running on localhost:27017?`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

beforeAll(async () => {
  await waitForMongo();
  // Guard: never run these tests against anything but the test database.
  expect(mongoose.connection.name).toBe('quickdine_test');
});

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Restaurant.deleteMany({}),
    Table.deleteMany({}),
    Booking.deleteMany({}),
    Review.deleteMany({}),
  ]);
});

afterAll(async () => {
  // Drop the test database we created, then close the connection.
  // (The HTTP server started by server.js keeps the event loop alive, so
  // `npm test` runs jest with --forceExit.)
  await mongoose.connection.db.dropDatabase();
  await mongoose.connection.close();
});

// ---------------------------------------------------------------------------
// (a) + (f) Registration: role coercion and password validation.
// ---------------------------------------------------------------------------
describe('POST /api/auth/register', () => {
  test("(a) registering with role 'admin' creates a CUSTOMER, never an admin", async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Sneaky Admin',
      email: 'sneaky@example.com',
      password: 'Sneaky@1234',
      role: 'admin',
    });
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.user.role).toBe('customer');
    expect(res.body.token).toBeTruthy();

    const saved = await User.findOne({ email: 'sneaky@example.com' });
    expect(saved).toBeTruthy();
    expect(saved.role).toBe('customer');
  });

  test("(a) registering with role 'owner' keeps owner; any other role becomes customer", async () => {
    const ownerRes = await request(app).post('/api/auth/register').send({
      name: 'Real Owner',
      email: 'owner-test@example.com',
      password: 'Owner@1234',
      role: 'owner',
    });
    expect(ownerRes.status).toBe(201);
    expect(ownerRes.body.user.role).toBe('owner');

    const weirdRes = await request(app).post('/api/auth/register').send({
      name: 'Weird Role',
      email: 'weird@example.com',
      password: 'Weird@1234',
      role: 'superuser',
    });
    expect(weirdRes.status).toBe(201);
    expect(weirdRes.body.user.role).toBe('customer');
  });

  test('(f) short password (under 6 chars) is rejected with 400', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'Short Pass',
      email: 'short@example.com',
      password: '123',
    });
    expect(res.status).toBe(400);
    const saved = await User.findOne({ email: 'short@example.com' });
    expect(saved).toBeNull();
  });

  test('duplicate email registration is rejected with 400', async () => {
    const body = { name: 'Dup', email: 'dup@example.com', password: 'Dup@1234' };
    const first = await request(app).post('/api/auth/register').send(body);
    expect(first.status).toBe(201);
    const second = await request(app).post('/api/auth/register').send(body);
    expect(second.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// (b) + (c) Admin creation: auth + role enforcement, duplicate email.
// ---------------------------------------------------------------------------
describe('POST /api/admin/users', () => {
  let adminToken;
  let customerToken;

  beforeEach(async () => {
    const admin = await User.create({
      name: 'Test Admin',
      email: 'test-admin@example.com',
      password: 'Admin@1234',
      role: 'admin',
    });
    adminToken = signToken(admin);

    const customer = await User.create({
      name: 'Test Customer',
      email: 'test-customer@example.com',
      password: 'Customer@1234',
      role: 'customer',
    });
    customerToken = signToken(customer);
  });

  test('(b) no token -> 401, customer token -> 403, admin token -> 201', async () => {
    const body = { name: 'New Admin', email: 'new-admin@example.com', password: 'NewAdmin@1234' };

    const noToken = await request(app).post('/api/admin/users').send(body);
    expect(noToken.status).toBe(401);

    const asCustomer = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(body);
    expect(asCustomer.status).toBe(403);

    const asAdmin = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    expect(asAdmin.status).toBe(201);
    expect(asAdmin.body.user.role).toBe('admin');
    expect(asAdmin.body.user.email).toBe('new-admin@example.com');
    expect(asAdmin.body.user.password).toBeUndefined();

    const saved = await User.findOne({ email: 'new-admin@example.com' });
    expect(saved).toBeTruthy();
    expect(saved.role).toBe('admin');
  });

  test('(c) duplicate admin email -> 400', async () => {
    const body = { name: 'Dup Admin', email: 'dup-admin@example.com', password: 'DupAdmin@1234' };
    const first = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
    expect(second.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// (d) Booking: same table + date + time slot cannot be booked twice.
// ---------------------------------------------------------------------------
describe('POST /api/bookings (double-booking)', () => {
  test('(d) second booking for the same table/date/timeSlot -> 400', async () => {
    const owner = await User.create({
      name: 'Book Owner',
      email: 'book-owner@example.com',
      password: 'Owner@1234',
      role: 'owner',
    });
    const customer = await User.create({
      name: 'Book Customer',
      email: 'book-customer@example.com',
      password: 'Customer@1234',
      role: 'customer',
    });
    const customerToken = signToken(customer);

    const restaurant = await Restaurant.create({
      name: 'Test Bistro',
      cuisine: 'French',
      location: 'Testville',
      owner: owner._id,
      status: 'approved',
    });
    const table = await Table.create({
      restaurant: restaurant._id,
      tableNumber: 1,
      capacity: 4,
      type: 'Indoor',
      status: 'available',
    });

    const bookingBody = {
      restaurantId: restaurant._id.toString(),
      tableId: table._id.toString(),
      date: '2027-03-15',
      timeSlot: '19:00',
      guests: 2,
    };

    const first = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(bookingBody);
    expect(first.status).toBe(201);
    expect(first.body.booking.status).toBe('confirmed');

    const second = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(bookingBody);
    expect(second.status).toBe(400);
    expect(second.body.message).toMatch(/already booked/i);

    // Only one confirmed booking exists for that table/date/slot.
    const count = await Booking.countDocuments({
      table: table._id,
      timeSlot: '19:00',
      status: 'confirmed',
    });
    expect(count).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// (e) Owner update: server-controlled fields (rating) cannot be set.
// ---------------------------------------------------------------------------
describe('PUT /api/restaurants/:id (owner cannot set rating)', () => {
  test('(e) PUT with rating: 5 leaves the stored rating unchanged', async () => {
    const owner = await User.create({
      name: 'Rate Owner',
      email: 'rate-owner@example.com',
      password: 'Owner@1234',
      role: 'owner',
    });
    const ownerToken = signToken(owner);

    const restaurant = await Restaurant.create({
      name: 'Rated Place',
      cuisine: 'Italian',
      location: 'Testville',
      owner: owner._id,
      status: 'approved',
      rating: 4.5,
      reviewCount: 10,
      featured: false,
      exclusive: false,
    });

    const res = await request(app)
      .put(`/api/restaurants/${restaurant._id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ name: 'Rated Place Renamed', rating: 5, reviewCount: 999, featured: true });
    expect(res.status).toBe(200);
    // An allowed field changes...
    expect(res.body.restaurant.name).toBe('Rated Place Renamed');
    // ...but server-controlled fields do not.
    expect(res.body.restaurant.rating).toBe(4.5);
    expect(res.body.restaurant.reviewCount).toBe(10);
    expect(res.body.restaurant.featured).toBe(false);

    const reloaded = await Restaurant.findById(restaurant._id);
    expect(reloaded.rating).toBe(4.5);
    expect(reloaded.reviewCount).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// (g) Reviews: one review per user per restaurant; a duplicate must be a
// 400, never a crash. Regression test: the old catch block referenced
// `bookingId` (a const declared inside try), so a duplicate-key error
// threw ReferenceError and killed the whole server process (found live
// 2026-12-10 — duplicate review crashed the laptop backend).
// ---------------------------------------------------------------------------
describe('POST /api/restaurants/:id/reviews (duplicate review)', () => {
  test('(g) second review by the same user for the same restaurant -> 400, server stays up', async () => {
    const owner = await User.create({
      name: 'Review Owner',
      email: 'review-owner@example.com',
      password: 'Owner@1234',
      role: 'owner',
    });
    const customer = await User.create({
      name: 'Review Customer',
      email: 'review-customer@example.com',
      password: 'Customer@1234',
      role: 'customer',
    });
    const customerToken = signToken(customer);

    const restaurant = await Restaurant.create({
      name: 'Review Place',
      cuisine: 'French',
      location: 'Testville',
      owner: owner._id,
      status: 'approved',
    });

    const first = await request(app)
      .post(`/api/restaurants/${restaurant._id}/reviews`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ rating: 5, comment: 'Great food' });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post(`/api/restaurants/${restaurant._id}/reviews`)
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ rating: 4, comment: 'Trying again' });
    expect(second.status).toBe(400);
    expect(second.body.message).toMatch(/already reviewed/i);

    // The server must still answer afterwards (the old bug crashed it).
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.mongo).toBe('connected');
  });
});
