// QuickDine backend integration tests (supertest + jest).
//
// Run on the LAPTOP (MongoDB must be running on localhost:27017):
//   cd backend && npm test
//
// Last run on the laptop 2026-12-10: 8 tests passed. A 9th test (duplicate
// review regression) was added after a live crash was found and fixed the
// same day — run the suite again after any controller change.
//
// Razorpay tests (added 2026-12-10, Worker 4): 20 tests in total — the 9
// original tests (with (d) updated: a new booking is 'pending_payment',
// not 'confirmed') plus 8 new runnable tests (booking pricing,
// owner/admin cannot confirm unpaid, create-order without keys -> 503,
// signature unit tests, verify with invalid signature -> 400, 3 webhook
// tests), 1 test that runs only with real Test Mode keys in backend/.env
// (real order creation) and 2 test.skip tests that need a real captured
// Test Mode payment from a manual Checkout (duplicate verify, admin
// refund). The verify API test also skips when the `razorpay` SDK is not
// installed. With no keys and the SDK installed, 17 run and 3 skip.
//
// Confirmation-email tests (added 2026-12-24): 5 more tests appended
// at the end of this file, all runnable with no SMTP credentials
// (email template units, confirmation-email claim release without
// SMTP, admin test-email auth/503). Suite total is now 28 tests (23
// before, including the 3 slug tests): with no Razorpay keys and the
// Razorpay SDK installed, 25 run and 3 skip (2 manual-Checkout
// test.skip + 1 conditional Test Mode credential test).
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
const Payment = require('../models/Payment');
const { verifyPaymentSignature } = require('../config/razorpay');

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

