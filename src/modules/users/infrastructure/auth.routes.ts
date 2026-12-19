import { type RequestHandler, Router } from 'express';

import { allowPreflight } from '../../../shared/infrastructure/http/cors.middleware.js';
import { jsonBodyMiddleware } from '../../../shared/infrastructure/http/json-body.middleware.js';
import type { AccountEmailController } from './account-email.controller.js';
import type { AuthController } from './auth.controller.js';

export interface AuthRouterDependencies {
  controller: AuthController;
  // Enlaces de verificación y recuperación (spec 006)
  accountEmail: AccountEmailController;
  presessionCsrf: RequestHandler;
}

// Rutas de /auth: cada ruta encadena sus middlewares, nada con router.use (D-8 de la 001 y de la 002).
// El logout y la renovación comprueban el CSRF y resuelven la sesión en su controlador, porque pueden
// hacerlo por el refresh token
export function createAuthRouter({ controller, accountEmail, presessionCsrf }: AuthRouterDependencies): Router {
  const router = Router();
  router.get('/auth/csrf', controller.csrf);
  router.post('/auth/register', presessionCsrf, jsonBodyMiddleware, controller.register);
  router.post('/auth/login', presessionCsrf, jsonBodyMiddleware, controller.login);
  router.post('/auth/logout', controller.logout);
  router.post('/auth/refresh', controller.refresh);
  router.post('/auth/verify-email', presessionCsrf, jsonBodyMiddleware, accountEmail.verifyEmail);
  router.post('/auth/resend-verification', presessionCsrf, jsonBodyMiddleware, accountEmail.resendVerification);
  router.post('/auth/forgot-password', presessionCsrf, jsonBodyMiddleware, accountEmail.forgotPassword);
  router.post('/auth/reset-password', presessionCsrf, jsonBodyMiddleware, accountEmail.resetPassword);
  allowPreflight(router, '/auth/csrf', ['GET']);
  allowPreflight(router, '/auth/register', ['POST']);
  allowPreflight(router, '/auth/login', ['POST']);
  allowPreflight(router, '/auth/logout', ['POST']);
  allowPreflight(router, '/auth/refresh', ['POST']);
  allowPreflight(router, '/auth/verify-email', ['POST']);
  allowPreflight(router, '/auth/resend-verification', ['POST']);
  allowPreflight(router, '/auth/forgot-password', ['POST']);
  allowPreflight(router, '/auth/reset-password', ['POST']);
  return router;
}
