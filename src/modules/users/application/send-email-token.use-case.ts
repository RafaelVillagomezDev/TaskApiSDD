import type { Clock } from '../../../shared/domain/clock.port.js';
import type { AccountEmailSender } from '../domain/account-email-sender.port.js';
import type { EmailTokenRepository } from '../domain/email-token.repository.js';
import { emailTokenSchedule, type EmailTokenPurpose } from '../domain/email-token.value-object.js';
import type { TokenService } from '../domain/token.port.js';
import type { User } from '../domain/user.entity.js';

export interface SendEmailTokenInput {
  user: User;
  purpose: EmailTokenPurpose;
}

// sent: emitido y enviado; throttled: hay otro del mismo propósito de hace menos de 1 minuto; failed: emitido pero
// el envío falló (hasta pasado 1 minuto no se puede pedir otro)
export type SendEmailTokenResult = 'sent' | 'throttled' | 'failed';

// Emite un token de email y lo envía: lo comparten el registro, el reenvío y la recuperación (plan de la 006, 5.1).
// Solo se guarda la huella (RF-26) y el token en claro solo viaja en el email (RNF-03)
export class SendEmailTokenUseCase {
  constructor(
    private readonly emailTokens: EmailTokenRepository,
    private readonly sender: AccountEmailSender,
    private readonly tokens: TokenService,
    private readonly clock: Clock,
  ) {}

  async execute({ user, purpose }: SendEmailTokenInput): Promise<SendEmailTokenResult> {
    const now = this.clock.now();
    const token = this.tokens.randomToken();
    const issued = await this.emailTokens.issue({
      userId: user.id,
      purpose,
      tokenHash: this.tokens.fingerprint(token),
      now,
      ...emailTokenSchedule(now),
    });
    if (!issued) {
      return 'throttled';
    }
    const result = await this.sender.send({ kind: purpose, to: user.email, name: user.name, token });
    if (result === 'failed') {
      // Sin el email ni el token (RNF-03): solo qué tipo de envío falló
      console.warn(JSON.stringify({ event: 'EMAIL_DELIVERY_FAILED', purpose }));
    }
    return result;
  }
}
