import { RESEND_EMAILS_URL, sendResendEmail } from '../resend-email.client.js';

const jest = import.meta.jest;

// Texto inventado: los tests nunca usan la clave real de Resend (RNF-02 de la 006)
const API_KEY = 're_test_key';
const FROM = 'Kompitu <no-reply@mail.yandrydev.cloud>';
const EMAIL = { subject: 'Asunto', html: '<p>Hola</p>', text: 'Hola' };

type FetchInput = Parameters<typeof fetch>[0];

// Sustituto de fetch que devuelve lo que se indique y guarda las llamadas
function fakeFetch(answer: () => Promise<Response>) {
  return jest.fn((_input: FetchInput, _init?: RequestInit) => answer());
}

const accepted = async () => new Response(JSON.stringify({ id: 'email-id' }), { status: 200 });

const send = (fetchFn: typeof fetch) =>
  sendResendEmail({ apiKey: API_KEY, from: FROM, to: 'ana@example.com', email: EMAIL, fetchFn });

describe('sendResendEmail (plan de la 007, 5.4)', () => {
  const consoleSpies = ['log', 'warn', 'error', 'info', 'debug'] as const;
  let spies: jest.SpyInstance[];

  beforeEach(() => {
    spies = consoleSpies.map((method) => jest.spyOn(console, method).mockImplementation(() => undefined));
  });

  afterEach(() => {
    // Ninguna llamada a console.*: la petición lleva la clave (RNF-02 de la 006)
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });

  it('envía con POST a la API de Resend, con la clave en Authorization y un tiempo máximo', async () => {
    const fetchFn = fakeFetch(accepted);
    await send(fetchFn);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe('https://api.resend.com/emails');
    expect(url).toBe(RESEND_EMAILS_URL);
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${API_KEY}`);
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('el cuerpo lleva remitente, destinatario, asunto, HTML y texto plano', async () => {
    const fetchFn = fakeFetch(accepted);
    await send(fetchFn);

    const body = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as unknown;
    expect(body).toEqual({ from: FROM, to: ['ana@example.com'], subject: 'Asunto', html: '<p>Hola</p>', text: 'Hola' });
  });

  it('una respuesta 2xx → sent', async () => {
    expect(await send(fakeFetch(accepted))).toBe('sent');
  });

  it.each([
    ['422 (remitente o destinatario rechazado)', 422],
    ['429 (cuota agotada)', 429],
    ['500', 500],
  ])('una respuesta %s → failed sin lanzar', async (_case, status) => {
    expect(await send(fakeFetch(async () => new Response('{"message":"error"}', { status })))).toBe('failed');
  });

  it.each([
    ['error de red', new TypeError('fetch failed')],
    ['tiempo agotado', new DOMException('The operation was aborted due to timeout', 'TimeoutError')],
  ])('%s → failed sin lanzar', async (_case, error) => {
    const fetchFn = fakeFetch(async () => {
      throw error;
    });
    expect(await send(fetchFn)).toBe('failed');
  });
});
