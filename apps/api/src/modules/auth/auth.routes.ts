import { Router } from 'express';
import { authService, loginSchema, refreshSchema, registerSchema } from './auth.service';
import { authenticate } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';

export const authRouter = Router();

authRouter.post('/register', rateLimit(60, 20), async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);
    const result = await authService.register(input, {
      userAgent: req.header('user-agent'),
      ipAddress: req.ip,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', rateLimit(60, 30), async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);
    const result = await authService.login(input, {
      userAgent: req.header('user-agent'),
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/refresh', async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);
    const result = await authService.refresh(refreshToken, {
      userAgent: req.header('user-agent'),
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);
    const result = await authService.logout(refreshToken);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticate, async (req, res, next) => {
  try {
    const profile = await authService.me(req.user!.id);
    res.json(profile);
  } catch (err) {
    next(err);
  }
});
