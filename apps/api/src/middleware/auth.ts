import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { UnauthorizedError } from '../lib/errors';

export interface AccessTokenPayload {
  sub: string;
  email: string;
  fullName: string;
  platformRole: 'PLATFORM_ADMIN' | 'USER';
  type: 'access';
}

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.header('authorization');
  let token: string | undefined;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (typeof req.query.token === 'string' && req.path.endsWith('/stream')) {
    // EventSource cannot set Authorization headers, so SSE stream accepts query token
    token = req.query.token;
  }

  if (!token) {
    return next(new UnauthorizedError('Missing or malformed authorization token'));
  }

  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
    if (decoded.type !== 'access') {
      return next(new UnauthorizedError('Invalid token type'));
    }
    req.user = {
      id: decoded.sub,
      email: decoded.email,
      fullName: decoded.fullName,
      platformRole: decoded.platformRole,
    };
    return next();
  } catch {
    return next(new UnauthorizedError('Access token is invalid or expired'));
  }
}
