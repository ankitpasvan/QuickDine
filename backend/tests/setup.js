process.env.NODE_ENV = "test";
process.env.MONGO_URI = "mongodb://localhost:27017/quickdine_test";
process.env.JWT_SECRET = "quickdine-test-secret-only-never-use-in-production";
process.env.JWT_EXPIRES_IN = "2h";
process.env.PORT = "0";
process.env.REDIS_URL = "";
