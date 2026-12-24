# Plan: Aviso por email al darse de baja
Spec: `sdd/007-account-deletion-email/spec.md` (Aprobada) · Estado: Aprobado · Fecha: 2026-12-24

Los RF, RNF, CE y S de este plan son los de la spec 007; cuando se cita otra funcionalidad se indica («RF-29 de la 002», «D-3 de la 006»). Las decisiones de este plan se numeran D-1, D-2… dentro de la 007.

## 1. Resumen técnico

Todo vive en el módulo `users`. No hay tablas, migraciones, variables de entorno ni dependencias nuevas.

1. **Plantilla genérica.** `account-email.template.ts` gana `renderEmail(content)`, que recibe por parámetro todo lo que cambia entre emails: asunto, título, saludo, párrafos, botón opcional, insignia opcional, nota opcional y pie opcional. `renderAccountEmail` (verificación y recuperación de la 006) pasa a construir ese contenido y llamar a `renderEmail`. Sus emails salen idénticos (CE-03).
2. **Helper de envío.** La llamada a la API de Resend (POST, cabeceras, límite de 5 s y la garantía de no lanzar nunca) sale de `ResendAccountEmailSender` a `resend-email.client.ts`. El adaptador de la 006 y el nuevo lo comparten.
3. **Puerto y adaptador nuevos.** `AccountDeletedNotifier` (dominio) y `ResendAccountDeletedNotifier` (infraestructura). El adaptador monta el contenido de RF-05 con el botón a `<CORS_ORIGIN>/register` (RF-06), lo pinta con `renderEmail` y lo envía con el helper.
4. **Borrado que dice si borró.** `UserRepository.delete` devuelve `boolean` (`deleteMany().count > 0`). Así, de dos `DELETE /me` simultáneos solo avisa el que borra la fila.
5. **Caso de uso.** `DeleteAccountUseCase` confirma la contraseña, borra, limpia los intentos y, si ha borrado y el aviso está activo (`!EMAIL_AUTO_VERIFY`), llama al notificador. Si el envío falla, registra un aviso sin datos de la cuenta y responde igual.

## 2. Comprobación constitucional

**Excepciones usadas:** ninguna.

| Principio | Cómo lo cumple este plan | Estado |
| :--- | :--- | :--- |
| **I. Stack cerrado** | Sin dependencias nuevas: el `fetch` nativo y la plantilla escrita a mano de la 006 (D-3 y D-8 de la 006). | ✅ |
| **II. Sin spec no hay cambio** | Todo el comportamiento sale de la spec 007 (*Aprobada*): envío (RF-01 a RF-04), contenido (RF-05, RF-06) y `DELETE /me` sin cambios en el contrato. Las decisiones de la sección 7 son técnicas. | ✅ |
| **III. Tests y calidad** | Test del caso de uso ampliado, tests nuevos del adaptador, del helper y de la plantilla genérica, regresión de los emails de la 006 y test HTTP de `DELETE /me` con el envío fallido (sección 10). Resend se simula siempre (RNF-03). La extracción del helper y de `renderEmail` evita la duplicación que SonarQube mediría entre los dos adaptadores. | ✅ |
| **IV. Migraciones y secretos** | Sin cambios de esquema. Reutiliza `RESEND_API_KEY`, `EMAIL_FROM` y `CORS_ORIGIN`, que ya viven solo en `.env.*` y Dokploy. | ✅ |
| **V. Separación hexagonal** | `domain/` gana un puerto sin frameworks. `application/` solo conoce el puerto y un `boolean` de configuración. El HTML, las URLs y `fetch` quedan en `infrastructure/`. Ningún otro módulo cambia. | ✅ |
| **VI. Clarificar antes de suponer** | La spec está *Aprobada* y sin marcas `[NEEDS CLARIFICATION]`. | ✅ |
| **VII. Formato de respuesta único** | `DELETE /me` sigue respondiendo `200` con `data: null` y el mismo mensaje, envíe o no el aviso. | ✅ |

## 3. Estructura de archivos

### `src/modules/users/`
```text
domain/
├── account-deleted-notifier.port.ts            # NUEVO: notify({ to, name }) → 'sent' | 'failed'; nunca lanza
└── user.repository.ts                          # delete(id) → Promise<boolean>
application/
├── delete-account.use-case.ts                  # + notificador y notifyOnDelete; envía tras borrar (RF-01 a RF-04)
└── tests/delete-account.use-case.test.ts       # ampliado
infrastructure/
├── account-email.template.ts                   # + renderEmail(content) genérico; renderAccountEmail encima de él
├── resend-email.client.ts                      # NUEVO: sendResendEmail(...) → 'sent' | 'failed' (POST, 5 s, sin lanzar)
├── resend-account-email-sender.adapter.ts      # delega en sendResendEmail
├── resend-account-deleted-notifier.adapter.ts  # NUEVO: contenido de RF-05, botón a <origen>/register
├── prisma-user.repository.ts                   # delete devuelve count > 0
└── tests/
    ├── account-email.template.test.ts          # + renderEmail y regresión byte a byte de los emails de la 006
    ├── resend-email.client.test.ts             # NUEVO: casos de red que hoy prueba el test del adaptador de la 006
    ├── resend-account-email-sender.adapter.test.ts      # sigue en verde
    ├── resend-account-deleted-notifier.adapter.test.ts  # NUEVO
    ├── prisma-user.repository.int.test.ts      # + delete devuelve true / false
    └── me.routes.test.ts                       # + DELETE /me con el envío fallido y con el aviso desactivado
```

