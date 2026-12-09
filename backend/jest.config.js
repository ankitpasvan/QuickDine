/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  // setup.js runs before any test file (and before server.js is required)
  // so the test-database env vars are pinned first. See tests/setup.js.
  setupFiles: ['<rootDir>/tests/setup.js'],
  testMatch: ['<rootDir>/tests/**/*.test.js'],
  testTimeout: 30000,
};
