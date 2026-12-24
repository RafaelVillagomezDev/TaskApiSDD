import { renderAccountEmail, renderEmail, type EmailContent } from '../account-email.template.js';
import { EMAILS_006 } from './fixtures/account-email-006.fixture.js';

const VERIFY_LINK = 'https://kompitu.yandrydev.cloud/verify-email#token=abc123';
const RESET_LINK = 'https://kompitu.yandrydev.cloud/reset-password#token=def456';

const verification = (name: string | null = 'Ana') =>
  renderAccountEmail({ kind: 'verify_email', name, link: VERIFY_LINK });
const reset = (name: string | null = 'Ana') => renderAccountEmail({ kind: 'reset_password', name, link: RESET_LINK });

describe('renderAccountEmail (RF-31, RNF-06; plan de la 006, 5.6 y D-8)', () => {
  it('verificación: asunto, título, botón y aviso de caducidad', () => {
    const email = verification();
    expect(email.subject).toBe('Confirma tu email en Kompitu');
    expect(email.html).toContain('Confirma tu email');
    expect(email.html).toContain('Verificar email');
    expect(email.html).toContain('Caduca en 10 minutos');
    expect(email.html).not.toContain('se cerrarán todas tus sesiones');
  });

  it('recuperación: asunto, título, botón y aviso de que se cierran las sesiones', () => {
    const email = reset();
    expect(email.subject).toBe('Restablece tu contraseña de Kompitu');
    expect(email.html).toContain('Restablece tu contraseña');
    expect(email.html).toContain('Cambiar contraseña');
    expect(email.html).toContain('Al cambiarla se cerrarán todas tus sesiones.');
    expect(email.text).toContain('Al cambiarla se cerrarán todas tus sesiones.');
  });

  it.each([
    ['verificación', verification, VERIFY_LINK],
    ['recuperación', reset, RESET_LINK],
  ])('%s: el enlace va en el botón, en el enlace de respaldo y en el texto plano', (_case, render, link) => {
    const email = render();
    expect(email.html.split(`href="${link}"`)).toHaveLength(3);
    expect(email.html).toContain(`>${link}<`);
    expect(email.text).toContain(link);
  });

  it.each([
    ['verificación', verification],
    ['recuperación', reset],
  ])('%s: aviso de ignorar el email si no lo ha pedido, en HTML y en texto plano', (_case, render) => {
    const email = render();
    expect(email.html).toContain('Si no lo has pedido tú, ignora este email.');
    expect(email.text).toContain('Si no lo has pedido tú, ignora este email.');
    expect(email.text).toContain('Caduca en 10 minutos');
  });

  it('saluda por el nombre, escapado en el HTML', () => {
    const email = verification('<script>alert("x")</script> & \'Ana\'');
    expect(email.html).toContain('Hola, &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;Ana&#39;.');
    expect(email.html).not.toContain('<script>');
    expect(email.text).toContain('Hola, <script>alert("x")</script> & \'Ana\'.');
  });

  it('sin nombre saluda con «Hola»', () => {
    expect(verification(null).html).toContain('Hola,');
    expect(verification(null).text.startsWith('Hola,\n')).toBe(true);
  });

  it('en español, sin imágenes ni recursos externos, con modo oscuro y los colores de Kompitu', () => {
    const { html } = verification();
    expect(html).toContain('<html lang="es">');
    expect(html).not.toMatch(/<img|<link|@import|url\(/i);
    expect(html.match(/https?:\/\/[^"<\s]+/g)?.every((url) => url === VERIFY_LINK)).toBe(true);
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('#0F6E66');
    expect(html).toContain('#F7F5F2');
  });
});

describe('renderAccountEmail: regresión de los emails de la 006 (CE-03 y D-7 de la 007)', () => {
  it.each([
    ['verificación con nombre', 'verifyNamed', () => verification()],
    ['verificación sin nombre', 'verifyAnonymous', () => verification(null)],
    ['recuperación con nombre', 'resetNamed', () => reset()],
    ['recuperación sin nombre', 'resetAnonymous', () => reset(null)],
  ] as const)('%s: asunto, HTML y texto idénticos a los de antes', (_case, key, render) => {
    const email = render();
    expect(email.subject).toBe(EMAILS_006[key].subject);
    expect(email.html).toBe(EMAILS_006[key].html);
    expect(email.text).toBe(EMAILS_006[key].text);
  });
});

const CONTENT: EmailContent = {
  subject: 'Asunto de prueba',
  title: 'Título de prueba',
  greetingName: 'Ana',
  paragraphs: ['Primer párrafo.', 'Segundo párrafo.'],
  button: { label: 'Abrir', href: 'https://kompitu.yandrydev.cloud/register' },
  badge: null,
  note: null,
  footer: null,
};

describe('renderEmail: contenido por parámetro (plan de la 007, 5.2)', () => {
  it('asunto, título y párrafos en el HTML y en el texto plano', () => {
    const email = renderEmail(CONTENT);
    expect(email.subject).toBe('Asunto de prueba');
    expect(email.html).toContain('>Título de prueba</h1>');
    expect(email.html).toContain('>Primer párrafo.</p>');
    expect(email.html).toContain('>Segundo párrafo.</p>');
    expect(email.text).toBe('Hola, Ana.\n\nPrimer párrafo.\n\nSegundo párrafo.\n\nAbrir: https://kompitu.yandrydev.cloud/register');
  });

  it('con botón: el enlace va en el botón y en el bloque de respaldo', () => {
    const { html } = renderEmail(CONTENT);
    expect(html.split('href="https://kompitu.yandrydev.cloud/register"')).toHaveLength(3);
    expect(html).toContain('¿El botón no funciona?');
  });

  it('sin botón: ni botón ni bloque de respaldo, en el HTML ni en el texto', () => {
    const email = renderEmail({ ...CONTENT, button: null });
    expect(email.html).not.toContain('href=');
    expect(email.html).not.toContain('¿El botón no funciona?');
    expect(email.text).toBe('Hola, Ana.\n\nPrimer párrafo.\n\nSegundo párrafo.');
  });

  it('insignia, nota y pie solo aparecen si llegan', () => {
    const bare = renderEmail(CONTENT);
    expect(bare.html).not.toContain('k-badge"');
    const full = renderEmail({ ...CONTENT, badge: 'Insignia', note: 'Nota final.', footer: 'Pie del email.' });
    expect(full.html).toContain('>Insignia</span>');
    expect(full.html).toContain('>Nota final.</p>');
    expect(full.html).toContain('>Pie del email.</td>');
    expect(full.text).toBe(
      'Hola, Ana.\n\nPrimer párrafo.\n\nSegundo párrafo.\n\nAbrir: https://kompitu.yandrydev.cloud/register\n\nInsignia.\nNota final.\n\nPie del email.',
    );
  });

  it('escapa el nombre, los textos y el enlace en el HTML', () => {
    const { html } = renderEmail({
      ...CONTENT,
      greetingName: '<b>Ana</b>',
      paragraphs: ['a < b'],
      button: { label: 'Ir', href: 'https://x.test/?a=1&b="2"' },
    });
    expect(html).toContain('Hola, &lt;b&gt;Ana&lt;/b&gt;.');
    expect(html).toContain('>a &lt; b</p>');
    expect(html).toContain('href="https://x.test/?a=1&amp;b=&quot;2&quot;"');
    expect(html).not.toContain('<b>Ana</b>');
  });

  it('sin nombre saluda con «Hola,»', () => {
    const email = renderEmail({ ...CONTENT, greetingName: null });
    expect(email.html).toContain('>Hola,</p>');
    expect(email.text.startsWith('Hola,\n')).toBe(true);
  });
});