### `src/` (raíz) y `tests/`
- `src/dependency.container.ts`: crea `ResendAccountDeletedNotifier(apiKey, from, corsOrigin)` y lo pasa a `DeleteAccountUseCase` con `!config.email.autoVerify`.
- `tests/support/in-memory-user.repository.ts`: `delete` devuelve `this.rows.delete(id)`, que ya es `boolean`.
- `tests/support/`: fake `InMemoryAccountDeletedNotifier`, que guarda los avisos y puede simular `'failed'`.
- `tests/support/test.container.ts`: lo cablea como el emisor de la 006.

### Documentación
- `sdd/007-account-deletion-email/tasks.md` y `quickstart.md` (QS-01: aviso real con `EMAIL_AUTO_VERIFY=false`; QS-R en producción).
- `README.md` (Gobierno 7). `AGENTS.md` no cambia: sin comandos, variables ni estructura nuevas.

## 4. Modelo de datos

Sin cambios. La cascada de `users` (RF-29 de la 002) se mantiene.

## 5. Lógica principal

### 5.1 Borrado y aviso (`DeleteAccountUseCase`, RF-01 a RF-04)
```text
user    = confirmPassword.execute(userId, password)   // WRONG_PASSWORD / TOO_MANY_ATTEMPTS: no se borra ni se envía
deleted = users.delete(user.id)
loginAttempts.clear(user.email)
si deleted y notifyOnDelete:
    result = notifier.notify({ to: user.email, name: user.name })
    si result === 'failed': console.warn({ event: 'ACCOUNT_DELETED_EMAIL_FAILED' })   // sin email ni nombre (RNF-02)
```
El email y el nombre se leen de `user` antes de borrar, porque después la fila ya no existe. `notifyOnDelete` es `false` con `EMAIL_AUTO_VERIFY=true` (RF-04).

### 5.2 Plantilla genérica (`renderEmail`, RF-05, RNF-04)
```ts
interface EmailContent {
  subject: string;
  title: string;
  greetingName: string | null;              // null → «Hola,»
  paragraphs: string[];
  button: { label: string; href: string } | null;
  badge: string | null;                     // la 006: «Caduca en 10 minutos»
  note: string | null;
  footer: string | null;                    // la 006: «Si no lo has pedido tú, ignora este email.»
}
```
- Escapa todos los textos y el `href` (D-8 de la 006).
- Con `button`, pinta el botón y el bloque «¿El botón no funciona? Copia este enlace…». Sin `button`, ninguno de los dos.
- El texto plano sigue el mismo orden: saludo, párrafos, `<label>: <href>`, insignia, nota y pie.
- `renderAccountEmail` traduce cada `EmailTokenPurpose` a un `EmailContent` con sus textos de `COPY`, el botón con el enlace, la insignia de caducidad y el pie.

### 5.3 Aviso de baja (`ResendAccountDeletedNotifier`, RF-05, RF-06)
`EmailContent` con el asunto, el título y los párrafos de RF-05, el botón «Crear una cuenta nueva» a `${frontendOrigin}/register`, sin insignia, con la nota «Si no has sido tú…» y sin pie. Se pinta con `renderEmail` y se envía con `sendResendEmail`.

### 5.4 Helper de envío (`sendResendEmail`)
`sendResendEmail({ apiKey, from, to, email: RenderedEmail, fetchFn })`: el mismo POST a `RESEND_EMAILS_URL`, con `AbortSignal.timeout(EMAIL_SEND_TIMEOUT_MS)`, que devuelve `response.ok ? 'sent' : 'failed'` y `'failed'` ante cualquier excepción. Recibe un objeto: así no pasa de 4 parámetros (AGENTS.md §8).

## 6. Interfaz

Sin cambios en el contrato (spec, «Contrato de la API»). `DELETE /me` tarda como mucho 5 s más cuando Resend no responde (RNF-01).

## 7. Decisiones técnicas

