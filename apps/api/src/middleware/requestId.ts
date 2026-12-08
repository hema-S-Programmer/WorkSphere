import { NextFunction, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { logger } from '../lib/logger';
import { metrics } from '../lib/metrics';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: {
        id: string;
        email: string;
        fullName: string;
        platformRole: 'PLATFORM_ADMIN' | 'USER';
      };
      tenant?: {
        organizationId: string;
        role: 'ORG_OWNER' | 'PROJECT_MANAGER' | 'MEMBER';
      };
    }
  }
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  const incoming = req.header('x-request-id');
  const reqId = incoming && incoming.trim().length > 0 ? incoming.trim() : uuidv4();
  req.requestId = reqId;
  res.setHeader('X-Request-Id', reqId);

  const start = Date.now();
  res.on('finish', () => {
    const latencyMs = Date.now() - start;
    metrics.recordRequest(latencyMs, res.statusCode);
    logger.info('http_request', {
      requestId: reqId,
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      latencyMs,
      userId: req.user?.id,
      organizationId: req.tenant?.organizationId,
    });
  });

  next();
}
