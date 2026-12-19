import { FakeAccountEmailSender } from '../../../../../tests/support/fake-account-email-sender.adapter.js';
import { FakeClock } from '../../../../../tests/support/fake-clock.adapter.js';
import { FakePasswordHasher } from '../../../../../tests/support/fake-password-hasher.adapter.js';
import { InMemoryEmailTokenRepository } from '../../../../../tests/support/in-memory-email-token.repository.js';
import { InMemoryLoginAttemptRepository } from '../../../../../tests/support/in-memory-login-attempt.repository.js';
import { InMemorySessionRepository } from '../../../../../tests/support/in-memory-session.repository.js';
import { InMemoryUserRepository } from '../../../../../tests/support/in-memory-user.repository.js';
import type { EmailTokenPurpose } from '../../domain/email-token.value-object.js';
import { LoginThrottle, MAX_FAILED_ATTEMPTS } from '../../domain/login-throttle.value-object.js';
import { Session } from '../../domain/session.entity.js';
import { CryptoTokenService } from '../../infrastructure/crypto-token.adapter.js';
import { ResetPasswordUseCase } from '../reset-password.use-case.js';
import { SendEmailTokenUseCase } from '../send-email-token.use-case.js';

const EMAIL = 'ana@example.com';
const OLD_PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'otra contraseña muy larga';
const TEN_MINUTES = 10 * 60_000;

describe('ResetPasswordUseCase', () => {
  let clock: FakeClock;
  let users: InMemoryUserRepository;
  let sessions: InMemorySessionRepository;
  let loginAttempts: InMemoryLoginAttemptRepository;
  let hasher: FakePasswordHasher;
  let sender: FakeAccountEmailSender;
  let emailTokens: InMemoryEmailTokenRepository;
  let sendEmailToken: SendEmailTokenUseCase;
  let useCase: ResetPasswordUseCase;
  let userId: string;

  const tokenFor = async (purpose: EmailTokenPurpose = 'reset_password') => {
    const user = await users.findById(userId);
    if (!user) throw new Error('Cuenta inexistente');
    await sendEmailToken.execute({ user, purpose });
    return sender.lastTokenFor(EMAIL, purpose);
  };

  const openSession = (name: string) =>
    sessions.create({
      userId,
      accessTokenHash: `acceso-${name}`,
      refreshTokenHash: `refresh-${name}`,
      csrfTokenHash: `csrf-${name}`,
      csrfTokenSealed: 'v1.copia-csrf',
      schedule: Session.schedule(clock.now()),
      now: clock.now(),
    });

  const passwordIs = async (password: string) => {
    const user = await users.findById(userId);
    return user ? hasher.verify(password, user.passwordHash) : false;
  };

  beforeEach(async () => {
    clock = new FakeClock('2026-12-19T10:00:00Z');
    users = new InMemoryUserRepository();
    sessions = new InMemorySessionRepository();
    loginAttempts = new InMemoryLoginAttemptRepository();
    hasher = new FakePasswordHasher();
    sender = new FakeAccountEmailSender();
    emailTokens = new InMemoryEmailTokenRepository();
    const tokens = new CryptoTokenService();
    sendEmailToken = new SendEmailTokenUseCase(emailTokens, sender, tokens, clock);
    useCase = new ResetPasswordUseCase(emailTokens, users, sessions, loginAttempts, hasher, tokens, clock);
    userId = (await users.create({ email: EMAIL, name: 'Ana', passwordHash: await hasher.hash(OLD_PASSWORD) })).id;
  });

  it('un token vigente cambia la contraseña y cierra todas las sesiones (RF-16, RF-17)', async () => {
    await openSession('portatil');
    await openSession('movil');
    await useCase.execute({ token: await tokenFor(), newPassword: NEW_PASSWORD });
    expect(await passwordIs(NEW_PASSWORD)).toBe(true);
    expect(await passwordIs(OLD_PASSWORD)).toBe(false);
    expect(sessions.sessionIdsOf(userId)).toEqual([]);
  });

  it('deja la cuenta verificada y desbloquea el login (RF-18, RF-19)', async () => {
    let throttle = LoginThrottle.empty();
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt++) throttle = throttle.registerFailure(clock.now());
    await loginAttempts.save(EMAIL, throttle);
    await useCase.execute({ token: await tokenFor(), newPassword: NEW_PASSWORD });
    expect((await users.findById(userId))?.emailVerifiedAt).toEqual(clock.now());
    expect(loginAttempts.has(EMAIL)).toBe(false);
  });

  it('una cuenta ya verificada conserva su fecha de verificación (D-9)', async () => {
    const verifiedAt = new Date('2026-12-01T00:00:00Z');
    await users.markEmailVerified(userId, verifiedAt);
    await useCase.execute({ token: await tokenFor(), newPassword: NEW_PASSWORD });
    expect((await users.findById(userId))?.emailVerifiedAt).toEqual(verifiedAt);
  });

  const rejected = async (token: string) => {
    await openSession('portatil');
    await expect(useCase.execute({ token, newPassword: NEW_PASSWORD })).rejects.toMatchObject({
      code: 'INVALID_EMAIL_TOKEN',
    });
    expect(await passwordIs(OLD_PASSWORD)).toBe(true);
    expect(sessions.sessionIdsOf(userId)).toHaveLength(1);
  };

  it('un token ya usado → INVALID_EMAIL_TOKEN (RF-20)', async () => {
    const token = await tokenFor();
    await useCase.execute({ token, newPassword: 'contraseña intermedia larga' });
    await users.updatePasswordHash(userId, await hasher.hash(OLD_PASSWORD));
    await rejected(token);
  });

  it('a los 10 minutos exactos → INVALID_EMAIL_TOKEN (RF-20)', async () => {
    const token = await tokenFor();
    clock.advance(TEN_MINUTES);
    await rejected(token);
  });

  it('un token de verificación o inventado → INVALID_EMAIL_TOKEN (RF-20)', async () => {
    await rejected(await tokenFor('verify_email'));
    await expect(useCase.execute({ token: 'inventado', newPassword: NEW_PASSWORD })).rejects.toMatchObject({
      code: 'INVALID_EMAIL_TOKEN',
    });
  });

  it('una cuenta borrada tras emitir el token → INVALID_EMAIL_TOKEN (D-6)', async () => {
    const token = await tokenFor();
    await users.delete(userId);
    await expect(useCase.execute({ token, newPassword: NEW_PASSWORD })).rejects.toMatchObject({
      code: 'INVALID_EMAIL_TOKEN',
    });
  });
});
