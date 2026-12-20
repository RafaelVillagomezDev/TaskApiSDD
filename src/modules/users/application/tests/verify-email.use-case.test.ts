import { FakeAccountEmailSender } from '../../../../../tests/support/fake-account-email-sender.adapter.js';
import { FakeClock } from '../../../../../tests/support/fake-clock.adapter.js';
import { InMemoryEmailTokenRepository } from '../../../../../tests/support/in-memory-email-token.repository.js';
import { InMemoryLoginAttemptRepository } from '../../../../../tests/support/in-memory-login-attempt.repository.js';
import { InMemoryUserRepository } from '../../../../../tests/support/in-memory-user.repository.js';
import { LoginThrottle, MAX_FAILED_ATTEMPTS } from '../../domain/login-throttle.value-object.js';
import { CryptoTokenService } from '../../infrastructure/crypto-token.adapter.js';
import { SendEmailTokenUseCase } from '../send-email-token.use-case.js';
import { VerifyEmailUseCase } from '../verify-email.use-case.js';

const EMAIL = 'ana@example.com';
const TEN_MINUTES = 10 * 60_000;

describe('VerifyEmailUseCase', () => {
  let clock: FakeClock;
  let users: InMemoryUserRepository;
  let sender: FakeAccountEmailSender;
  let sendEmailToken: SendEmailTokenUseCase;
  let useCase: VerifyEmailUseCase;
  let userId: string;

  // Envía un email del propósito indicado y devuelve su token
  const tokenFor = async (purpose: 'verify_email' | 'reset_password' = 'verify_email') => {
    const user = await users.findById(userId);
    if (!user) throw new Error('Cuenta inexistente');
    await sendEmailToken.execute({ user, purpose });
    return sender.lastTokenFor(EMAIL, purpose);
  };

  beforeEach(async () => {
    clock = new FakeClock('2026-12-19T10:00:00Z');
    users = new InMemoryUserRepository();
    sender = new FakeAccountEmailSender();
    const emailTokens = new InMemoryEmailTokenRepository();
    const tokens = new CryptoTokenService();
    sendEmailToken = new SendEmailTokenUseCase(emailTokens, sender, tokens, clock);
    useCase = new VerifyEmailUseCase(emailTokens, users, tokens, clock);
    userId = (await users.create({ email: EMAIL, name: 'Ana', passwordHash: 'h' })).id;
  });

  it('un token vigente verifica la cuenta en ese instante (RF-04)', async () => {
    const token = await tokenFor();
    clock.advance(TEN_MINUTES - 1);
    await useCase.execute({ token });
    expect((await users.findById(userId))?.emailVerifiedAt).toEqual(clock.now());
  });

  it('el mismo token no vale dos veces (RF-05)', async () => {
    const token = await tokenFor();
    await useCase.execute({ token });
    await expect(useCase.execute({ token })).rejects.toMatchObject({ code: 'INVALID_EMAIL_TOKEN' });
  });

  it('a los 10 minutos exactos el token ha caducado (RF-05)', async () => {
    const token = await tokenFor();
    clock.advance(TEN_MINUTES);
    await expect(useCase.execute({ token })).rejects.toMatchObject({ code: 'INVALID_EMAIL_TOKEN' });
    expect((await users.findById(userId))?.isEmailVerified).toBe(false);
  });

  it('un token de recuperación o inventado → INVALID_EMAIL_TOKEN (RF-05)', async () => {
    const resetToken = await tokenFor('reset_password');
    await expect(useCase.execute({ token: resetToken })).rejects.toMatchObject({ code: 'INVALID_EMAIL_TOKEN' });
    await expect(useCase.execute({ token: 'inventado' })).rejects.toMatchObject({ code: 'INVALID_EMAIL_TOKEN' });
    expect((await users.findById(userId))?.isEmailVerified).toBe(false);
  });

  it('una cuenta ya verificada no cambia la fecha de verificación (RF-06)', async () => {
    const verifiedAt = clock.now();
    await useCase.execute({ token: await tokenFor() });
    clock.advance(TEN_MINUTES);
    await useCase.execute({ token: await tokenFor() });
    expect((await users.findById(userId))?.emailVerifiedAt).toEqual(verifiedAt);
  });

  it('verificar no borra los intentos fallidos ni el bloqueo (RF-35)', async () => {
    const loginAttempts = new InMemoryLoginAttemptRepository();
    let throttle = LoginThrottle.empty();
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt++) throttle = throttle.registerFailure(clock.now());
    await loginAttempts.save(EMAIL, throttle);
    await useCase.execute({ token: await tokenFor() });
    expect((await loginAttempts.find(EMAIL)).isLocked(clock.now())).toBe(true);
  });
});
