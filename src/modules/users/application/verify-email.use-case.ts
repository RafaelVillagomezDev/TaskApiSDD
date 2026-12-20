import { AppError } from '../../../shared/domain/app.error.js';
import type { Clock } from '../../../shared/domain/clock.port.js';
import type { EmailTokenRepository } from '../domain/email-token.repository.js';
import type { TokenService } from '../domain/token.port.js';
import type { UserRepository } from '../domain/user.repository.js';

export interface VerifyEmailInput {
  token: string;
}

// Verifica el email con el token del enlace (RF-04 a RF-06 de la 006). No abre sesión ni toca los intentos
// fallidos: verificar no desbloquea el login (RF-35)
export class VerifyEmailUseCase {
  constructor(
    private readonly emailTokens: EmailTokenRepository,
    private readonly users: UserRepository,
    private readonly tokens: TokenService,
    private readonly clock: Clock,
  ) {}

  async execute({ token }: VerifyEmailInput): Promise<void> {
    const now = this.clock.now();
    const userId = await this.emailTokens.consume({
      tokenHash: this.tokens.fingerprint(token),
      purpose: 'verify_email',
      now,
    });
    if (userId === null) {
      throw new AppError('INVALID_EMAIL_TOKEN');
    }
    // Si la cuenta ya estaba verificada, conserva la primera fecha (RF-06, D-9)
    await this.users.markEmailVerified(userId, now);
  }
}
