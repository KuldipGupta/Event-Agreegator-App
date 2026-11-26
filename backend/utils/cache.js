const redis = require('redis');
const logger = require('./logger');

let client = null;
let redisAvailable = false;
let redisWarningLogged = false;

// In-memory cache fallback
const memoryCache = new Map();

const warnRedisUnavailable = (err) => {
  redisAvailable = false;
  if (!redisWarningLogged) {
    logger.warn('Redis unavailable - using in-memory cache.', err?.message ? { error: err.message } : {});
    redisWarningLogged = true;
  }
};

// Create Redis client
const initRedis = async () => {
  const redisUrl = process.env.REDIS_URL;
  const redisHost = process.env.REDIS_HOST;

  if (!redisUrl && !redisHost) {
    warnRedisUnavailable();
    return;
  }

  try {
    const socket = {
      reconnectStrategy: (retries) => {
        if (retries >= 10) {
          return new Error('Redis max retries exceeded');
        }
        return Math.min((retries + 1) * 500, 3000);
      }
    };

    client = redis.createClient(redisUrl
      ? { url: redisUrl, socket }
      : {
          socket: {
            ...socket,
            host: redisHost,
            port: Number(process.env.REDIS_PORT || 6379)
          },
          password: process.env.REDIS_PASSWORD || undefined
        });

    client.on('error', warnRedisUnavailable);

    client.on('ready', () => {
      logger.info('Redis connected successfully');
      redisAvailable = true;
      redisWarningLogged = false;
    });

    await client.connect();
    redisAvailable = client.isReady;
    if (!redisAvailable) warnRedisUnavailable();
  } catch (err) {
    warnRedisUnavailable(err);
  }
};

// Get from cache
const getCache = async (key) => {
  try {
    if (redisAvailable && client?.isReady) {
      const data = await client.get(key);
      return data ? JSON.parse(data) : null;
    }
  } catch (err) {
    warnRedisUnavailable(err);
  }
  return memoryCache.get(key) || null;
};

// Set cache with TTL (default 24 hours)
const setCache = async (key, data, ttl = 24 * 60 * 60) => {
  try {
    if (redisAvailable && client?.isReady) {
      await client.setEx(key, ttl, JSON.stringify(data));
      return;
    }
  } catch (err) {
    warnRedisUnavailable(err);
  }
  memoryCache.set(key, data);
  setTimeout(() => memoryCache.delete(key), ttl * 1000);
};

// Delete cache
const deleteCache = async (key) => {
  try {
    if (redisAvailable && client?.isReady) {
      await client.del(key);
      return;
    }
  } catch (err) {
    warnRedisUnavailable(err);
  }
  memoryCache.delete(key);
};

// Clear all cache
const clearAllCache = async () => {
  try {
    if (redisAvailable && client?.isReady) {
      await client.flushDb();
      return;
    }
  } catch (err) {
    warnRedisUnavailable(err);
  }
  memoryCache.clear();
};

// Cache key generator
const getCacheKey = (prefix, params) => {
  return `${prefix}:${JSON.stringify(params)}`;
};

// Initialize Redis on startup
initRedis();

module.exports = {
  getCache,
  setCache,
  deleteCache,
  clearAllCache,
  getCacheKey
};
