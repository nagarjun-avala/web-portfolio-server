import { Request, Response, NextFunction } from "express";
import { logRedisUnavailable, redis } from "@/lib/redis";
import logger from "@/utils/logger";
import { hasSignedAdminToken } from "@/utils/requestAuth";

// ---------------------------------------------------------------------------
// Redis-backed cache middleware
//
// Usage:
//   router.get("/", redisCache(300), handler)   // 300 = TTL in seconds
//
// Cache key: method + full URL (e.g. "GET:/api/portfolio")
// On MISS: passes to next(), intercepts res.json(), stores result in Redis
// On HIT:  returns cached JSON response immediately (no DB queries)
// On REDIS DOWN: passes through to handler as if uncached (graceful degrade)
// ---------------------------------------------------------------------------

export const PORTFOLIO_CACHE_KEY = "portfolio:data";
const DEFAULT_TTL = 300; // 5 minutes

export function redisCache(ttl = DEFAULT_TTL) {
  return async (req: Request, res: Response, next: NextFunction) => {
    // Only cache GET requests. Admin requests see drafts, so they are never
    // served from, or stored in, the shared public cache.
    if (req.method !== "GET" || !redis || hasSignedAdminToken(req)) {
      res.setHeader("Cache-Control", "private, no-store");
      return next();
    }

    const key = `cache:${req.method}:${req.originalUrl}`;

    try {
      const cached = await redis.get(key);
      if (cached) {
        // Cache HIT — return immediately, no DB touched
        res.setHeader("X-Cache", "HIT");
        res.setHeader("Content-Type", "application/json");
        return res.send(cached);
      }
    } catch (err) {
      // Redis read error — fall through to handler
      logRedisUnavailable("[Redis] Cache read error:", err);
    }

    // Cache MISS — intercept res.json to store result
    res.setHeader("X-Cache", "MISS");
    const originalJson = res.json.bind(res);

    res.json = (body) => {
      // Only cache successful 200 responses
      if (res.statusCode === 200 && redis) {
        const serialized = JSON.stringify(body);
        redis
          .setex(key, ttl, serialized)
          .catch((err: Error) =>
            logRedisUnavailable("[Redis] Cache write error:", err),
          );
      }
      return originalJson(body);
    };

    next();
  };
}

// ---------------------------------------------------------------------------
// clearRedisCache — call on any mutation (PATCH/POST/PUT/DELETE)
// Clears all keys matching the pattern so stale data isn't served
// ---------------------------------------------------------------------------
export async function clearRedisCache(pattern = "cache:GET:/api/portfolio*") {
  if (!redis) return;
  try {
    // SCAN is non-blocking unlike KEYS — safe in production
    let cursor = "0";
    do {
      const [nextCursor, keys] = await redis.scan(
        cursor,
        "MATCH",
        pattern,
        "COUNT",
        100,
      );
      cursor = nextCursor;
      if (keys.length > 0) {
        await redis.del(...keys);
        logger.info(`[Redis] Cleared ${keys.length} cache key(s)`);
      }
    } while (cursor !== "0");
  } catch (err) {
    logRedisUnavailable("[Redis] Cache clear error:", err);
  }
}

// ---------------------------------------------------------------------------
// invalidateCacheAfterWrite — middleware for mutating routes
// Clears the cache once the write has finished and succeeded. Clearing before
// the write lets a request in between cache the old data again.
// ---------------------------------------------------------------------------
export function invalidateCacheAfterWrite(pattern?: string) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.on("finish", () => {
      if (res.statusCode < 400) {
        clearRedisCache(pattern).catch(() => {
          /* already logged inside */
        });
      }
    });
    next();
  };
}

// Legacy in-memory clear shim — kept so existing route imports don't break
export const clearCache = clearRedisCache;
