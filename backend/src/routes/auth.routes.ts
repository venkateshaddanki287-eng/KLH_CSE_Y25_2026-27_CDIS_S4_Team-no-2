import { Router } from 'express';
import type { SqlDatabase } from '../db/types.js';
import {
  demoLoginSchema,
  demoSignupSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  switchOrganizationSchema,
  updateUserSchema,
} from '../lib/validation.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { createRequireAuth } from '../middleware/auth.js';
import { authService } from '../services/auth.service.js';
import { datasetService } from '../services/dataset.service.js';

export function createAuthRouter(db: SqlDatabase): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 120 });

  router.post('/auth/register', authLimiter, async (req, res, next) => {
    try {
      const input = registerSchema.parse(req.body);
      const result = await authService.register(db, input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', authLimiter, async (req, res, next) => {
    try {
      const input = loginSchema.parse(req.body);
      const result = await authService.login(db, input);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/demo', authLimiter, async (_req, res, next) => {
    try {
      const result = await authService.tryDemo(db);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/demo-login', authLimiter, async (req, res, next) => {
    try {
      const input = demoLoginSchema.parse(req.body);
      const result = await authService.demoLogin(db, input.email);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/demo-signup', authLimiter, async (req, res, next) => {
    try {
      const input = demoSignupSchema.parse(req.body);
      const result = await authService.demoSignup(db, input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/forgot-password', authLimiter, async (req, res, next) => {
    try {
      const input = forgotPasswordSchema.parse(req.body);
      const result = await authService.requestPasswordReset(db, input.email);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/reset-password', authLimiter, async (req, res, next) => {
    try {
      const input = resetPasswordSchema.parse(req.body);
      await authService.resetPassword(db, input.token, input.newPassword);
      res.json({ ok: true, message: 'Password updated. Please sign in.' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout', requireAuth, async (_req, res, next) => {
    try {
      if (res.locals.authToken) {
        await authService.logout(db, res.locals.authToken);
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/bootstrap', requireAuth, async (_req, res, next) => {
    try {
      const auth = res.locals.auth!;
      const payload = await datasetService.buildBootstrap(db, auth.userId, auth.activeOrganizationId);
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/switch-organization', requireAuth, async (req, res, next) => {
    try {
      const auth = res.locals.auth!;
      const input = switchOrganizationSchema.parse(req.body);
      const payload = await authService.switchOrganization(
        db,
        auth.sessionId,
        auth.userId,
        input.organizationId,
      );
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, (_req, res) => {
    res.json({ user: res.locals.auth!.user });
  });

  router.patch('/me', requireAuth, async (req, res, next) => {
    try {
      const auth = res.locals.auth!;
      const input = updateUserSchema.parse(req.body);
      const user = await authService.updateCurrentUser(db, auth.userId, input);
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
