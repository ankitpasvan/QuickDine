// Jest setup file (runs BEFORE server.js is required, via jest.config.js
// `setupFiles`). It pins the environment to the LOCAL TEST database so the
// tests can never touch the dev database `quickdine`.
//
// server.js calls dotenv.config() at the top, but dotenv never overwrites
// variables that are already set — so everything set here wins over
// backend/.env.
//
// - MONGO_URI: mongodb://localhost:27017/quickdine_test (test-only database;
//   created by the tests, dropped by them in afterAll).
// - JWT_SECRET: a fixed TEST-ONLY secret. Never a real secret — the tests
//   sign their own tokens with it. The real backend/.env value is never
//   read here.
// - PORT=0: server.js calls app.listen() at require time; port 0 makes the
//   OS pick a random free port, so the tests never clash with a dev server
//   on 5000. Supertest drives the app object directly anyway.
// - REDIS_URL='': Redis is optional/fail-open; the tests run without cache.
process.env.NODE_ENV = 'test';
process.env.MONGO_URI = 'mongodb://localhost:27017/quickdine_test';
process.env.JWT_SECRET = 'quickdine-test-secret-only-never-use-in-production';
process.env.JWT_EXPIRES_IN = '2h';
process.env.PORT = '0';
process.env.REDIS_URL = '';
