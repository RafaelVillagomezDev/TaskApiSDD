import { ResendAccountEmailSender } from '../resend-account-email-sender.adapter.js';
import { RESEND_EMAILS_URL } from '../resend-email.client.js';

const jest = import.meta.jest;

// Texto inventado: los tests nunca usan la clave real de Resend (RNF-02 de la 006)
const API_KEY = 're_test_key';
const FROM = 'Kompitu <no-reply@mail.yandrydev.cloud>';
const ORIGIN = 'http://localhost:5173';
const TOKEN = 'token-de-email-inventado';
const email = { kind: 'verify_email', to: 'ana@example.com', name: 'Ana', token: TOKEN } as const;

type FetchInput = Parameters<typeof fetch>[0];

// Sustituto de fetch que devuelve lo que se indique y guarda las llamadas
function fakeFetch(answer: () => Promise<Response>) {
  return jest.fn((_input: FetchInput, _init?: RequestInit) => answer());
}

const accepted = async () => new Response(JSON.stringify({ id: 'email-id' }), { status: 200 });

function sentBody(fetchFn: ReturnType<typeof fakeFetch>): Record<string, unknown> {
  const init = fetchFn.mock.calls[0]?.[1];
  return JSON.parse(String(init?.body)) as Record<string, unknown>;
}

describe('ResendAccountEmailSender', () => {
  const consoleSpies = ['log', 'warn', 'error', 'info', 'debug'] as const;
  let spies: jest.SpyInstance[];

  beforeEach(() => {
    spies = consoleSpies.map((method) => jest.spyOn(console, method).mockImplementation(() => undefined));
  });

  afterEach(() => {
    // Ninguna llamada a console.*: ni la clave ni el token pueden acabar en los registros (RNF-02, RNF-03)
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });

  it('envía con POST a la API de Resend, con la clave en Authorization y un tiempo máximo (D-3, D-4)', async () => {
    const fetchFn = fakeFetch(accepted);
    await new ResendAccountEmailSender(API_KEY, FROM, ORIGIN, fetchFn).send(email);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(RESEND_EMAILS_URL);
    expect(RESEND_EMAILS_URL).toBe('https://api.resend.com/emails');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${API_KEY}`);
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('el cuerpo lleva remitente, destinatario, asunto, HTML y texto plano (RF-30, RF-31)', async () => {
    const fetchFn = fakeFetch(accepted);
    await new ResendAccountEmailSender(API_KEY, FROM, ORIGIN, fetchFn).send(email);

    const body = sentBody(fetchFn);
    expect(body).toEqual({
      from: FROM,
      to: ['ana@example.com'],
      subject: 'Confirma tu email en Kompitu',
      html: expect.stringContaining('Hola, Ana.'),
      text: expect.stringContaining('Hola, Ana.'),
    });
  });

  it.each([
    ['verify_email', `${ORIGIN}/verify-email#token=${TOKEN}`],
    ['reset_password', `${ORIGIN}/reset-password#token=${TOKEN}`],
  ] as const)('%s: el enlace lleva el token en el fragmento (RF-32)', async (kind, link) => {
    const fetchFn = fakeFetch(accepted);
    await new ResendAccountEmailSender(API_KEY, FROM, ORIGIN, fetchFn).send({ ...email, kind });

    const body = sentBody(fetchFn);
    expect(body.html).toContain(`href="${link}"`);
    expect(body.text).toContain(link);
  });

  it('una respuesta 2xx → sent', async () => {
    const fetchFn = fakeFetch(accepted);
    expect(await new ResendAccountEmailSender(API_KEY, FROM, ORIGIN, fetchFn).send(email)).toBe('sent');
  });

  it.each([
    ['422 (remitente o destinatario rechazado)', 422],
    ['429 (cuota agotada)', 429],
    ['500', 500],
  ])('una respuesta %s → failed sin lanzar', async (_case, status) => {
    const fetchFn = fakeFetch(async () => new Response('{"message":"error"}', { status }));
    expect(await new ResendAccountEmailSender(API_KEY, FROM, ORIGIN, fetchFn).send(email)).toBe('failed');
  });

  it.each([
    ['error de red', new TypeError('fetch failed')],
    ['tiempo agotado', new DOMException('The operation was aborted due to timeout', 'TimeoutError')],
  ])('%s → failed sin lanzar', async (_case, error) => {
    const fetchFn = fakeFetch(async () => {
      throw error;
    });
    expect(await new ResendAccountEmailSender(API_KEY, FROM, ORIGIN, fetchFn).send(email)).toBe('failed');
  });
});
