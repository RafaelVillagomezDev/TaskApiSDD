import type { RequestHandler } from 'express';

import { parseOrThrow } from '../../../shared/infrastructure/http/request-validation.helper.js';
import { sendSuccess } from '../../../shared/infrastructure/http/response-envelope.helper.js';
import type { RequestEmailVerificationUseCase } from '../application/request-email-verification.use-case.js';
import type { RequestPasswordResetUseCase } from '../application/request-password-reset.use-case.js';
import type { ResetPasswordUseCase } from '../application/reset-password.use-case.js';
import type { VerifyEmailUseCase } from '../application/verify-email.use-case.js';
import { type AuthBodySchemas, resetPasswordBodySchema, verifyEmailBodySchema } from './user.schema.js';

// Respuestas idénticas exista o no la cuenta (RF-11 y RF-15 de la 006)
const RESEND_VERIFICATION_MESSAGE =
  'Si el email pertenece a una cuenta pendiente de verificar, recibirás un enlace en unos minutos';
const FORGOT_PASSWORD_MESSAGE =
  'Si el email pertenece a una cuenta, recibirás un enlace para restablecer la contraseña en unos minutos';

// Traduce HTTP ↔ casos de uso de los enlaces que llegan por email (spec 006; plan de la 006, D-10). Ninguna ruta
// abre sesión ni pone cookies
export class AccountEmailController {
  constructor(
    private readonly verifyEmailUseCase: VerifyEmailUseCase,
    private readonly requestEmailVerification: RequestEmailVerificationUseCase,
    private readonly requestPasswordReset: RequestPasswordResetUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    // Construidos al arrancar según el modo de Turnstile (plan de la 005, D-11)
    private readonly schemas: AuthBodySchemas,
  ) {}

  verifyEmail: RequestHandler = async (req, res) => {
    const input = parseOrThrow(verifyEmailBodySchema, req.body);
    await this.verifyEmailUseCase.execute(input);
    sendSuccess(res, 200, 'Email verificado: ya puedes iniciar sesión', null);
  };

  resendVerification: RequestHandler = async (req, res) => {
    const input = parseOrThrow(this.schemas.emailRequestBodySchema, req.body);
    await this.requestEmailVerification.execute(input);
    sendSuccess(res, 200, RESEND_VERIFICATION_MESSAGE, null);
  };

  forgotPassword: RequestHandler = async (req, res) => {
    const input = parseOrThrow(this.schemas.emailRequestBodySchema, req.body);
    await this.requestPasswordReset.execute(input);
    sendSuccess(res, 200, FORGOT_PASSWORD_MESSAGE, null);
  };

  resetPassword: RequestHandler = async (req, res) => {
    const input = parseOrThrow(resetPasswordBodySchema, req.body);
    await this.resetPasswordUseCase.execute(input);
    sendSuccess(res, 200, 'Contraseña restablecida: inicia sesión con la nueva', null);
  };
}
