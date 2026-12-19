import {
  EMAIL_TOKEN_MAX_LENGTH,
  EMAIL_TOKEN_RESEND_INTERVAL_MS,
  EMAIL_TOKEN_TTL_MS,
  emailTokenSchedule,
} from '../email-token.value-object.js';

describe('token de email', () => {
  it('fija los valores de la spec 006: caduca a los 10 minutos, 1 envío por minuto y hasta 256 caracteres', () => {
    expect(EMAIL_TOKEN_TTL_MS).toBe(600_000);
    expect(EMAIL_TOKEN_RESEND_INTERVAL_MS).toBe(60_000);
    expect(EMAIL_TOKEN_MAX_LENGTH).toBe(256);
  });

  it('calcula la caducidad y el corte del límite de envíos a partir de ahora (RF-23, RF-25)', () => {
    const now = new Date('2026-12-19T10:00:00.000Z');
    expect(emailTokenSchedule(now)).toEqual({
      expiresAt: new Date('2026-12-19T10:10:00.000Z'),
      throttleCutoff: new Date('2026-12-19T09:59:00.000Z'),
    });
  });
});
