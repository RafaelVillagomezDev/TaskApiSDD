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
import { RequestEmailVerificationUseCase } from '../request-email-verification.use-case.js';
import { SendEmailTokenUseCase } from '../send-email-token.use-case.js';
import { VerifyTurnstileUseCase } from '../verify-turnstile.use-case.js';

const jest = import.meta.jest;

const PENDING = 'pendiente@example.com';
const VERIFIED = 'verificada@example.com';

describe('RequestEmailVerificationUseCase', () => {
  let clock: FakeClock;
  let users: InMemoryUserRepository;
  let sender: FakeAccountEmailSender;
  let emailTokens: InMemoryEmailTokenRepository;
  let verifier: FakeTurnstileVerifier;
  let tokens: CryptoTokenService;
  let useCase: RequestEmailVerificationUseCase;

  beforeEach(async () => {
    clock = new FakeClock('2026-12-19T10:00:00Z');
    users = new InMemoryUserRepository();
    sender = new FakeAccountEmailSender();
    emailTokens = new InMemoryEmailTokenRepository();
    verifier = new FakeTurnstileVerifier();
    tokens = new CryptoTokenService();
    const verifyTurnstile = new VerifyTurnstileUseCase(verifier, new InMemoryTurnstileTokenRepository(), tokens, clock, {
      allowedHostnames: [FAKE_TURNSTILE_HOSTNAME],
      checkReplayAndAction: true,
    });
    useCase = new RequestEmailVerificationUseCase(
      users,
      new SendEmailTokenUseCase(emailTokens, sender, tokens, clock),
      verifyTurnstile,
    );
    await users.create({ email: PENDING, name: 'Ana', passwordHash: 'h' });
    await users.create({ email: VERIFIED, name: 'Bea', passwordHash: 'h', emailVerifiedAt: clock.now() });
  });

  const request = (email: string) => useCase.execute({ email, turnstileToken: turnstileTokenFor('resend_verification') });

  it('cuenta sin verificar → envía un email nuevo y el token anterior deja de valer (RF-10, RF-24)', async () => {
    await request(PENDING);
    const first = sender.lastTokenFor(PENDING, 'verify_email');
    clock.advance(60_000);
    await request(PENDING);
    const second = sender.lastTokenFor(PENDING, 'verify_email');
    expect(second).not.toBe(first);
    expect(emailTokens.hashes()).toEqual([tokens.fingerprint(second)]);
  });

  it.each([
    ['una cuenta ya verificada', VERIFIED],
    ['un email sin cuenta', 'nadie@example.com'],
  ])('con %s no envía nada y responde igual (RF-11, RF-12)', async (_case, email) => {
    await expect(request(email)).resolves.toBeUndefined();
    expect(sender.sent).toHaveLength(0);
  });

  it('una segunda petición a los 30 s no envía nada (RF-25)', async () => {
    await request(PENDING);
    clock.advance(30_000);
    await expect(request(PENDING)).resolves.toBeUndefined();
    expect(sender.sent).toHaveLength(1);
  });

  it('si el emisor falla, no lanza (RF-11)', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    sender.failNext();
    await expect(request(PENDING)).resolves.toBeUndefined();
    warn.mockRestore();
  });

  it('verifica Turnstile con la acción resend_verification antes de buscar el email (RF-13)', async () => {
    const findByEmail = jest.spyOn(users, 'findByEmail');
    verifier.rejectNext();
    await expect(request(PENDING)).rejects.toMatchObject({ code: 'TURNSTILE_FAILED' });
    expect(findByEmail).not.toHaveBeenCalled();
    await expect(useCase.execute({ email: PENDING, turnstileToken: turnstileTokenFor('login') })).rejects.toMatchObject({
      code: 'TURNSTILE_FAILED',
    });
    expect(sender.sent).toHaveLength(0);
  });

  it('sin token no consulta a Cloudflare: lo decide el modo en el schema', async () => {
    await useCase.execute({ email: PENDING });
    expect(verifier.requests).toHaveLength(0);
    expect(sender.sent).toHaveLength(1);
  });
});
