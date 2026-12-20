import type { UserRepository } from '../domain/user.repository.js';
import type { SendEmailTokenUseCase } from './send-email-token.use-case.js';
import type { VerifyTurnstileUseCase } from './verify-turnstile.use-case.js';

export interface EmailRequestInput {
  // Ya recortado y en minúsculas por el schema
  email: string;
  // Token de Cloudflare Turnstile; solo falta en el modo opcional (RF-13 de la 006)
  turnstileToken?: string;
}

// Envía otro enlace de verificación (RF-10 a RF-13 de la 006). Nunca revela si el email tiene cuenta, si ya está
// verificada, si se ha limitado ni si el envío ha fallado: quien llama responde siempre lo mismo (RF-11)
export class RequestEmailVerificationUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly sendEmailToken: Pick<SendEmailTokenUseCase, 'execute'>,
    private readonly verifyTurnstile: Pick<VerifyTurnstileUseCase, 'execute'>,
  ) {}

  async execute(input: EmailRequestInput): Promise<void> {
    // Antes de buscar el email, como en el registro (RF-13 de la 005)
    if (input.turnstileToken !== undefined) {
      await this.verifyTurnstile.execute({ token: input.turnstileToken, action: 'resend_verification' });
    }
    const user = await this.users.findByEmail(input.email);
    if (user && !user.isEmailVerified) {
      await this.sendEmailToken.execute({ user, purpose: 'verify_email' });
    }
  }
}
