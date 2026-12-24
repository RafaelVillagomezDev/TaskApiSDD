import type {
  AccountDeletedNotice,
  AccountDeletedNoticeResult,
  AccountDeletedNotifier,
} from '../domain/account-deleted-notifier.port.js';
import { renderEmail } from './account-email.template.js';
import { sendResendEmail } from './resend-email.client.js';

// Página de registro del frontend (RF-06 y S-02 de la 007)
const REGISTER_PATH = '/register';

// Textos del aviso de baja (RF-05 de la 007): solo español
const NOTICE_COPY = {
  subject: 'Tu cuenta de Kompitu se ha eliminado',
  title: 'Tu cuenta se ha eliminado',
  paragraphs: [
    'Hemos eliminado tu cuenta de Kompitu y todos sus datos: tareas, avisos, sesiones pomodoro y rachas. No se pueden recuperar.',
    'Puedes crear una cuenta nueva con este email cuando quieras.',
  ],
  button: 'Crear una cuenta nueva',
  note: 'Si no has sido tú, alguien conocía tu contraseña: cámbiala en los demás sitios donde la uses.',
};

// Envía el aviso de baja con Resend, con la plantilla y el envío que comparte con los emails de la 006 (plan de la
// 007, 5.3 y D-1). Nunca lanza y no registra nada
export class ResendAccountDeletedNotifier implements AccountDeletedNotifier {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    // Origen del frontend: CORS_ORIGIN (S-02 de la 006)
    private readonly frontendOrigin: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  notify(notice: AccountDeletedNotice): Promise<AccountDeletedNoticeResult> {
    const email = renderEmail({
      subject: NOTICE_COPY.subject,
      title: NOTICE_COPY.title,
      greetingName: notice.name,
      paragraphs: NOTICE_COPY.paragraphs,
      button: { label: NOTICE_COPY.button, href: `${this.frontendOrigin}${REGISTER_PATH}` },
      badge: null,
      note: NOTICE_COPY.note,
      footer: null,
    });
    return sendResendEmail({ apiKey: this.apiKey, from: this.from, to: notice.to, email, fetchFn: this.fetchFn });
  }
}
