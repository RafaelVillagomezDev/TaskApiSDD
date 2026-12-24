import type {
  AccountDeletedNotice,
  AccountDeletedNoticeResult,
  AccountDeletedNotifier,
} from '../../src/modules/users/domain/account-deleted-notifier.port.js';

// Notificador simulado: los tests nunca llaman a Resend (RNF-03 de la 007). Guarda cada aviso intentado y permite
// que los envíos fallen
export class FakeAccountDeletedNotifier implements AccountDeletedNotifier {
  readonly notices: AccountDeletedNotice[] = [];
  private result: AccountDeletedNoticeResult = 'sent';

  async notify(notice: AccountDeletedNotice): Promise<AccountDeletedNoticeResult> {
    this.notices.push(notice);
    return this.result;
  }

  // A partir de ahora, cada aviso devuelve 'failed'
  failFromNow(): void {
    this.result = 'failed';
  }
}