- **D-1 — Puerto y adaptador propios**, a petición del responsable del proyecto (clarificación de la spec). Se descarta ampliar `AccountEmail` de la 006 con un tipo sin token: mezclaría un email informativo con los de enlace de un solo uso, y `token` dejaría de ser obligatorio.
- **D-2 — Una plantilla parametrizada en lugar de una plantilla por email.** El HTML, los estilos y el modo oscuro están en un solo sitio, y cada email solo aporta su contenido. Se descarta copiar `renderHtml` para el aviso: SonarQube mediría la duplicación (≤ 3 %) y los dos HTML acabarían distintos.
- **D-3 — Helper como función y no como clase base.** Los dos adaptadores componen `sendResendEmail` en lugar de heredar de una clase abstracta: menos acoplamiento y se prueba solo.
- **D-4 — `delete` devuelve `boolean`.** Es la forma más barata de que solo avise quien borra la fila (caso límite de la spec): `deleteMany` ya devuelve `count` y el `Map` del fake ya devuelve `boolean`. Se descarta comprobar antes con `findById`, que deja una carrera entre la comprobación y el borrado.
- **D-5 — El aviso se espera dentro de la petición** (hasta 5 s), como los emails de la 006. Se descarta lanzarlo con `void`: si el proceso se para, el aviso se pierde sin registrarlo, y los tests tendrían que esperar a una promesa suelta.
- **D-6 — El interruptor es un `boolean` del constructor**, como `autoVerify` en `RegisterUserUseCase`. `notifyOnDelete = !config.email.autoVerify`. No se añade otra variable.
- **D-7 — Regresión de la 006 con valores esperados fijos.** Antes de tocar la plantilla, el test guarda el asunto, el HTML y el texto actuales de los dos emails como esperados (constantes en el test, no snapshots de Jest). Después del cambio deben coincidir byte a byte (CE-03).

## 8. Complexity Tracking

### Dependencias
Ninguna nueva.

### Piezas nuevas
Un puerto, un adaptador, un helper de infraestructura, una función de plantilla y un fake de tests.

## 9. Riesgos

- **R-1 — Romper los emails de la 006 al generalizar la plantilla.** Mitigación: D-7, con la regresión escrita antes de refactorizar.
- **R-2 — Un aviso perdido.** Sin reintento ni bandeja de salida (fuera de alcance), un fallo de Resend deja la baja sin aviso. Se acepta: queda en los registros (RF-03).
- **R-3 — Latencia de `DELETE /me`.** Hasta 5 s si Resend no responde (D-5). RNF-01 excluye ese tiempo.
- **R-4 — Cambiar la firma de `UserRepository.delete`.** Llamantes actuales: `DeleteAccountUseCase`, `reset-password.use-case.test.ts` y `prisma-user.repository.int.test.ts`. Ninguno usa el resultado, así que siguen compilando.

## 10. Estrategia de tests

- **Caso de uso** (fakes): con la contraseña correcta borra y después avisa con el email y el nombre; con `WRONG_PASSWORD` ni borra ni avisa; con `notifyOnDelete=false` borra sin avisar; si `delete` devuelve `false`, no avisa; si el aviso devuelve `'failed'`, no lanza y registra `ACCOUNT_DELETED_EMAIL_FAILED` sin el email ni el nombre (espía de `console.warn`).
- **Plantilla:** `renderEmail` con y sin botón, insignia, nota y pie; nombre `<b>Ana</b>` escapado; sin nombre → «Hola,»; `href` escapado. Regresión D-7.
- **Helper:** cabeceras, cuerpo, `2xx` → `'sent'`, `4xx`/`5xx`, red caída y tiempo agotado → `'failed'`.
- **Adaptador del aviso:** asunto, párrafos de RF-05, enlace `<origen>/register` en el HTML y en el texto, sin «Caduca» ni «ignora este email».
- **Repositorio (integración):** `delete` devuelve `true` la primera vez y `false` la segunda.
- **HTTP** (`me.routes.test.ts`): `DELETE /me` responde el mismo `200` con el aviso enviado, fallido o desactivado, y el fake recibe exactamente un aviso.

## 11. Trazabilidad

| Requisito | Dónde |
| :--- | :--- |
| RF-01, RF-02, RF-03, RF-04 | `delete-account.use-case.ts`, `user.repository.ts`, `prisma-user.repository.ts`, `dependency.container.ts` |
| RF-05, RF-06, RNF-04 | `resend-account-deleted-notifier.adapter.ts`, `account-email.template.ts` |
| RNF-01 | `resend-email.client.ts` (5 s) |
| RNF-02 | `delete-account.use-case.ts` (aviso sin datos) |
| RNF-03 | fakes de `tests/support/` |
| CE-03 | `account-email.template.test.ts` (D-7) |

## Registro de cambios

- **2026-12-24** — Creación a partir de la spec 007 *Aprobada*. Estado → *Borrador*, pendiente de la aprobación del responsable del proyecto.
- **2026-12-24** — Aprobado por el responsable del proyecto. Estado → *Aprobado*.
