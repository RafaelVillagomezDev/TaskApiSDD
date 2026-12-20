import { FakeAccountEmailSender } from '../../../../../tests/support/fake-account-email-sender.adapter.js';
import { FakeClock } from '../../../../../tests/support/fake-clock.adapter.js';
import {
  FAKE_TURNSTILE_HOSTNAME,
  FakeTurnstileVerifier,
  turnstileTokenFor,
} from '../../../../../tests/support/fake-turnstile-verifier.adapter.js';
import { InMemoryEmailTokenRepository } from '../../../../../tests/support/in-memory-email-token.repository.js';
import { InMemoryTurnstileTokenRepository } from '../../../../../tests/support/in-memory-turnstile-token.repository.js';
import { InMemoryUserRepository } from '../../../../../tests/support/in-memory-user.repository.js';
import { CryptoTokenService } from '../../infrastructure/crypto-token.adapter.js';
import { RequestPasswordResetUseCase } from '../request-password-reset.use-case.js';
import { SendEmailTokenUseCase } from '../send-email-token.use-case.js';
import { VerifyTurnstileUseCase } from '../verify-turnstile.use-case.js';

const jest = import.meta.jest;

const PENDING = 'pendiente@example.com';
const VERIFIED = 'verificada@example.com';

describe('RequestPasswordResetUseCase', () => {
  let clock: FakeClock;
  let users: InMemoryUserRepository;
  let sender: FakeAccountEmailSender;
  let verifier: FakeTurnstileVerifier;
  let useCase: RequestPasswordResetUseCase;

  beforeEach(async () => {
    clock = new FakeClock('2026-12-19T10:00:00Z');
    users = new InMemoryUserRepository();
    sender = new FakeAccountEmailSender();
    verifier = new FakeTurnstileVerifier();
    const tokens = new CryptoTokenService();
    const verifyTurnstile = new VerifyTurnstileUseCase(verifier, new InMemoryTurnstileTokenRepository(), tokens, clock, {
      allowedHostnames: [FAKE_TURNSTILE_HOSTNAME],
      checkReplayAndAction: true,
    });
    useCase = new RequestPasswordResetUseCase(
      users,
      new SendEmailTokenUseCase(new InMemoryEmailTokenRepository(), sender, tokens, clock),
      verifyTurnstile,
    );
    await users.create({ email: PENDING, name: 'Ana', passwordHash: 'h' });
    await users.create({ email: VERIFIED, name: 'Bea', passwordHash: 'h', emailVerifiedAt: clock.now() });
  });

  const request = (email: string) => useCase.execute({ email, turnstileToken: turnstileTokenFor('forgot_password') });

  it.each([
    ['verificada', VERIFIED, 'Bea'],
    ['sin verificar', PENDING, 'Ana'],
  ])('cuenta %s → envía el email de recuperación (RF-14)', async (_case, email, name) => {
    await expect(request(email)).resolves.toBeUndefined();
    expect(sender.sent).toEqual([{ kind: 'reset_password', to: email, name, token: expect.any(String) }]);
  });

  it('un email sin cuenta no envía nada y responde igual (RF-15)', async () => {
    await expect(request('nadie@example.com')).resolves.toBeUndefined();
    expect(sender.sent).toHaveLength(0);
  });

  it('una segunda petición a los 30 s no envía nada (RF-25)', async () => {
    await request(VERIFIED);
    clock.advance(30_000);
    await request(VERIFIED);
    expect(sender.sent).toHaveLength(1);
  });

  it('si el emisor falla, no lanza (RF-15)', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    sender.failNext();
    await expect(request(VERIFIED)).resolves.toBeUndefined();
    warn.mockRestore();
  });

  it('verifica Turnstile con la acción forgot_password antes de buscar el email (RF-14)', async () => {
    const findByEmail = jest.spyOn(users, 'findByEmail');
    verifier.rejectNext();
    await expect(request(VERIFIED)).rejects.toMatchObject({ code: 'TURNSTILE_FAILED' });
    expect(findByEmail).not.toHaveBeenCalled();
    await expect(
      useCase.execute({ email: VERIFIED, turnstileToken: turnstileTokenFor('resend_verification') }),
    ).rejects.toMatchObject({ code: 'TURNSTILE_FAILED' });
    expect(sender.sent).toHaveLength(0);
  });
});
