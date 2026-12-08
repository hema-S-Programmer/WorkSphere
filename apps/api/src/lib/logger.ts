import { env } from '../config/env';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const REDACT_KEYS = new Set(['password', 'passwordHash', 'token', 'refreshToken', 'accessToken', 'secret', 'authorization']);

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACT_KEYS.has(k) ? '[REDACTED]' : redact(v);
    }
    return out;
  }
  return value;
}

function writeLog(level: LogLevel, message: string, meta?: Record<string, unknown>) {
  if (env.NODE_ENV === 'test' && level === 'debug') return;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: 'worksphere-api',
    message,
    ...(meta ? (redact(meta) as Record<string, unknown>) : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (msg: string, meta?: Record<string, unknown>) => writeLog('debug', msg, meta),
  info: (msg: string, meta?: Record<string, unknown>) => writeLog('info', msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => writeLog('warn', msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => writeLog('error', msg, meta),
};
