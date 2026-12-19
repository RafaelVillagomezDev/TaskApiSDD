import { FakeAccountEmailSender } from '../../../../../tests/support/fake-account-email-sender.adapter.js';
import { FakeClock } from '../../../../../tests/support/fake-clock.adapter.js';
import { InMemoryEmailTokenRepository } from '../../../../../tests/support/in-memory-email-token.repository.js';
import { InMemoryUserRepository } from '../../../../../tests/support/in-memory-user.repository.js';
import { CryptoTokenService } from '../../infrastructure/crypto-token.adapter.js';
import { SendEmailTokenUseCase } from '../send-email-token.use-case.js';

const jest = import.meta.jest;

const EMAIL = 'ana@example.com';

async function setup() {
  const clock = new FakeClock('2026-12-19T10:00:00Z');
  const users = new InMemoryUserRepository();
  const emailTokens = new InMemoryEmailTokenRepository();
  const sender = new FakeAccountEmailSender();
  const tokens = new CryptoTokenService();
  const useCase = new SendEmailTokenUseCase(emailTokens, sender, tokens, clock);
  const user = await users.create({ email: EMAIL, name: 'Ana', passwordHash: 'h' });
  const consume = (token: string, purpose: 'verify_email' | 'reset_password' = 'verify_email') =>
    emailTokens.consume({ tokenHash: tokens.fingerprint(token), purpose, now: clock.now() });
  return { clock, emailTokens, sender, tokens, useCase, user, consume };
}

describe('SendEmailTokenUseCase', () => {
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => warn.mockRestore());

  it('envía un token aleatorio al email de la cuenta y guarda solo su huella (RF-03, RF-26, RNF-04)', async () => {
    const { useCase, user, sender, emailTokens, tokens, consume } = await setup();

    expect(await useCase.execute({ user, purpose: 'verify_email' })).toBe('sent');

    expect(sender.sent).toEqual([{ kind: 'verify_email', to: EMAIL, name: 'Ana', token: expect.any(String) }]);
    const token = sender.lastTokenFor(EMAIL, 'verify_email');
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(emailTokens.hashes()).toEqual([tokens.fingerprint(token)]);
    expect(emailTokens.hashes()).not.toContain(token);
    expect(await consume(token)).toBe(user.id);
  });

  it('un segundo envío a los 59 s no se emite ni se envía; el primer token sigue valiendo (RF-25)', async () => {
    const { useCase, user, sender, clock, consume } = await setup();
    await useCase.execute({ user, purpose: 'reset_password' });
    const first = sender.lastTokenFor(EMAIL, 'reset_password');

    clock.advance(59_000);
    expect(await useCase.execute({ user, purpose: 'reset_password' })).toBe('throttled');

    expect(sender.sent).toHaveLength(1);
    expect(await consume(first, 'reset_password')).toBe(user.id);
  });

  it('a los 60 s se envía otro y el anterior deja de valer (RF-24, RF-25)', async () => {
    const { useCase, user, sender, clock, consume } = await setup();
    await useCase.execute({ user, purpose: 'verify_email' });
    const first = sender.lastTokenFor(EMAIL, 'verify_email');

    clock.advance(60_000);
    expect(await useCase.execute({ user, purpose: 'verify_email' })).toBe('sent');

    const second = sender.lastTokenFor(EMAIL, 'verify_email');
    expect(second).not.toBe(first);
    expect(await consume(first)).toBeNull();
    expect(await consume(second)).toBe(user.id);
  });

  it('si el envío falla devuelve failed y registra un aviso sin el email ni el token (RF-07, RF-11, RNF-03)', async () => {
    const { useCase, user, sender } = await setup();
    sender.failNext();

    expect(await useCase.execute({ user, purpose: 'reset_password' })).toBe('failed');

    expect(warn).toHaveBeenCalledTimes(1);
    const logged = String(warn.mock.calls[0]?.[0]);
    expect(JSON.parse(logged)).toEqual({ event: 'EMAIL_DELIVERY_FAILED', purpose: 'reset_password' });
    expect(logged).not.toContain(EMAIL);
  });

  it('un envío correcto o limitado no registra nada', async () => {
    const { useCase, user, clock } = await setup();
    await useCase.execute({ user, purpose: 'verify_email' });
    clock.advance(1000);
    await useCase.execute({ user, purpose: 'verify_email' });
    expect(warn).not.toHaveBeenCalled();
  });
});
