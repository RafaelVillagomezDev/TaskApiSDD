import { AppError } from '../../../shared/domain/app.error.js';
import type { Clock } from '../../../shared/domain/clock.port.js';
import type { EmailTokenRepository } from '../domain/email-token.repository.js';
import type { LoginAttemptRepository } from '../domain/login-attempt.repository.js';
import type { PasswordHasher } from '../domain/password-hasher.port.js';
import type { SessionRepository } from '../domain/session.repository.js';
import type { TokenService } from '../domain/token.port.js';
import type { UserRepository } from '../domain/user.repository.js';

export interface ResetPasswordInput {
  token: string;
  // Ya validada por el schema (RF-04 de la 002)
  newPassword: string;
}

// Restablece la contraseña con el token del enlace (RF-16 a RF-20 de la 006; plan de la 006, 5.3). Sin transacción:
// el token se consume primero, así que un fallo posterior no permite reutilizarlo (D-6)
export class ResetPasswordUseCase {
  constructor(
    private readonly emailTokens: EmailTokenRepository,
    private readonly users: UserRepository,
    private readonly sessions: SessionRepository,
    private readonly loginAttempts: LoginAttemptRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly tokens: TokenService,
    private readonly clock: Clock,
  ) {}

  async execute({ token, newPassword }: ResetPasswordInput): Promise<void> {
    const now = this.clock.now();
    const userId = await this.emailTokens.consume({
      tokenHash: this.tokens.fingerprint(token),
      purpose: 'reset_password',
      now,
    });
    // Cuenta borrada entre el envío y el uso del enlace: el mismo error que un token inválido
    const user = userId === null ? null : await this.users.findById(userId);
    if (!user) {
      throw new AppError('INVALID_EMAIL_TOKEN');
    }
    await this.users.updatePasswordHash(user.id, await this.passwordHasher.hash(newPassword));
    // Todas las sesiones, en todos los dispositivos (RF-17)
    await this.sessions.deleteAll(user.id);
    // Quien recibe el enlace demuestra que el email es suyo (RF-18) y recupera el acceso (RF-19)
    await this.users.markEmailVerified(user.id, now);
    await this.loginAttempts.clear(user.email);
  }
}
