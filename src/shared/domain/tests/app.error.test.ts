import { AppError } from '../app.error.js';
import { ERROR_CODES } from '../error-code.constant.js';

describe('AppError', () => {
  it('toma el estado y el mensaje del catálogo', () => {
    const error = new AppError('INVALID_EMAIL_TOKEN');
    expect(error.status).toBe(400);
    expect(error.message).toBe(ERROR_CODES.INVALID_EMAIL_TOKEN.message);
    expect(error.retryAfterSeconds).toBeUndefined();
  });

  it('admite un mensaje propio y los segundos de Retry-After (RF-36 y RF-37 de la 006, D-7)', () => {
    const error = new AppError('TOO_MANY_ATTEMPTS', undefined, 'Quedan 2 minutos.', 90);
    expect(error.status).toBe(429);
    expect(error.message).toBe('Quedan 2 minutos.');
    expect(error.retryAfterSeconds).toBe(90);
  });
});