// ---------------------------------------------------------------------------
// Razorpay test helpers.
// ---------------------------------------------------------------------------
// setup.js pins MONGO_URI / JWT_SECRET but NOT the Razorpay vars, so they
// come from backend/.env (empty by default). Tests that need a Razorpay
// state set it explicitly and restore it afterwards — never rely on
// whatever .env happens to contain, and NEVER use a real key here: the
// values below are obviously fake, test-only strings.
// - create-order / verify / refund with no keys -> 503 (keys absent).
// - Signature tests set fake keys/secrets in-process only.
// - The Razorpay SDK (`razorpay` in package.json) must be installed for
//   verifyPayment's client check to pass: without it getRazorpayClient()
//   returns null and /verify answers 503 before the signature is even
//   checked. The API-level verify test therefore runs only when the SDK
//   resolves and is skipped otherwise (run `npm install` on the laptop).
const RAZORPAY_ENV_VARS = ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'];
const savedRazorpayEnv = {};
for (const key of RAZORPAY_ENV_VARS) savedRazorpayEnv[key] = process.env[key];
const restoreRazorpayEnv = () => {
  for (const key of RAZORPAY_ENV_VARS) {
    if (savedRazorpayEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedRazorpayEnv[key];
  }
};
// Fake, test-only Razorpay credentials. NOT real keys — they only have to
// be non-empty so isRazorpayConfigured() is true and the signature path
// is reached; no request ever leaves the process with them.
const TEST_RAZORPAY_KEY_ID = 'rzp_test_fake_key_id_for_tests_only';
const TEST_RAZORPAY_KEY_SECRET = 'test-only-fake-razorpay-secret-never-a-real-key';
const TEST_WEBHOOK_SECRET = 'test-only-fake-webhook-secret-never-a-real-secret';
const setTestRazorpayKeys = () => {
  process.env.RAZORPAY_KEY_ID = TEST_RAZORPAY_KEY_ID;
  process.env.RAZORPAY_KEY_SECRET = TEST_RAZORPAY_KEY_SECRET;
};

let razorpaySdkAvailable = false;
try {
  require.resolve('razorpay');
  razorpaySdkAvailable = true;
} catch (err) {
  razorpaySdkAvailable = false;
}
const testWithSdk = razorpaySdkAvailable ? test : test.skip;

// Real Test Mode keys present (from backend/.env)? Only then do the
// tests that call the live Razorpay Test Mode API run; otherwise they
// SKIP. Never set real keys in this file.
const hasRazorpayKeys = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
const describeWithKeys = hasRazorpayKeys ? describe : describe.skip;

// Mirrors bookingController.getBookingFeePerGuest(): the fee the server
// will charge, from the same env var (default Rs 199/guest).
const expectedFeePerGuest = () => {
  const raw = Number(process.env.BOOKING_FEE_PER_GUEST);
  if (!process.env.BOOKING_FEE_PER_GUEST || Number.isNaN(raw) || raw < 1) return 199;
  return raw;
};

// Shared fixture for the booking/payment tests: an approved restaurant
// owned by `owner`, one available table (capacity 4), and a customer.
const createBookingFixture = async () => {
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
  return {
    owner,
    ownerToken: signToken(owner),
    customer,
    customerToken: signToken(customer),
    restaurant,
    table,
  };
};

const bookTable = (customerToken, restaurant, table, guests = 2, date = '2027-03-15', timeSlot = '19:00') =>
  request(app)
    .post('/api/bookings')
    .set('Authorization', `Bearer ${customerToken}`)
    .send({
      restaurantId: restaurant._id.toString(),
      tableId: table._id.toString(),
      date,
      timeSlot,
      guests,
    });

beforeAll(async () => {
  await waitForMongo();
  // Guard: never run these tests against anything but the test database.
  expect(mongoose.connection.name).toBe('quickdine_test');
});

beforeEach(async () => {
  // Each test starts from the Razorpay env the process loaded with
  // (backend/.env via server.js dotenv) — tests that mutate Razorpay env
  // restore it in `finally` and this reset, so no test leaks fake keys,
  // a fake webhook secret, or a deleted key into the next test.
  restoreRazorpayEnv();
  await Promise.all([
    User.deleteMany({}),
    Restaurant.deleteMany({}),
    Table.deleteMany({}),
    Booking.deleteMany({}),
    Review.deleteMany({}),
    Payment.deleteMany({}),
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
    // A new booking is NOT confirmed yet: it waits for Razorpay payment.
    expect(first.body.booking.status).toBe('pending_payment');

    const second = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(bookingBody);
    expect(second.status).toBe(400);
    expect(second.body.message).toMatch(/already booked/i);

    // Only one pending_payment booking exists for that table/date/slot —
    // a pending_payment booking still blocks the slot until it expires.
    const count = await Booking.countDocuments({
      table: table._id,
      timeSlot: '19:00',
      status: 'pending_payment',
    });
    expect(count).toBe(1);
    const total = await Booking.countDocuments({ table: table._id, timeSlot: '19:00' });
    expect(total).toBe(1);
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

// ---------------------------------------------------------------------------
// Razorpay booking lifecycle: pricing is computed server-side at creation.
// ---------------------------------------------------------------------------
describe('POST /api/bookings (Razorpay pricing + pending_payment)', () => {
  test('booking creation: totalAmount = guests x fee, status pending_payment, expiry in the future, paymentStatus unpaid', async () => {
    const { customerToken, restaurant, table } = await createBookingFixture();
    const guests = 3;

    const res = await bookTable(customerToken, restaurant, table, guests);
    expect(res.status).toBe(201);
    const fee = expectedFeePerGuest();
    expect(res.body.booking.status).toBe('pending_payment');
    expect(res.body.booking.totalAmount).toBe(guests * fee);
    expect(res.body.booking.paymentStatus).toBe('unpaid');
    expect(new Date(res.body.booking.paymentExpiresAt).getTime()).toBeGreaterThan(Date.now());

    // Same facts, read back from the database (not just the response).
    const saved = await Booking.findById(res.body.booking._id);
    expect(saved).toBeTruthy();
    expect(saved.status).toBe('pending_payment');
    expect(saved.totalAmount).toBe(guests * fee);
    expect(saved.paymentStatus).toBe('unpaid');
    expect(saved.paymentExpiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  test('owner/admin cannot confirm an unpaid booking -> 400', async () => {
    const { ownerToken, customerToken, restaurant, table } = await createBookingFixture();
    const created = await bookTable(customerToken, restaurant, table, 2);
    expect(created.status).toBe(201);
    expect(created.body.booking.status).toBe('pending_payment');
    const bookingId = created.body.booking._id;

    // The restaurant owner tries to confirm without any captured payment.
    const asOwner = await request(app)
      .put(`/api/bookings/${bookingId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'confirmed' });
    expect(asOwner.status).toBe(400);
    expect(asOwner.body.message).toMatch(/captured payment/i);

    // An admin cannot confirm it either — only Razorpay capture confirms.
    const admin = await User.create({
      name: 'Test Admin',
      email: 'test-admin@example.com',
      password: 'Admin@1234',
      role: 'admin',
    });
    const asAdmin = await request(app)
      .put(`/api/bookings/${bookingId}/status`)
      .set('Authorization', `Bearer ${signToken(admin)}`)
      .send({ status: 'confirmed' });
    expect(asAdmin.status).toBe(400);
    expect(asAdmin.body.message).toMatch(/captured payment/i);

    // The booking is still waiting for payment.
    const reloaded = await Booking.findById(bookingId);
    expect(reloaded.status).toBe('pending_payment');
    expect(reloaded.paymentStatus).toBe('unpaid');
  });
});

// ---------------------------------------------------------------------------
// create-order without Razorpay keys configured -> 503.
// ---------------------------------------------------------------------------
describe('POST /api/payments/create-order (no Razorpay keys)', () => {
  test('create-order without Razorpay keys -> 503 and no Payment is created', async () => {
    const { customerToken, restaurant, table } = await createBookingFixture();
    const created = await bookTable(customerToken, restaurant, table, 2);
    expect(created.status).toBe(201);
    const bookingId = created.body.booking._id;

    // Keys absent whatever backend/.env contains: delete them for this test.
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    try {
      const res = await request(app)
        .post('/api/payments/create-order')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ bookingId });
      expect(res.status).toBe(503);
      expect(res.body.message).toMatch(/not configured/i);
      expect(await Payment.countDocuments({ booking: bookingId })).toBe(0);
    } finally {
      restoreRazorpayEnv();
    }
  });
});

// ---------------------------------------------------------------------------
// Signature verification — pure unit tests, no Razorpay, no database.
// ---------------------------------------------------------------------------
describe('verifyPaymentSignature (unit)', () => {
  test('valid HMAC vector -> true; tampered / wrong secret / empty / wrong payment -> false', () => {
    const secret = TEST_RAZORPAY_KEY_SECRET;
    const orderId = 'order_test123';
    const paymentId = 'pay_test456';
    const valid = crypto
      .createHmac('sha256', secret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(verifyPaymentSignature(orderId, paymentId, valid, secret)).toBe(true);

    // Tampered signature (last hex digit flipped).
    const tampered = valid.slice(0, -1) + (valid.slice(-1) === 'a' ? 'b' : 'a');
    expect(verifyPaymentSignature(orderId, paymentId, tampered, secret)).toBe(false);
    // Right signature, wrong secret.
    expect(verifyPaymentSignature(orderId, paymentId, valid, 'wrong-secret')).toBe(false);
    // Empty inputs.
    expect(verifyPaymentSignature(orderId, paymentId, '', secret)).toBe(false);
    expect(verifyPaymentSignature('', paymentId, valid, secret)).toBe(false);
    expect(verifyPaymentSignature(orderId, paymentId, valid, '')).toBe(false);
    // Non-string input never throws, just fails.
    expect(verifyPaymentSignature(orderId, paymentId, null, secret)).toBe(false);
    expect(verifyPaymentSignature(orderId, paymentId, undefined, secret)).toBe(false);
    // Signature for a different payment id does not verify.
    expect(verifyPaymentSignature(orderId, 'pay_other', valid, secret)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// POST /api/payments/verify with an invalid signature -> 400, without
// ever touching Razorpay (the signature check runs before any fetch).
// Needs the Razorpay SDK installed: without it the endpoint answers 503
// ("not configured") before the signature is checked, so this test is
// skipped when the SDK cannot be resolved (run `npm install`).
// ---------------------------------------------------------------------------
describe('POST /api/payments/verify (invalid signature)', () => {
  testWithSdk('invalid signature -> 400, booking stays pending_payment', async () => {
    const { customerToken, restaurant, table } = await createBookingFixture();
    const created = await bookTable(customerToken, restaurant, table, 2);
    expect(created.status).toBe(201);
    const bookingId = created.body.booking._id;

    setTestRazorpayKeys();
    try {
      const res = await request(app)
        .post('/api/payments/verify')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          razorpay_order_id: 'order_test123',
          razorpay_payment_id: 'pay_test456',
          razorpay_signature: 'invalid-signature',
          bookingId,
        });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/invalid payment signature/i);

      const reloaded = await Booking.findById(bookingId);
      expect(reloaded.status).toBe('pending_payment');
      expect(reloaded.paymentStatus).toBe('unpaid');
    } finally {
      restoreRazorpayEnv();
    }
  });
});

// ---------------------------------------------------------------------------
// POST /api/payments/webhook — signature is HMAC-SHA256 over the RAW
// request body with RAZORPAY_WEBHOOK_SECRET. These tests compute the
// signature locally; Razorpay is never contacted.
// ---------------------------------------------------------------------------
describe('POST /api/payments/webhook', () => {
  const signWebhook = (rawBody, secret) =>
    crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const postWebhook = (rawBody, signature) => {
    const req = request(app)
      .post('/api/payments/webhook')
      .set('Content-Type', 'application/json');
    if (signature !== undefined) req.set('X-Razorpay-Signature', signature);
    return req.send(rawBody);
  };

  beforeEach(() => {
    process.env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
  });
  afterEach(() => {
    restoreRazorpayEnv();
  });

  test('invalid signature -> 400', async () => {
    const raw = JSON.stringify({ event: 'payment.captured', payload: {} });
    const res = await postWebhook(raw, 'invalid-signature');
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/invalid webhook signature/i);
  });

  test('valid signature + unknown event type -> 200 ignored', async () => {
    const raw = JSON.stringify({ event: 'subscription.created', payload: {} });
    const res = await postWebhook(raw, signWebhook(raw, TEST_WEBHOOK_SECRET));
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toMatch(/ignored/i);
  });

  test('no webhook secret configured -> 503', async () => {
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    const raw = JSON.stringify({ event: 'payment.captured', payload: {} });
    const res = await postWebhook(raw, 'whatever');
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/not configured/i);
  });
});

// ---------------------------------------------------------------------------
// Tests that need REAL Razorpay Test Mode keys (backend/.env). They SKIP
// when the keys are absent — they are NOT failures. Add Test Mode keys
// (see RAZORPAY_SETUP.md), restart, and they run against the Test Mode
// API. No real money moves in Test Mode.
// ---------------------------------------------------------------------------
describeWithKeys('POST /api/payments/create-order (real Test Mode keys)', () => {
  test('create-order with Test Mode keys -> 201 with a real Razorpay order', async () => {
    const { customerToken, restaurant, table } = await createBookingFixture();
    const created = await bookTable(customerToken, restaurant, table, 2);
    expect(created.status).toBe(201);
    const bookingId = created.body.booking._id;
    const totalAmount = created.body.booking.totalAmount;

    const res = await request(app)
      .post('/api/payments/create-order')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ bookingId });
    expect(res.status).toBe(201);
    expect(res.body.orderId).toMatch(/^order_/);
    // Razorpay order amount is paise: totalAmount (rupees) x 100.
    expect(res.body.amount).toBe(totalAmount * 100);
    expect(res.body.currency).toBe('INR');
    expect(res.body.keyId).toBe(process.env.RAZORPAY_KEY_ID);

    const saved = await Payment.findOne({ booking: bookingId });
    expect(saved).toBeTruthy();
    expect(saved.status).toBe('created');
    expect(saved.razorpayOrderId).toBe(res.body.orderId);
  });
});

// These two need a real captured Test Mode payment, which only a manual
// Razorpay Checkout (browser) can produce — there is no API-only way to
// capture one. They are test.skip on purpose: un-skip them only after
// completing a manual Test Mode Checkout (checklist in RAZORPAY_SETUP.md)
// so a captured payment exists in the test database, then run the suite.
describe('Razorpay Test Mode (manual Checkout required — skipped)', () => {
  test.skip('duplicate verify of a captured Test Mode payment is idempotent', async () => {
    const captured = await Payment.findOne({ status: 'captured' }).populate('booking');
    if (!captured) {
      throw new Error(
        'No captured Test Mode payment found — complete a manual Checkout first (see RAZORPAY_SETUP.md)'
      );
    }
    const user = await User.findById(captured.booking.user);
    const customerToken = signToken(user);
    const signature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${captured.razorpayOrderId}|${captured.razorpayPaymentId}`)
      .digest('hex');
    const body = {
      razorpay_order_id: captured.razorpayOrderId,
      razorpay_payment_id: captured.razorpayPaymentId,
      razorpay_signature: signature,
      bookingId: captured.booking._id.toString(),
    };
    const first = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(body);
    expect(first.status).toBe(200);
    const second = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(body);
    expect(second.status).toBe(200);
    expect(second.body.message).toMatch(/already verified/i);

    const booking = await Booking.findById(captured.booking._id);
    expect(booking.status).toBe('confirmed');
    expect(booking.paymentStatus).toBe('paid');
  });

  test.skip('admin refund of a captured Test Mode payment -> 200, refund initiated', async () => {
    const captured = await Payment.findOne({ status: 'captured' });
    if (!captured) {
      throw new Error(
        'No captured Test Mode payment found — complete a manual Checkout first (see RAZORPAY_SETUP.md)'
      );
    }
    const admin = await User.create({
      name: 'Test Admin',
      email: 'test-admin@example.com',
      password: 'Admin@1234',
      role: 'admin',
    });
    const res = await request(app)
      .post(`/api/payments/${captured._id}/refund`)
      .set('Authorization', `Bearer ${signToken(admin)}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.refundStatus).toBe('initiated');
    expect(res.body.payment.status).toBe('refund_initiated');
  });
});

// ---------------------------------------------------------------------------
// Slug restaurant URLs — regression test for the live bug found 2026-12-10:
// opening /restaurant/kuro-omakase showed "Cast to ObjectId failed for
// value kuro-omakase" because only getRestaurantById resolved slugs —
// the tables/menu/reviews endpoints and booking/waitlist/review creation
// all used findById directly on the slug and 500'd.
// ---------------------------------------------------------------------------
describe('Slug restaurant URLs (kuro-omakase CastError regression)', () => {
  test('GET detail, tables, menu, reviews all return 200 for a slug', async () => {
    const owner = await User.create({
      name: 'Slug Owner',
      email: 'slug-owner@example.com',
      password: 'Owner@1234',
      role: 'owner',
    });
    const restaurant = await Restaurant.create({
      name: 'Slug Bistro',
      slug: 'slug-bistro',
      cuisine: 'Japanese',
      location: 'Testville',
      owner: owner._id,
      status: 'approved',
    });
    await Table.create({
      restaurant: restaurant._id,
      tableNumber: 1,
      capacity: 4,
      type: 'Indoor',
      status: 'available',
    });

    const detail = await request(app).get('/api/restaurants/slug-bistro');
    expect(detail.status).toBe(200);
    expect(detail.body.restaurant.slug).toBe('slug-bistro');

    const tables = await request(app).get('/api/restaurants/slug-bistro/tables');
    expect(tables.status).toBe(200);
    expect(tables.body.count).toBe(1);

    const menu = await request(app).get('/api/restaurants/slug-bistro/menu');
    expect(menu.status).toBe(200);

    const reviews = await request(app).get('/api/restaurants/slug-bistro/reviews');
    expect(reviews.status).toBe(200);
  });

  test('POST /api/bookings accepts a slug restaurantId and creates pending_payment', async () => {
    const owner = await User.create({
      name: 'Slug Book Owner',
      email: 'slug-book-owner@example.com',
      password: 'Owner@1234',
      role: 'owner',
    });
    const customer = await User.create({
      name: 'Slug Book Customer',
      email: 'slug-book-customer@example.com',
      password: 'Customer@1234',
      role: 'customer',
    });
    const restaurant = await Restaurant.create({
      name: 'Slug Book Bistro',
      slug: 'slug-book-bistro',
      cuisine: 'Japanese',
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

    const res = await request(app)
      .post('/api/bookings')
      .set('Authorization', `Bearer ${signToken(customer)}`)
      .send({
        restaurantId: 'slug-book-bistro',
        tableId: table._id.toString(),
        date: '2027-03-20',
        timeSlot: '19:00',
        guests: 2,
      });
    expect(res.status).toBe(201);
    expect(res.body.booking.status).toBe('pending_payment');
    // The booking response populates the restaurant (object with _id),
    // so accept either the populated object or the raw id.
    const bookedRestaurantId =
      res.body.booking.restaurant && typeof res.body.booking.restaurant === 'object'
        ? res.body.booking.restaurant._id
        : res.body.booking.restaurant;
    expect(bookedRestaurantId).toBe(restaurant._id.toString());
  });

  test('POST /api/waitlist and POST /api/restaurants/:slug/reviews accept a slug', async () => {
    const owner = await User.create({
      name: 'Slug WL Owner',
      email: 'slug-wl-owner@example.com',
      password: 'Owner@1234',
      role: 'owner',
    });
    const customer = await User.create({
      name: 'Slug WL Customer',
      email: 'slug-wl-customer@example.com',
      password: 'Customer@1234',
      role: 'customer',
    });
    await Restaurant.create({
      name: 'Slug WL Bistro',
      slug: 'slug-wl-bistro',
      cuisine: 'Japanese',
      location: 'Testville',
      owner: owner._id,
      status: 'approved',
    });

    const wl = await request(app)
      .post('/api/waitlist')
      .set('Authorization', `Bearer ${signToken(customer)}`)
      .send({ restaurantId: 'slug-wl-bistro', date: '2027-03-20', timeSlot: '19:00', guests: 2 });
    expect(wl.status).toBe(201);

    const review = await request(app)
      .post('/api/restaurants/slug-wl-bistro/reviews')
      .set('Authorization', `Bearer ${signToken(customer)}`)
      .send({ rating: 5, comment: 'Great food' });
    expect(review.status).toBe(201);
  });
});

// ---------------------------------------------------------------------------
// Confirmation email (added 2026-12-24).
// Same env hygiene as the Razorpay tests above: every test that needs
// an SMTP state sets or clears it explicitly and restores the loaded
// values afterwards — never rely on whatever backend/.env happens to
// contain, and never use a real credential here.
// ---------------------------------------------------------------------------
const {
  renderBookingConfirmationEmail,
  renderBookingCancellationEmail,
  sendBookingConfirmationEmail,
} = require('../utils/bookingEmail');
const SMTP_ENV_VARS = [
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
];
const savedSmtpEnv = {};
for (const key of SMTP_ENV_VARS) savedSmtpEnv[key] = process.env[key];
const restoreSmtpEnv = () => {
  for (const key of SMTP_ENV_VARS) {
    if (savedSmtpEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedSmtpEnv[key];
  }
};
const clearEnvVars = (keys) => {
  for (const key of keys) delete process.env[key];
};

// Shared plain-object fixture for the pure email renderers (no DB).
const emailFixture = () => ({
  user: { name: 'Book Customer', email: 'book-customer@example.com' },
  booking: {
    _id: '507f1f77bcf86cd799439011',
    date: new Date('2026-12-26T00:00:00.000Z'),
    timeSlot: '19:00',
    guests: 2,
    totalAmount: 398,
    status: 'confirmed',
  },
  restaurant: { name: 'Test Bistro', location: 'Testville' },
  table: { tableNumber: 7, type: 'Indoor' },
  payment: { amount: 398, status: 'captured', refundStatus: 'none' },
});

// ---------------------------------------------------------------------------
// (a) Email templates — pure unit tests, no DB, no SMTP.
// ---------------------------------------------------------------------------
describe('booking email templates (unit)', () => {
  test('confirmation render contains restaurant, formatted date, time, guests, amount, payment provider and booking id in html and text', () => {
    const { subject, html, text } = renderBookingConfirmationEmail(emailFixture());

    expect(subject).toMatch(/booking confirmed/i);
    expect(subject).toContain('Test Bistro');
    for (const body of [html, text]) {
      expect(body).toContain('Book Customer');
      expect(body).toContain('Test Bistro');
      expect(body).toContain('Testville');
      // en-IN formatted date (26 Dec 2026 is a Saturday).
      expect(body).toContain('Sat, 26 Dec 2026');
      expect(body).toContain('19:00');
      expect(body).toContain('Guests');
      expect(body).toContain('Table 7');
      expect(body).toContain('Rs 398');
      expect(body).toContain('Razorpay');
      expect(body).toContain('507f1f77bcf86cd799439011');
    }
  });

  test('confirmation render escapes HTML in interpolated strings', () => {
    const fixture = emailFixture();
    fixture.restaurant = {
      name: '<script>alert(1)</script> Bistro',
      location: 'Testville <b>North</b>',
    };
    fixture.user = { name: '<b>Evil</b>', email: 'evil@example.com' };

    const { html, text } = renderBookingConfirmationEmail(fixture);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; Bistro');
    expect(html).not.toContain('<b>Evil</b>');
    expect(html).toContain('&lt;b&gt;Evil&lt;/b&gt;');
    // The plain-text version mirrors the content unescaped.
    expect(text).toContain('<script>alert(1)</script> Bistro');
  });

  test('cancellation render refund line follows the payment state', () => {
    // Refund already initiated -> "Refund initiated ..." in both bodies.
    const initiated = emailFixture();
    initiated.payment = {
      amount: 398,
      status: 'refund_initiated',
      refundStatus: 'initiated',
    };
    const initiatedMail = renderBookingCancellationEmail(initiated);
    expect(initiatedMail.subject).toMatch(/booking cancelled/i);
    for (const body of [initiatedMail.html, initiatedMail.text]) {
      expect(body).toContain('Test Bistro');
      expect(body).toContain('Rs 398');
      expect(body).toContain('Razorpay');
      expect(body).toMatch(/Refund initiated to your original payment method/);
    }

    // Refund processed also reports the refund.
    const processed = emailFixture();
    processed.payment = {
      amount: 398,
      status: 'refunded',
      refundStatus: 'processed',
    };
    expect(renderBookingCancellationEmail(processed).text).toMatch(
      /Refund initiated to your original payment method/
    );

    // Captured but no refund state yet -> refund will be processed.
    const captured = emailFixture();
    const capturedMail = renderBookingCancellationEmail(captured);
    for (const body of [capturedMail.html, capturedMail.text]) {
      expect(body).toMatch(/refund will be processed to your original payment method/i);
      expect(body).not.toMatch(/Refund initiated/);
    }

    // No payment -> no refund line at all.
    const unpaid = emailFixture();
    unpaid.payment = null;
    const unpaidMail = renderBookingCancellationEmail(unpaid);
    for (const body of [unpaidMail.html, unpaidMail.text]) {
      expect(body).not.toMatch(/refund/i);
    }

    // A payment that never captured -> still no refund line.
    const failed = emailFixture();
    failed.payment = { amount: 398, status: 'failed', refundStatus: 'none' };
    expect(renderBookingCancellationEmail(failed).text).not.toMatch(/refund/i);
  });
});

// ---------------------------------------------------------------------------
// (b) Confirmation email without SMTP: send fails safe and the atomic
// claim is RELEASED, so the email can still go out once SMTP is set.
// ---------------------------------------------------------------------------
describe('sendBookingConfirmationEmail (no SMTP configured)', () => {
  test('returns false and leaves confirmationEmailSentAt null (claim released)', async () => {
    const { customer, restaurant, table } = await createBookingFixture();
    const booking = await Booking.create({
      user: customer._id,
      restaurant: restaurant._id,
      table: table._id,
      date: new Date('2027-03-15T00:00:00.000Z'),
      timeSlot: '19:00',
      guests: 2,
      status: 'confirmed',
      totalAmount: 398,
      paymentStatus: 'paid',
    });
    expect(booking.confirmationEmailSentAt).toBeNull();

    clearEnvVars(SMTP_ENV_VARS);
    try {
      const sent = await sendBookingConfirmationEmail(booking._id);
      expect(sent).toBe(false);

      // The claim must have been released — not stamped as sent.
      const reloaded = await Booking.findById(booking._id);
      expect(reloaded.confirmationEmailSentAt).toBeNull();

      // A second attempt behaves the same (never throws, never stamps).
      const sentAgain = await sendBookingConfirmationEmail(booking._id);
      expect(sentAgain).toBe(false);
      const reloadedAgain = await Booking.findById(booking._id);
      expect(reloadedAgain.confirmationEmailSentAt).toBeNull();
    } finally {
      restoreSmtpEnv();
    }
  });
});

// ---------------------------------------------------------------------------
// (c) Admin test-email: admin-only, and 503 (never fake success) when
// SMTP is not configured.
// ---------------------------------------------------------------------------
describe('POST /api/admin/test-email', () => {
  test('no token -> 401, customer -> 403, admin with SMTP unset -> 503', async () => {
    const admin = await User.create({
      name: 'Test Admin',
      email: 'test-admin@example.com',
      password: 'Admin@1234',
      role: 'admin',
    });
    const customer = await User.create({
      name: 'Test Customer',
      email: 'test-customer@example.com',
      password: 'Customer@1234',
      role: 'customer',
    });

    const noToken = await request(app).post('/api/admin/test-email').send({});
    expect(noToken.status).toBe(401);

    const asCustomer = await request(app)
      .post('/api/admin/test-email')
      .set('Authorization', `Bearer ${signToken(customer)}`)
      .send({});
    expect(asCustomer.status).toBe(403);

    clearEnvVars(SMTP_ENV_VARS);
    try {
      const asAdmin = await request(app)
        .post('/api/admin/test-email')
        .set('Authorization', `Bearer ${signToken(admin)}`)
        .send({});
      expect(asAdmin.status).toBe(503);
      expect(asAdmin.body.success).toBe(false);
      expect(asAdmin.body.message).toMatch(/SMTP is not configured/);
    } finally {
      restoreSmtpEnv();
    }
  });
});

