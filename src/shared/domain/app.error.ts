import { ERROR_CODES, type ErrorCode } from './error-code.constant.js';

// Campo erróneo de un VALIDATION_ERROR (spec, Sobre de respuesta)
export interface ValidationDetail {
  field: string;
  message: string;
}

// Error base de la aplicación: el middleware de errores lo convierte en el sobre de error
export class AppError extends Error {
  readonly status: number;

  constructor(
    readonly code: ErrorCode,
    readonly details?: ValidationDetail[],
    message?: string,
    // Segundos de la cabecera Retry-After, solo en TOO_MANY_ATTEMPTS (RF-37 de la 006; plan de la 006, D-7)
    readonly retryAfterSeconds?: number,
  ) {
    super(message ?? ERROR_CODES[code].message);
    this.name = 'AppError';
    this.status = ERROR_CODES[code].status;
  }
}
