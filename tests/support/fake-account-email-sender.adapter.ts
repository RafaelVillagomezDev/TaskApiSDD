import type {
  AccountEmail,
  AccountEmailResult,
  AccountEmailSender,
} from '../../src/modules/users/domain/account-email-sender.port.js';
import type { EmailTokenPurpose } from '../../src/modules/users/domain/email-token.value-object.js';

// Emisor simulado: los tests nunca llaman a Resend (RNF-05 de la 006). Guarda cada email y permite que el siguiente
// envío falle
export class FakeAccountEmailSender implements AccountEmailSender {
  readonly sent: AccountEmail[] = [];
  private failuresPending = 0;

  async send(email: AccountEmail): Promise<AccountEmailResult> {
    if (this.failuresPending > 0) {
      this.failuresPending--;
      return 'failed';
    }
    this.sent.push(email);
    return 'sent';
  }

  // El siguiente envío devuelve 'failed' y no queda guardado
  failNext(): void {
    this.failuresPending++;
  }

  // Token del último email de ese propósito enviado a ese email; lanza si no hay ninguno
  lastTokenFor(to: string, kind: EmailTokenPurpose): string {
    const email = this.sent.findLast((candidate) => candidate.to === to && candidate.kind === kind);
    if (!email) throw new Error(`No se ha enviado ningún email ${kind} a ${to}`);
    return email.token;
  }
}
