// Tokens que se envían por email en un enlace (spec 006): verificar el email o restablecer la contraseña
export type EmailTokenPurpose = 'verify_email' | 'reset_password';

// Cada enlace vale 10 minutos (RF-23)
export const EMAIL_TOKEN_TTL_MS = 10 * 60_000;
// Como mucho un email por minuto por cuenta y propósito (RF-25)
export const EMAIL_TOKEN_RESEND_INTERVAL_MS = 60_000;
// Longitud máxima del campo `token` del cuerpo (RF-28)
export const EMAIL_TOKEN_MAX_LENGTH = 256;

export interface EmailTokenSchedule {
  expiresAt: Date;
  // Un token del mismo propósito enviado después de este instante impide enviar otro (RF-25)
  throttleCutoff: Date;
}

// Caducidad y corte del límite de envíos de un token emitido ahora
export function emailTokenSchedule(now: Date): EmailTokenSchedule {
  return {
    expiresAt: new Date(now.getTime() + EMAIL_TOKEN_TTL_MS),
    throttleCutoff: new Date(now.getTime() - EMAIL_TOKEN_RESEND_INTERVAL_MS),
  };
}
