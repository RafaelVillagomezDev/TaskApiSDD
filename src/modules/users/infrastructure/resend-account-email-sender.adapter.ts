import type { AccountEmail, AccountEmailResult, AccountEmailSender } from '../domain/account-email-sender.port.js';
import type { EmailTokenPurpose } from '../domain/email-token.value-object.js';
import { renderAccountEmail } from './account-email.template.js';

export const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

// La API deja de esperar a Resend pasados 5 s (RNF-01 de la 006). Sin reintento: podría duplicar el email (D-4)
const EMAIL_SEND_TIMEOUT_MS = 5000;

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

  async send(email: AccountEmail): Promise<AccountEmailResult> {
    // El token va en el fragmento: el navegador no lo envía al servidor del frontend (RF-32)
    const link = `${this.frontendOrigin}${frontendPath(email.kind)}#token=${encodeURIComponent(email.token)}`;
    const { subject, html, text } = renderAccountEmail({ kind: email.kind, name: email.name, link });
    try {
      const response = await this.fetchFn(RESEND_EMAILS_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: this.from, to: [email.to], subject, html, text }),
        signal: AbortSignal.timeout(EMAIL_SEND_TIMEOUT_MS),
      });
      return response.ok ? 'sent' : 'failed';
    } catch {
      // Error de red o tiempo agotado: quien llama decide qué responder (RF-07, RF-11)
      return 'failed';
    }
  }
}
