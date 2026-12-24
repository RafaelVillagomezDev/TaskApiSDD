import type { RenderedEmail } from './account-email.template.js';

export const RESEND_EMAILS_URL = 'https://api.resend.com/emails';

// La API deja de esperar a Resend pasados 5 s (RNF-01 de la 006 y de la 007). Sin reintento: podría duplicar el
// email (D-4 de la 006)
const EMAIL_SEND_TIMEOUT_MS = 5000;

export interface ResendEmailRequest {
  apiKey: string;
  from: string;
  to: string;
  email: RenderedEmail;
  fetchFn: typeof fetch;
}

export type ResendEmailResult = 'sent' | 'failed';

// Envía un email ya pintado con la API REST de Resend y el fetch nativo (principio I). Lo comparten los adaptadores
// de la 006 y de la 007 (plan de la 007, 5.4). Nunca lanza y no registra nada: la petición lleva la clave (RNF-02)
export async function sendResendEmail({ apiKey, from, to, email, fetchFn }: ResendEmailRequest): Promise<ResendEmailResult> {
  try {
    const response = await fetchFn(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject: email.subject, html: email.html, text: email.text }),
      signal: AbortSignal.timeout(EMAIL_SEND_TIMEOUT_MS),
    });
    return response.ok ? 'sent' : 'failed';
  } catch {
    // Error de red o tiempo agotado: quien llama decide qué hacer (RF-07 y RF-11 de la 006, RF-03 de la 007)
    return 'failed';
  }
}
