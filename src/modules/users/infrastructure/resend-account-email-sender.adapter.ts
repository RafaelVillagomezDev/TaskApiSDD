import type { AccountEmail, AccountEmailResult, AccountEmailSender } from '../domain/account-email-sender.port.js';
import type { EmailTokenPurpose } from '../domain/email-token.value-object.js';
import { renderAccountEmail } from './account-email.template.js';
import { sendResendEmail } from './resend-email.client.js';

// Página del frontend que abre cada enlace (RF-32). Función y no objeto: una propiedad `reset_password` con un texto
// se confunde con una contraseña escrita en el código (S2068)
function frontendPath(kind: EmailTokenPurpose): string {
  return kind === 'verify_email' ? '/verify-email' : '/reset-password';
}

// Envía los emails de la cuenta con la API REST de Resend y el fetch nativo de Node 22 (principio I; plan de la
// 006, D-3). Nunca lanza y no registra nada: la petición lleva la clave y el token (RNF-02, RNF-03)
export class ResendAccountEmailSender implements AccountEmailSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    // Origen del frontend: CORS_ORIGIN (S-02, D-5)
    private readonly frontendOrigin: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  send(email: AccountEmail): Promise<AccountEmailResult> {
    // El token va en el fragmento: el navegador no lo envía al servidor del frontend (RF-32)
    const link = `${this.frontendOrigin}${frontendPath(email.kind)}#token=${encodeURIComponent(email.token)}`;
    const rendered = renderAccountEmail({ kind: email.kind, name: email.name, link });
    return sendResendEmail({ apiKey: this.apiKey, from: this.from, to: email.to, email: rendered, fetchFn: this.fetchFn });
  }
}
