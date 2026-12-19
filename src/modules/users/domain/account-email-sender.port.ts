import type { EmailTokenPurpose } from './email-token.value-object.js';

export interface AccountEmail {
  // El propósito decide la plantilla y la ruta del enlace (RF-31, RF-32)
  kind: EmailTokenPurpose;
  to: string;
  // Para el saludo; null → «Hola» (RF-31)
  name: string | null;
  // Token en claro: solo viaja en el enlace del email, nunca se registra (RNF-03)
  token: string;
}

export type AccountEmailResult = 'sent' | 'failed';

// Puerto de salida del envío de emails de la cuenta. Nunca lanza: un error de red, un tiempo agotado o un rechazo
// del servicio devuelven 'failed' (plan de la 006, D-3)
export interface AccountEmailSender {
  send(email: AccountEmail): Promise<AccountEmailResult>;
}
