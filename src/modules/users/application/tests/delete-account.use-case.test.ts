import { FakeAccountDeletedNotifier } from '../../../../../tests/support/fake-account-deleted-notifier.adapter.js';
import { FakeClock } from '../../../../../tests/support/fake-clock.adapter.js';
import { FakePasswordHasher } from '../../../../../tests/support/fake-password-hasher.adapter.js';
import { InMemoryLoginAttemptRepository } from '../../../../../tests/support/in-memory-login-attempt.repository.js';
import { InMemoryUserRepository } from '../../../../../tests/support/in-memory-user.repository.js';
import { MAX_FAILED_ATTEMPTS } from '../../domain/login-throttle.value-object.js';
import { ConfirmPasswordUseCase } from '../confirm-password.use-case.js';
import { DeleteAccountUseCase } from '../delete-account.use-case.js';

const EMAIL = 'ana@example.com';
const PASSWORD = 'correct horse battery';
const WRONG = 'contraseña equivocada';

const jest = import.meta.jest;

describe('DeleteAccountUseCase', () => {
  let clock: FakeClock;
  let users: InMemoryUserRepository;
  let loginAttempts: InMemoryLoginAttemptRepository;
  let notifier: FakeAccountDeletedNotifier;
  let hasher: FakePasswordHasher;
  let useCase: DeleteAccountUseCase;
  let userId: string;

  const buildUseCase = (notifyOnDelete: boolean) =>
    new DeleteAccountUseCase(
      new ConfirmPasswordUseCase(users, loginAttempts, hasher, clock),
      users,
      loginAttempts,
      notifier,
      notifyOnDelete,
    );

  beforeEach(async () => {
    clock = new FakeClock('2026-10-28T10:00:00Z');
    users = new InMemoryUserRepository();
    loginAttempts = new InMemoryLoginAttemptRepository();
    notifier = new FakeAccountDeletedNotifier();
    hasher = new FakePasswordHasher();
    useCase = buildUseCase(true);
    userId = (await users.create({ email: EMAIL, name: 'Ana', passwordHash: await hasher.hash(PASSWORD) })).id;
  });

  it('con la contraseña correcta borra la cuenta y su registro de intentos fallidos (RF-29)', async () => {
    await loginAttempts.save(EMAIL, (await loginAttempts.find(EMAIL)).registerFailure(clock.now()));
    await useCase.execute(userId, PASSWORD);
    expect(await users.findById(userId)).toBeNull();
    expect(loginAttempts.has(EMAIL)).toBe(false);
  });

  it('no toca las demás cuentas (RF-21, RF-29)', async () => {
    const bea = await users.create({ email: 'bea@example.com', name: null, passwordHash: 'fake$otra' });
    await useCase.execute(userId, PASSWORD);
    expect(await users.findById(bea.id)).not.toBeNull();
  });

  it('con la contraseña errónea → WRONG_PASSWORD, la cuenta sigue intacta y el fallo cuenta (RF-28)', async () => {
    await expect(useCase.execute(userId, WRONG)).rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    expect(await users.findById(userId)).toMatchObject({ email: EMAIL, name: 'Ana' });
    expect((await loginAttempts.find(EMAIL)).failedAt).toHaveLength(1);
  });

  it('con la cuenta bloqueada → TOO_MANY_ATTEMPTS aunque la contraseña sea correcta, y no borra nada (RF-09)', async () => {
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt++) {
      await useCase.execute(userId, WRONG).catch(() => undefined);
    }
    await expect(useCase.execute(userId, PASSWORD)).rejects.toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
    expect(await users.findById(userId)).not.toBeNull();
  });

  describe('aviso de baja (007)', () => {
    it('tras borrar la cuenta avisa a su email con su nombre (RF-01)', async () => {
      await useCase.execute(userId, PASSWORD);
      expect(notifier.notices).toEqual([{ to: EMAIL, name: 'Ana' }]);
    });

    it('avisa cuando la cuenta ya está borrada, nunca antes (RF-02)', async () => {
      let existedWhenNotified: boolean | undefined;
      jest.spyOn(notifier, 'notify').mockImplementation(async () => {
        existedWhenNotified = (await users.findById(userId)) !== null;
        return 'sent';
      });
      await useCase.execute(userId, PASSWORD);
      expect(existedWhenNotified).toBe(false);
    });

    it('con la contraseña errónea o la cuenta bloqueada no avisa (RF-02)', async () => {
      for (let attempt = 0; attempt <= MAX_FAILED_ATTEMPTS; attempt++) {
        await useCase.execute(userId, WRONG).catch(() => undefined);
      }
      await useCase.execute(userId, PASSWORD).catch(() => undefined);
      expect(notifier.notices).toEqual([]);
    });

    it('con el aviso desactivado (EMAIL_AUTO_VERIFY=true) borra la cuenta sin avisar (RF-04)', async () => {
      await buildUseCase(false).execute(userId, PASSWORD);
      expect(await users.findById(userId)).toBeNull();
      expect(notifier.notices).toEqual([]);
    });

    it('si otra petición ya borró la fila, no avisa: un solo aviso por baja (caso límite, D-4)', async () => {
      jest.spyOn(users, 'delete').mockResolvedValue(false);
      await useCase.execute(userId, PASSWORD);
      expect(notifier.notices).toEqual([]);
    });

    it('si el aviso falla, no lanza y lo registra sin el email ni el nombre (RF-03, RNF-02)', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      notifier.failFromNow();
      await expect(useCase.execute(userId, PASSWORD)).resolves.toBeUndefined();
      expect(await users.findById(userId)).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      const logged = String(warn.mock.calls[0]?.[0]);
      expect(JSON.parse(logged)).toEqual({ event: 'ACCOUNT_DELETED_EMAIL_FAILED' });
      expect(logged).not.toContain(EMAIL);
      expect(logged).not.toContain('Ana');
      warn.mockRestore();
    });
  });
});
