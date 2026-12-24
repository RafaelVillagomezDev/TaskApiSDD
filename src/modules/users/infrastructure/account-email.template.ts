import type { EmailTokenPurpose } from '../domain/email-token.value-object.js';

export interface AccountEmailContent {
  kind: EmailTokenPurpose;
  name: string | null;
  // Enlace al frontend con el token en el fragmento (RF-32)
  link: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

interface EmailCopy {
  subject: string;
  title: string;
  intro: string;
  button: string;
  // Línea extra; solo la recuperación avisa del cierre de sesiones (RF-31)
  note: string | null;
}

// Textos de cada email (plan de la 006, 5.6): solo español (RF-30)
const COPY: Record<EmailTokenPurpose, EmailCopy> = {
  verify_email: {
    subject: 'Confirma tu email en Kompitu',
    title: 'Confirma tu email',
    intro: 'Pulsa el botón para confirmar tu email y activar tu cuenta de Kompitu.',
    button: 'Verificar email',
    note: null,
  },
  reset_password: {
    subject: 'Restablece tu contraseña de Kompitu',
    title: 'Restablece tu contraseña',
    intro: 'Hemos recibido una petición para cambiar la contraseña de tu cuenta de Kompitu.',
    button: 'Cambiar contraseña',
    note: 'Al cambiarla se cerrarán todas tus sesiones.',
  },
};

const EXPIRY_NOTICE = 'Caduca en 10 minutos';
const IGNORE_NOTICE = 'Si no lo has pedido tú, ignora este email.';
const FALLBACK_INTRO = '¿El botón no funciona? Copia este enlace en tu navegador:';

// Sistema de diseño de Kompitu (TaskFrontSDD/DESIGN.md) adaptado a clientes de correo (RNF-06)
const FONT_STACK = "Inter, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// El nombre lo escribe el usuario: nunca entra sin escapar en el HTML (D-8)
const escapeHtml = (value: string): string => value.replaceAll(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);

const greeting = (name: string | null): string => (name ? `Hola, ${name}.` : 'Hola,');

// Modo oscuro con los valores Coal; los clientes que no lo admiten se quedan con el modo claro
const DARK_MODE_STYLES = `
    @media (prefers-color-scheme: dark) {
      .k-page { background-color: #191816 !important; }
      .k-card { background-color: #22201E !important; border-color: #34312D !important; }
      .k-text { color: #EEEAE4 !important; }
      .k-muted { color: #A8A29A !important; }
      .k-brand, .k-link { color: #6FD3C4 !important; }
      .k-button { background-color: #5CC8B8 !important; color: #191816 !important; }
      .k-badge { background-color: #3B2C14 !important; color: #E8B25A !important; }
      .k-divider { border-color: #34312D !important; }
    }`;

// Botón del email: texto y destino
export interface EmailButton {
  label: string;
  href: string;
}

// Contenido de un email cualquiera; la plantilla pone el diseño (plan de la 007, 5.2)
export interface EmailContent {
  subject: string;
  title: string;
  // Para el saludo; null → «Hola,»
  greetingName: string | null;
  paragraphs: string[];
  button: EmailButton | null;
  // Etiqueta destacada bajo el botón (la caducidad de los enlaces de la 006)
  badge: string | null;
  note: string | null;
  // Línea pequeña fuera de la tarjeta
  footer: string | null;
}

const TEXT_STYLE = 'font-size:16px;line-height:1.6;color:#2A2622;';
const PARAGRAPH_GAP = '0 0 16px';
const LAST_PARAGRAPH_GAP = '0 0 24px';

function paragraphsHtml(lines: string[]): string {
  return lines
    .map((line, index) => {
      const margin = index === lines.length - 1 ? LAST_PARAGRAPH_GAP : PARAGRAPH_GAP;
      return `<p class="k-text" style="margin:${margin};${TEXT_STYLE}">${escapeHtml(line)}</p>`;
    })
    .join('\n              ');
}

function buttonHtml(button: EmailButton): string {
  const href = escapeHtml(button.href);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td class="k-button" style="border-radius:8px;background-color:#0F6E66;">
                    <a class="k-button" href="${href}" style="display:inline-block;padding:12px 24px;font-size:16px;line-height:24px;font-weight:600;color:#FFFDFA;text-decoration:none;border-radius:8px;background-color:#0F6E66;">${escapeHtml(button.label)}</a>
                  </td>
                </tr>
              </table>`;
}

function fallbackHtml(button: EmailButton): string {
  const href = escapeHtml(button.href);
  return `<hr class="k-divider" style="margin:24px 0;border:0;border-top:1px solid #E7E2DB;">
              <p class="k-muted" style="margin:0;font-size:14px;line-height:1.5;color:#6B645C;">${FALLBACK_INTRO}<br><a class="k-link" href="${href}" style="color:#0F6E66;word-break:break-all;">${href}</a></p>`;
}

function badgeHtml(badge: string): string {
  return `<p style="margin:16px 0 0;"><span class="k-badge" style="display:inline-block;padding:2px 8px;border-radius:9999px;font-size:12px;line-height:1.4;font-weight:500;background-color:#FBEFD9;color:#8A5A0C;">${escapeHtml(badge)}</span></p>`;
}

function noteHtml(note: string): string {
  return `<p class="k-text" style="margin:16px 0 0;${TEXT_STYLE}">${escapeHtml(note)}</p>`;
}

function footerHtml(footer: string): string {
  return `
          <tr>
            <td class="k-muted" style="padding:16px 0 0;font-size:12px;line-height:1.4;color:#6B645C;">${escapeHtml(footer)}</td>
          </tr>`;
}

// Bloques opcionales del cuerpo de la tarjeta, en orden; los ausentes no dejan línea
function cardBodyHtml(content: EmailContent): string {
  const { button, badge, note } = content;
  return [
    `<p class="k-text" style="margin:${PARAGRAPH_GAP};${TEXT_STYLE}">${escapeHtml(greeting(content.greetingName))}</p>`,
    paragraphsHtml(content.paragraphs),
    button ? buttonHtml(button) : null,
    badge ? badgeHtml(badge) : null,
    // La nota conserva su línea aunque falte: así los emails de la 006 salen idénticos (CE-03 de la 007)
    note ? noteHtml(note) : '',
    button ? fallbackHtml(button) : null,
  ]
    .filter((block): block is string => block !== null)
    .join('\n              ');
}

function renderHtml(content: EmailContent): string {
  const subject = escapeHtml(content.subject);
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${subject}</title>
  <style>${DARK_MODE_STYLES}
  </style>
</head>
<body class="k-page" style="margin:0;padding:0;background-color:#F7F5F2;">
  <table role="presentation" class="k-page" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F7F5F2;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:512px;font-family:${FONT_STACK};">
          <tr>
            <td class="k-brand" style="padding:0 0 16px;font-size:22px;font-weight:700;color:#0F6E66;">Kompitu</td>
          </tr>
          <tr>
            <td class="k-card" style="background-color:#FFFDFA;border:1px solid #E7E2DB;border-radius:12px;padding:24px;">
              <h1 class="k-text" style="margin:0 0 16px;font-size:22px;line-height:1.4;font-weight:600;color:#2A2622;">${escapeHtml(content.title)}</h1>
              ${cardBodyHtml(content)}
            </td>
          </tr>${content.footer ? footerHtml(content.footer) : ''}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// Texto plano con el mismo contenido y orden que el HTML; cada bloque, separado por una línea en blanco
function renderText(content: EmailContent): string {
  const { button, badge, note, footer } = content;
  const closing = [badge ? `${badge}.` : null, note].filter((line): line is string => line !== null);
  const blocks = [
    greeting(content.greetingName),
    ...content.paragraphs,
    button ? `${button.label}: ${button.href}` : null,
    closing.length > 0 ? closing.join('\n') : null,
    footer,
  ];
  return blocks.filter((block): block is string => block !== null).join('\n\n');
}

// Email en HTML y texto plano con el mismo contenido (RF-05 y RNF-04 de la 007; RF-31 y RNF-06 de la 006)
export function renderEmail(content: EmailContent): RenderedEmail {
  return { subject: content.subject, html: renderHtml(content), text: renderText(content) };
}

// Emails con token de la 006: su contenido sobre la plantilla común (RF-31; plan de la 006, 5.6 y D-8)
export function renderAccountEmail(content: AccountEmailContent): RenderedEmail {
  const copy = COPY[content.kind];
  return renderEmail({
    subject: copy.subject,
    title: copy.title,
    greetingName: content.name,
    paragraphs: [copy.intro],
    button: { label: copy.button, href: content.link },
    badge: EXPIRY_NOTICE,
    note: copy.note,
    footer: IGNORE_NOTICE,
  });
}
