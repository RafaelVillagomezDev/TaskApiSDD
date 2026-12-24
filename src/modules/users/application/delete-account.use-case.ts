import type { AccountDeletedNotifier } from '../domain/account-deleted-notifier.port.js';
import type { LoginAttemptRepository } from '../domain/login-attempt.repository.js';
import type { UserRepository } from '../domain/user.repository.js';
import type { ConfirmPasswordUseCase } from './confirm-password.use-case.js';

// Borra la cuenta tras comprobar su contraseña. La base de datos borra en cascada sus tareas, avisos,
// comprobaciones de periodo, zona, sesiones y refresh tokens (RF-28, RF-29; plan de la 002 §5.8, D-9). Después
// avisa por email de la baja (RF-01 a RF-04 de la 007; plan de la 007, 5.1)
export class DeleteAccountUseCase {
  constructor(
    private readonly confirmPassword: ConfirmPasswordUseCase,
    private readonly users: UserRepository,
    private readonly loginAttempts: LoginAttemptRepository,
    private readonly notifier: AccountDeletedNotifier,
    // false con EMAIL_AUTO_VERIFY=true: Postman y los E2E borran cuentas de emails inventados (RF-04 de la 007)
    private readonly notifyOnDelete: boolean,
  ) {}

  async execute(userId: string, password: string): Promise<void> {
    const user = await this.confirmPassword.execute(userId, password);
    const deleted = await this.users.delete(user.id);
    // El registro de intentos va por email y no cae en cascada: una cuenta nueva con ese email empieza de cero
    await this.loginAttempts.clear(user.email);
    // Solo avisa quien ha borrado la fila: dos bajas simultáneas envían un solo email (D-4 de la 007)
    if (!deleted || !this.notifyOnDelete) {
      return;
    }
    const result = await this.notifier.notify({ to: user.email, name: user.name });
    if (result === 'failed') {
      // Sin el email ni el nombre de la cuenta borrada (RF-03, RNF-02 de la 007)
      console.warn(JSON.stringify({ event: 'ACCOUNT_DELETED_EMAIL_FAILED' }));
    }
  }
}
