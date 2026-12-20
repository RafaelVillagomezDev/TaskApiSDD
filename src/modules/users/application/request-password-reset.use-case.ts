import type { UserRepository } from '../domain/user.repository.js';
import type { EmailRequestInput } from './request-email-verification.use-case.js';
import type { SendEmailTokenUseCase } from './send-email-token.use-case.js';
import type { VerifyTurnstileUseCase } from './verify-turnstile.use-case.js';

// Envía el enlace para restablecer la contraseña, también a una cuenta sin verificar (RF-14 y RF-15 de la 006).
// Nunca revela si el email tiene cuenta, si se ha limitado ni si el envío ha fallado (RF-15)
export class RequestPasswordResetUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly sendEmailToken: Pick<SendEmailTokenUseCase, 'execute'>,
    private readonly verifyTurnstile: Pick<VerifyTurnstileUseCase, 'execute'>,
  ) {}

  async execute(input: EmailRequestInput): Promise<void> {
    // Antes de buscar el email, como en el registro (RF-13 de la 005)
    if (input.turnstileToken !== undefined) {
      await this.verifyTurnstile.execute({ token: input.turnstileToken, action: 'forgot_password' });
    }
    const user = await this.users.findByEmail(input.email);
    if (user) {
      await this.sendEmailToken.execute({ user, purpose: 'reset_password' });
    }
  }
}
