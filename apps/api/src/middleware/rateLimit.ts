import { NextFunction, Request, Response } from 'express';
import { redisCache } from '../lib/redis';
import { AppError } from '../lib/errors';

export function rateLimit(windowSeconds = 60, maxRequests = 120) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = `ratelimit:${req.ip}:${req.path}`;
    try {
      const currentRaw = await redisCache.get(key);
      const count = currentRaw ? parseInt(currentRaw, 10) : 0;
      if (count >= maxRequests) {
        res.setHeader('Retry-After', String(windowSeconds));
        return next(new AppError(429, 'RATE_LIMITED', 'Too many requests, please retry shortly'));
      }
      await redisCache.set(key, String(count + 1), windowSeconds);
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - (count + 1))));
      return next();
    } catch {
      // Fail open on Redis outage so rate-limiter failure does not cause total API outage
      return next();
    }
  };
}
