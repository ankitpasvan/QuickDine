// Optional Redis client — cache-aside for restaurant lists / details / tables.
// Fail-open by design: if Redis is not configured or is down, every helper
// resolves to null / no-op and the app keeps working straight from MongoDB.
// Nothing in the request path ever awaits a Redis connection at startup.

const { createClient } = require('redis');

const CACHE_TTL_SECONDS = 60; // short TTL: listings change when owners/admins act

let client = null;
let ready = false;

const cacheKey = (part) => `qd:${part}`;
const listKey = (query) => cacheKey(`restaurants:list:${JSON.stringify(query || {})}`);
const detailKey = (id) => cacheKey(`restaurants:${id}`);
const tablesKey = (id) => cacheKey(`restaurants:${id}:tables`);

async function initRedis() {
  const url = process.env.REDIS_URL;
  if (!url) {
    console.log('Redis not configured (REDIS_URL unset) — running without cache');
    return null;
  }
  try {
    client = createClient({
      url,
      socket: {
        connectTimeout: 2000,
        // Do not retry forever: one failed attempt, then give up and run uncached.
        reconnectStrategy: () => false,
      },
      disableOfflineQueue: true,
    });
    // Never let an async Redis error crash the process.
    client.on('error', (err) => {
      ready = false;
      console.warn('Redis error (continuing without cache):', err.message);
    });
    await client.connect();
    ready = true;
    console.log('Redis connected:', url);
  } catch (err) {
    ready = false;
    client = null;
    console.warn('Redis unavailable (continuing without cache):', err.message);
  }
  return client;
}

const isRedisReady = () => ready && !!client;

async function getCache(key) {
  if (!isRedisReady()) return null;
  try {
    const raw = await client.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null; // fail-open: a cache read error is never a request error
  }
}

async function setCache(key, value, ttlSeconds = CACHE_TTL_SECONDS) {
  if (!isRedisReady()) return;
  try {
    await client.setEx(key, ttlSeconds, JSON.stringify(value));
  } catch {
    // fail-open: ignore cache write errors
  }
}

// Invalidate everything cached about restaurants. List keys are dynamic
// (one per filter combination), so they are found with a scan of the
// `qd:restaurants:list:*` namespace — fine at this app's scale.
async function invalidateRestaurantCache(restaurantId) {
  if (!isRedisReady()) return;
  try {
    const listKeys = await client.keys(cacheKey('restaurants:list:*'));
    const keys = [...listKeys];
    if (restaurantId) {
      keys.push(detailKey(restaurantId), tablesKey(restaurantId));
    }
    if (keys.length > 0) await client.del(keys);
  } catch {
    // fail-open
  }
}

module.exports = {
  initRedis,
  isRedisReady,
  getCache,
  setCache,
  invalidateRestaurantCache,
  listKey,
  detailKey,
  tablesKey,
};
