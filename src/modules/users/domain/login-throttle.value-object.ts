import { AppError } from '../../../shared/domain/app.error.js';

// Reglas del bloqueo por fuerza bruta (RF-09)
export const MAX_FAILED_ATTEMPTS = 5;
export const FAILURE_WINDOW_MS = 15 * 60_000;
export const LOCK_DURATION_MS = 15 * 60_000;
const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1000;

// Fallos recientes y bloqueo de un email, con ventana deslizante exacta (plan de la 002, D-10). Inmutable
export class LoginThrottle {
  private constructor(
    // Instantes de los últimos fallos dentro de la ventana, como mucho MAX_FAILED_ATTEMPTS
    readonly failedAt: readonly Date[],
    readonly lockedUntil: Date | null,
  ) {}

  static empty(): LoginThrottle {
    return new LoginThrottle([], null);
  }

  static restore(failedAt: readonly Date[], lockedUntil: Date | null): LoginThrottle {
    return new LoginThrottle([...failedAt], lockedUntil);
  }

  isLocked(now: Date): boolean {
    return this.lockedUntil !== null && now.getTime() < this.lockedUntil.getTime();
  }

  // Milisegundos que faltan para que acabe el bloqueo; 0 sin bloqueo vigente (RF-36 y RF-37 de la 006)
  remainingLockMs(now: Date): number {
    return this.lockedUntil !== null && this.isLocked(now) ? this.lockedUntil.getTime() - now.getTime() : 0;
  }

  // Añade un fallo; con el quinto dentro de la ventana bloquea 15 minutos y empieza de cero (RF-09)
  registerFailure(now: Date): LoginThrottle {
    const recent = [...this.failedAt.filter((failure) => this.isInWindow(failure, now)), now].slice(
      -MAX_FAILED_ATTEMPTS,
    );
    if (recent.length >= MAX_FAILED_ATTEMPTS) {
      return new LoginThrottle([], new Date(now.getTime() + LOCK_DURATION_MS));
    }
    return new LoginThrottle(recent, this.isLocked(now) ? this.lockedUntil : null);
  }

  // Sin bloqueo vigente ni fallos dentro de la ventana: la limpieza puede borrarlo (D-12)
  isStale(now: Date): boolean {
    return !this.isLocked(now) && this.failedAt.every((failure) => !this.isInWindow(failure, now));
  }

  private isInWindow(failure: Date, now: Date): boolean {
    return now.getTime() - failure.getTime() < FAILURE_WINDOW_MS;
  }
}

// TOO_MANY_ATTEMPTS con el tiempo que falta: minutos en el mensaje y segundos en Retry-After, ambos redondeados
// hacia arriba (RF-36 y RF-37 de la 006; plan de la 006, 5.4)
export function tooManyAttemptsError(throttle: LoginThrottle, now: Date): AppError {
  const remainingMs = throttle.remainingLockMs(now);
  const minutes = Math.ceil(remainingMs / MS_PER_MINUTE);
  const wait = minutes === 1 ? '1 minuto' : `${minutes} minutos`;
  return new AppError(
    'TOO_MANY_ATTEMPTS',
    undefined,
    `Demasiados intentos fallidos: podrás volver a intentarlo en ${wait}.`,
    Math.ceil(remainingMs / MS_PER_SECOND),
  );
}
