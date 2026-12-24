export interface AccountDeletedNotice {
  // Email de la cuenta ya borrada (RF-01 de la 007)
  to: string;
  // Para el saludo; null → «Hola,» (RF-05 de la 007)
  name: string | null;
}

export type AccountDeletedNoticeResult = 'sent' | 'failed';

// Puerto de salida del aviso de baja. Nunca lanza: un error de red, un tiempo agotado o un rechazo del servicio
// devuelven 'failed' (RF-03 de la 007; plan de la 007, D-1)
export interface AccountDeletedNotifier {
  notify(notice: AccountDeletedNotice): Promise<AccountDeletedNoticeResult>;
}
