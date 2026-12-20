import { renderAccountEmail } from '../account-email.template.js';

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
