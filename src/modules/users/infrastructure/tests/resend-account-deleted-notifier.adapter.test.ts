import type { AccountDeletedNotice } from '../../domain/account-deleted-notifier.port.js';
import { ResendAccountDeletedNotifier } from '../resend-account-deleted-notifier.adapter.js';
import { RESEND_EMAILS_URL } from '../resend-email.client.js';

const jest = import.meta.jest;

// Texto inventado: los tests nunca usan la clave real de Resend (RNF-02 de la 006)
const API_KEY = 're_test_key';
const FROM = 'Kompitu <no-reply@mail.yandrydev.cloud>';
const ORIGIN = 'http://localhost:5173';
const REGISTER_LINK = `${ORIGIN}/register`;
const NOTICE: AccountDeletedNotice = { to: 'ana@example.com', name: 'Ana' };

type FetchInput = Parameters<typeof fetch>[0];

function fakeFetch(answer: () => Promise<Response>) {
  return jest.fn((_input: FetchInput, _init?: RequestInit) => answer());
}

const accepted = async () => new Response(JSON.stringify({ id: 'email-id' }), { status: 200 });

interface SentBody {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
}

async function notifyAndRead(notice = NOTICE): Promise<SentBody> {
  const fetchFn = fakeFetch(accepted);
  await new ResendAccountDeletedNotifier(API_KEY, FROM, ORIGIN, fetchFn).notify(notice);
  expect(fetchFn.mock.calls[0]?.[0]).toBe(RESEND_EMAILS_URL);
  return JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body)) as SentBody;
}

describe('ResendAccountDeletedNotifier (RF-05, RF-06 de la 007)', () => {
  it('envía a Resend desde el remitente configurado al email de la cuenta borrada, con su asunto', async () => {
    const body = await notifyAndRead();
    expect(body.from).toBe(FROM);
    expect(body.to).toEqual(['ana@example.com']);
    expect(body.subject).toBe('Tu cuenta de Kompitu se ha eliminado');
  });

  it('saluda por el nombre o con «Hola,» si la cuenta no tenía', async () => {
    expect((await notifyAndRead()).text.startsWith('Hola, Ana.\n')).toBe(true);
    expect((await notifyAndRead({ ...NOTICE, name: null })).text.startsWith('Hola,\n')).toBe(true);
  });

  it('explica la baja y que se puede crear otra cuenta, en HTML y en texto plano', async () => {
    const { html, text } = await notifyAndRead();
    for (const line of [
      'Hemos eliminado tu cuenta de Kompitu y todos sus datos: tareas, avisos, sesiones pomodoro y rachas. No se pueden recuperar.',
      'Puedes crear una cuenta nueva con este email cuando quieras.',
    ]) {
      expect(html).toContain(line);
      expect(text).toContain(line);
    }
  });

  it('el botón «Crear una cuenta nueva» lleva al registro del frontend', async () => {
    const { html, text } = await notifyAndRead();
    expect(html).toContain('>Crear una cuenta nueva</a>');
    expect(html).toContain(`href="${REGISTER_LINK}"`);
    expect(text).toContain(`Crear una cuenta nueva: ${REGISTER_LINK}`);
  });

  it('avisa de qué hacer si no ha sido él, en HTML y en texto plano (HU-02, RF-05)', async () => {
    const { html, text } = await notifyAndRead();
    const note = 'Si no has sido tú, alguien conocía tu contraseña: cámbiala en los demás sitios donde la uses.';
    expect(html).toContain(`>${note}</p>`);
    expect(text.endsWith(`\n\n${note}`)).toBe(true);
  });

  it('sin token, sin caducidad y sin «ignora este email»', async () => {
    const { html, text } = await notifyAndRead();
    for (const content of [html, text]) {
      expect(content).not.toContain('token');
      expect(content).not.toContain('Caduca');
      expect(content).not.toContain('ignora este email');
    }
  });

  it('una respuesta 2xx → sent; un fallo de Resend → failed sin lanzar', async () => {
    const ok = new ResendAccountDeletedNotifier(API_KEY, FROM, ORIGIN, fakeFetch(accepted));
    expect(await ok.notify(NOTICE)).toBe('sent');
    const down = new ResendAccountDeletedNotifier(
      API_KEY,
      FROM,
      ORIGIN,
      fakeFetch(async () => new Response('{"message":"error"}', { status: 500 })),
    );
    expect(await down.notify(NOTICE)).toBe('failed');
  });
});
