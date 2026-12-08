import Redis from 'ioredis';
import { env } from '../config/env';
import { chaos } from './chaos';
import { logger } from './logger';

class ResilientRedisCache {
  private client: Redis | null = null;
  private memoryFallback = new Map<string, { value: string; expiresAt: number }>();
  private connected = false;

  constructor() {
    if (env.NODE_ENV !== 'test') {
      this.init();
    }
  }

  private init() {
    try {
      this.client = new Redis(env.REDIS_URL, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        retryStrategy: (times) => (times > 3 ? null : Math.min(times * 200, 1000)),
      });
      this.client.on('ready', () => {
        this.connected = true;
      });
      this.client.on('error', (err) => {
        this.connected = false;
        logger.warn('Redis unavailable, falling back to degraded in-memory mode', {
          error: err.message,
        });
        if (err.message.includes('NOAUTH') || err.message.includes('WRONGPASS')) {
          this.client?.disconnect(false);
        }
      });
      this.client.connect().catch(() => {
        this.connected = false;
      });
    } catch {
      this.connected = false;
    }
  }

  isHealthy(): boolean {
    if (chaos.getState().simulateRedisOutage) return false;
    return this.connected;
  }

  async get(key: string): Promise<string | null> {
    if (chaos.getState().simulateRedisOutage) {
      throw new Error('SIMULATED_REDIS_OUTAGE');
    }
    if (this.client && this.connected) {
      try {
        return await this.client.get(key);
      } catch {
        this.connected = false;
      }
    }
    const entry = this.memoryFallback.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.memoryFallback.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds = 300): Promise<void> {
    if (chaos.getState().simulateRedisOutage) {
      throw new Error('SIMULATED_REDIS_OUTAGE');
    }
    if (this.client && this.connected) {
      try {
        await this.client.set(key, value, 'EX', ttlSeconds);
        return;
      } catch {
        this.connected = false;
      }
    }
    this.memoryFallback.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async setIfNotExists(key: string, value: string, ttlSeconds = 3600): Promise<boolean> {
    if (chaos.getState().simulateRedisOutage) {
      throw new Error('SIMULATED_REDIS_OUTAGE');
    }
    if (this.client && this.connected) {
      try {
        const res = await this.client.set(key, value, 'EX', ttlSeconds, 'NX');
        return res === 'OK';
      } catch {
        this.connected = false;
      }
    }
    const existing = this.memoryFallback.get(key);
    if (existing && Date.now() <= existing.expiresAt) {
      return false;
    }
    this.memoryFallback.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    return true;
  }

  async del(key: string): Promise<void> {
    if (this.client && this.connected && !chaos.getState().simulateRedisOutage) {
      try {
        await this.client.del(key);
      } catch {
        this.connected = false;
      }
    }
    this.memoryFallback.delete(key);
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
    }
  }
}

export const redisCache = new ResilientRedisCache();
