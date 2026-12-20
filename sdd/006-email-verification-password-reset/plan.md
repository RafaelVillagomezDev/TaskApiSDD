# Plan: Verificación del email y recuperación de la contraseña por email
Spec: `sdd/006-email-verification-password-reset/spec.md` (Aprobada) · Estado: Aprobado · Fecha: 2026-12-19

Los RF, RNF, CE y S de este plan son los de la spec 006; cuando se cita otra funcionalidad se indica («RF-09 de la 002», «D-3 de la 005»). Las decisiones de este plan se numeran D-1, D-2… dentro de la 006.

## 1. Resumen técnico

Todo vive en el módulo `users`. La tabla `users` gana `email_verified_at` (la migración la rellena con `now()` para las cuentas existentes, RF-02), y una tabla nueva, `email_tokens`, guarda **una fila por cuenta y propósito** con la huella SHA-256 del último token enviado, su fecha de envío y su caducidad.

Un caso de uso compartido, `SendEmailTokenUseCase`, emite y envía los tokens del registro, del reenvío y de la recuperación:
1. Genera el token con `TokenService.randomToken()` y guarda su huella con un `INSERT … ON CONFLICT (user_id, purpose) DO UPDATE … WHERE created_at <= ahora − 1 min` atómico. Así sustituye al token anterior del mismo propósito (RF-24) y respeta el límite de 1 por minuto (RF-25) en una sola sentencia.
2. Si se emitió, llama a un puerto nuevo, `AccountEmailSender`, cuyo adaptador `ResendAccountEmailSender` construye el email (HTML y texto, con el diseño de Kompitu) y lo envía con el `fetch` nativo a la API REST de Resend, con `AbortSignal.timeout(5 s)`. El adaptador nunca lanza: devuelve `sent` o `failed`.

Los tokens se consumen con un `DELETE … RETURNING user_id` atómico, filtrado por huella, propósito y caducidad, de modo que solo una petición puede ganar (RF-23). El login comprueba la verificación después del bloqueo y de la contraseña, y un rechazo `EMAIL_NOT_VERIFIED` cuenta como fallo. `TOO_MANY_ATTEMPTS` lleva ahora el tiempo restante en el mensaje y en la cabecera `Retry-After`. El cambio de contraseña con sesión cierra todas las sesiones y borra las cookies. Cuatro rutas nuevas en `/auth`, con un controlador propio. Tres variables de entorno nuevas, validadas al arrancar. No hay dependencias nuevas.

## 2. Comprobación constitucional

**Excepciones usadas:** ninguna.

| Principio | Cómo lo cumple este plan | Estado |
| :--- | :--- | :--- |
| **I. Stack cerrado** | Sin dependencias nuevas: Resend se llama con el `fetch` global de Node 22 y `AbortSignal.timeout`, como Cloudflare en la 005; las huellas y los tokens, `node:crypto` (ya en uso, `CryptoTokenService`); la validación, Zod. Se descarta el SDK `resend` en la sección 8. | ✅ |
| **II. Sin spec no hay cambio** | Todo el comportamiento sale de la spec 006 (*Aprobada*, con la enmienda de la verificación automática): verificación (RF-01 a RF-07, RF-38 a RF-40), login (RF-08, RF-09), reenvío y recuperación (RF-10 a RF-20), cambio de contraseña (RF-21, RF-22), tokens (RF-23 a RF-28), precedencia (RF-29), emails (RF-30 a RF-32), bloqueo (RF-35 a RF-37) y configuración (RF-33, RF-34). Las decisiones de la sección 7 son técnicas. | ✅ |
| **III. Tests y calidad** | Cada caso de uso nuevo con su test (`send-email-token`, `verify-email`, `request-email-verification`, `request-password-reset`, `reset-password`); los de login, registro, cambio de contraseña, confirmación de contraseña y limpieza se amplían; tests del valor de dominio del token, de la plantilla, del adaptador de Resend (con `fetch` simulado), de los repositorios de Prisma (integración), de la configuración, de los schemas y de las rutas (sección 10). Resend se simula siempre (RNF-05). Código según AGENTS.md §8: constantes con nombre (10 min, 1 min, 5 s, 256), sin `any`, promesas esperadas, sin `catch` vacíos. | ✅ |
| **IV. Migraciones y secretos** | Una migración nueva (`<AAAAMMDDHHMMSS>_email_verification`) añade la columna, rellena las cuentas existentes y crea la tabla. `RESEND_API_KEY` vive solo en `.env.dev`, `.env.prod` y Dokploy; `.env.example` lista las variables sin valor; la clave y los tokens nunca se registran (RNF-02, RNF-03). | ✅ |
| **V. Separación hexagonal** | `domain/` gana dos puertos (`AccountEmailSender`, `EmailTokenRepository`) y un valor puro (`email-token.value-object.ts`), sin frameworks. `application/` solo importa de `domain/` y `src/shared/`. `fetch`, Zod, Prisma y las plantillas HTML quedan en `infrastructure/`. La respuesta de Resend se valida en el adaptador. Ningún otro módulo cambia. | ✅ |
| **VI. Clarificar antes de suponer** | La spec está *Aprobada* y sin marcas `[NEEDS CLARIFICATION]`. El problema detectado al planificar (Postman y los E2E no pueden abrir el enlace) se clarificó con el usuario el 2026-12-19 y está en la spec (RF-38 a RF-40). | ✅ |
| **VII. Formato de respuesta único** | `EMAIL_NOT_VERIFIED` e `INVALID_EMAIL_TOKEN` se añaden a `ERROR_CODES` y salen por el `errorHandlerMiddleware`; `Retry-After` es una cabecera y no cambia el sobre. Las rutas nuevas responden `200` con `data: null`; ninguna `204`. | ✅ |

## 3. Estructura de archivos

### Raíz y configuración

| Archivo | Cambio | Qué hace |
| :--- | :--- | :--- |
| `prisma/schema.prisma` | Modificado | `User.emailVerifiedAt` (`email_verified_at`, `Timestamptz(3)`, opcional), enum `EmailTokenPurpose` (`verify_email`, `reset_password`, `@@map("email_token_purpose")`) y modelo `EmailToken` (sección 4). |
| `prisma/migrations/<AAAAMMDDHHMMSS>_email_verification/migration.sql` | Nuevo | Columna, relleno de las cuentas existentes, enum, tabla e índices (sección 4). Se genera con `prisma migrate diff` y se añade a mano el `UPDATE` (AGENTS.md §3). |
| `.env.example` | Modificado | `RESEND_API_KEY=`, `EMAIL_FROM=` y `EMAIL_AUTO_VERIFY=`, sin valores, con un comentario. |
| `AGENTS.md` | Modificado | §3, *Configuración inicial*: las tres variables, sus valores de desarrollo (`EMAIL_AUTO_VERIFY=true`) y producción (`false`), que la API no arranca sin ellas y el orden de despliegue de S-03. |
| `README.md` | Modificado | Estado de la 006, endpoints, códigos de error, variables de entorno, Postman y estructura de `sdd/006-…` (Gobierno 7). |

### `src/shared/`

| Archivo | Cambio | Qué hace |
| :--- | :--- | :--- |
| `domain/error-code.constant.ts` | Modificado | `EMAIL_NOT_VERIFIED` (`403`) e `INVALID_EMAIL_TOKEN` (`400`) en el orden 8, con los mensajes de la spec. |
| `domain/app.error.ts` | Modificado | Cuarto parámetro opcional `retryAfterSeconds?: number`, guardado como propiedad de solo lectura (D-7). |
| `infrastructure/http/error-handler.middleware.ts` | Modificado | Si el `AppError` trae `retryAfterSeconds`, escribe la cabecera `Retry-After` (RF-37). |
| `infrastructure/http/cors.middleware.ts` | Modificado | Al origen permitido le añade `Access-Control-Expose-Headers: Retry-After`, para que el frontend lea la cabecera desde otro origen (RF-37, enmienda del 2026-12-20). |
| `infrastructure/config/app.config.ts` | Modificado | Lee y valida `RESEND_API_KEY`, `EMAIL_FROM` y `EMAIL_AUTO_VERIFY`. `AppConfig` gana `email: { resendApiKey, from, autoVerify }`. En producción rechaza un remitente de `resend.dev` y `EMAIL_AUTO_VERIFY=true` (RF-33, RF-34, RF-39, RF-40). |

### `src/modules/users/`

| Archivo | Cambio | Qué hace |
| :--- | :--- | :--- |
| `domain/email-token.value-object.ts` | Nuevo | Tipo `EmailTokenPurpose = 'verify_email' \| 'reset_password'` y constantes `EMAIL_TOKEN_TTL_MS` (600 000), `EMAIL_TOKEN_RESEND_INTERVAL_MS` (60 000) y `EMAIL_TOKEN_MAX_LENGTH` (256). Función pura `emailTokenSchedule(now)` → `{ expiresAt, throttleCutoff }`. |
| `domain/email-token.repository.ts` | Nuevo | Puerto `EmailTokenRepository`: `issue({ userId, purpose, tokenHash, now, expiresAt, throttleCutoff }): Promise<boolean>` (`false` si hay uno del mismo propósito enviado después de `throttleCutoff`), `consume({ tokenHash, purpose, now }): Promise<string \| null>` (el `userId`, o `null`) y `deleteExpired(now)`. |
| `domain/account-email-sender.port.ts` | Nuevo | Puerto `AccountEmailSender`: `send({ kind: EmailTokenPurpose, to, name, token }): Promise<'sent' \| 'failed'>`. Nunca lanza (D-3). |
| `domain/user.entity.ts` | Modificado | `UserProps` y `NewUser` ganan `emailVerifiedAt: Date \| null`; getter `isEmailVerified`. |
| `domain/user.repository.ts` | Modificado | `markEmailVerified(id, at): Promise<void>`, que solo escribe si aún es `null` (D-9). |
| `domain/session.repository.ts` | Modificado | `deleteAllExcept` se sustituye por `deleteAll(userId): Promise<void>` (RF-17, RF-21); no quedan más usos. |
| `domain/login-throttle.value-object.ts` | Modificado | `remainingLockMs(now): number` y función `tooManyAttemptsError(throttle, now): AppError`, con el mensaje de RF-36 y `retryAfterSeconds` redondeado hacia arriba (RF-37). |
| `domain/turnstile-verdict.value-object.ts` | Modificado | `TurnstileAction` gana `'resend_verification' \| 'forgot_password'` (RF-10). |
| `application/send-email-token.use-case.ts` | Nuevo | `execute({ user, purpose }): Promise<'sent' \| 'throttled' \| 'failed'>`: emite el token (D-1), lo envía y registra el aviso `EMAIL_DELIVERY_FAILED` si falla (RF-07, RF-11). |
| `application/verify-email.use-case.ts` | Nuevo | `execute({ token })`: consume con el propósito `verify_email` y marca la cuenta verificada; sin token válido, `INVALID_EMAIL_TOKEN` (RF-04 a RF-06). No toca los intentos fallidos (RF-35). |
| `application/request-email-verification.use-case.ts` | Nuevo | `execute({ email, turnstileToken? })`: Turnstile con la acción `resend_verification`; si la cuenta existe y no está verificada, `SendEmailTokenUseCase`; si no, nada (RF-10 a RF-13). Nunca revela el resultado. |
| `application/request-password-reset.use-case.ts` | Nuevo | `execute({ email, turnstileToken? })`: Turnstile con la acción `forgot_password`; si la cuenta existe, `SendEmailTokenUseCase` con `reset_password` (RF-14, RF-15). |
| `application/reset-password.use-case.ts` | Nuevo | `execute({ token, newPassword })`: consume, guarda la huella nueva, cierra todas las sesiones, verifica el email y borra los intentos fallidos (RF-16 a RF-20, D-6). |
| `application/register-user.use-case.ts` | Modificado | Recibe `SendEmailTokenUseCase`, `Clock` y `autoVerify`. Crea la cuenta con `emailVerifiedAt = autoVerify ? now : null` y, si no está verificada, envía el email. Devuelve `{ user, verificationEmail: 'sent' \| 'failed' \| 'skipped' }` (RF-01, RF-03, RF-07, RF-38). |
| `application/login.use-case.ts` | Modificado | Tras la contraseña correcta, si la cuenta no está verificada, registra el fallo y lanza `EMAIL_NOT_VERIFIED` (RF-08, RF-09). El bloqueo usa `tooManyAttemptsError`. |
| `application/confirm-password.use-case.ts` | Modificado | El bloqueo usa `tooManyAttemptsError` (RF-36, RF-37 en `PATCH /me/password` y `DELETE /me`). |
| `application/change-password.use-case.ts` | Modificado | `ChangePasswordInput` pierde `sessionId`; llama a `sessions.deleteAll(user.id)` (RF-21). |
| `application/purge-expired-auth-data.use-case.ts` | Modificado | Recibe `EmailTokenRepository` y llama a `deleteExpired(now)` (RF-27). |
| `infrastructure/resend-account-email-sender.adapter.ts` | Nuevo | `ResendAccountEmailSender(apiKey, from, frontendOrigin, fetchFn = fetch)`: construye el enlace con el fragmento (RF-32), renderiza la plantilla y hace `POST https://api.resend.com/emails` con `Authorization: Bearer`, JSON `{ from, to: [to], subject, html, text }` y `AbortSignal.timeout(5000)`. `2xx` → `sent`; cualquier otro estado, error de red o tiempo agotado → `failed`. No registra el cuerpo ni la clave. |
| `infrastructure/account-email.template.ts` | Nuevo | Funciones puras `renderAccountEmail({ kind, name, link })` → `{ subject, html, text }`. Escapa el nombre en el HTML. Plantilla con tablas y estilos en línea según RNF-06 (sección 5.6). |
| `infrastructure/prisma-email-token.repository.ts` | Nuevo | `issue` con `$executeRaw` en plantilla etiquetada (D-1); `consume` con `$queryRaw` `DELETE … RETURNING user_id` (D-2); `deleteExpired` con `deleteMany`. |
| `infrastructure/prisma-user.repository.ts` y `user.mapper.ts` | Modificado | Leen y escriben `emailVerifiedAt`; `markEmailVerified` con `updateMany({ where: { id, emailVerifiedAt: null } })`. |
| `infrastructure/prisma-session.repository.ts` | Modificado | `deleteAll(userId)` con `deleteMany({ where: { userId } })`. |
| `infrastructure/user.schema.ts` | Modificado | `createAuthBodySchemas` devuelve además `emailRequestBodySchema` (`email` + `turnstileToken` según el modo). Nuevos `verifyEmailBodySchema` (`token`: 1–256) y `resetPasswordBodySchema` (`token` + `newPassword` con `passwordSchema`). Todos `z.object`: los campos desconocidos se ignoran. |
| `infrastructure/account-email.controller.ts` | Nuevo | `AccountEmailController` con `verifyEmail`, `resendVerification`, `forgotPassword` y `resetPassword`; mensajes de la spec. |
| `infrastructure/auth.routes.ts` | Modificado | Las cuatro rutas con `presessionCsrf` y `jsonBodyMiddleware`, como el registro. |
| `infrastructure/auth.controller.ts` | Modificado | `register` elige el mensaje según `verificationEmail` (RF-07). |
| `infrastructure/me.controller.ts` | Modificado | `changePassword` llama a `clearSessionCookies(res)` antes de responder (RF-21). |

### `src/` (raíz)

| Archivo | Cambio | Qué hace |
| :--- | :--- | :--- |
| `dependency.container.ts` | Modificado | Crea `PrismaEmailTokenRepository`, `ResendAccountEmailSender(config.email.resendApiKey, config.email.from, config.corsOrigin)`, `SendEmailTokenUseCase` y los cuatro casos de uso nuevos; pasa `autoVerify` al registro, el repositorio a la limpieza y monta `AccountEmailController`. |

### `tests/` y documentación

| Archivo | Cambio | Qué hace |
| :--- | :--- | :--- |
| `tests/support/fake-account-email-sender.adapter.ts` | Nuevo | Guarda cada envío (`kind`, `to`, `name`, `token`), permite programar `failed` y expone `lastTokenFor(email, kind)`. |
| `tests/support/in-memory-email-token.repository.ts` | Nuevo | `Map` por `userId:purpose` con la misma semántica que el de Prisma (sustitución, límite y consumo único). |
| `tests/support/in-memory-user.repository.ts` y `in-memory-session.repository.ts` | Modificado | `emailVerifiedAt`, `markEmailVerified` y `deleteAll`. |
| `tests/support/test.container.ts` | Modificado | Cablea los fakes, con la opción `email: { autoVerify }` (por defecto `true`, para no tocar los tests existentes). `signIn` funciona igual. Expone el emisor simulado y el repositorio de tokens. |
| `tests/performance/api.perf.test.ts` | Modificado | Mide `POST /auth/forgot-password` y `POST /auth/reset-password` con el emisor simulado (RNF-01). |
| `sdd/006-email-verification-password-reset/email-verification-password-reset.postman-collection.json` | Nuevo | Respuestas idénticas de reenvío y recuperación (email con y sin cuenta), errores (`token` vacío o de 257 caracteres, `INVALID_EMAIL_TOKEN`, `newPassword` corta, precedencia) y `PATCH /me/password` que cierra la sesión. Con `EMAIL_AUTO_VERIFY=true` y la clave de Turnstile que siempre pasa. |
| `sdd/006-email-verification-password-reset/quickstart.md` | Nuevo | Pruebas manuales QS-01… con una API temporal con `EMAIL_AUTO_VERIFY=false` (verificación, reenvío, recuperación, bloqueo con `Retry-After`, varios dispositivos), usando `delivered@resend.dev` o un buzón propio, y QS-R en producción. |
| `sdd/006-email-verification-password-reset/tasks.md` | Nuevo | Desglose de este plan, tras su aprobación. |

Las colecciones de Postman de la 001, la 002, la 004 y la 005 no cambian: con `EMAIL_AUTO_VERIFY=true` sus cuentas nacen verificadas (RF-38).

## 4. Modelo de datos

### `users` (modificada)

| Columna | Tipo | Notas |
| :--- | :--- | :--- |
| `email_verified_at` | `timestamptz(3)`, nula | `NULL` = sin verificar. Instante de la primera verificación; no se sobrescribe (D-9). |

### `email_tokens` (nueva)

| Columna | Tipo | Notas |
| :--- | :--- | :--- |
| `token_hash` | `char(64)`, PK | Huella SHA-256 del token (RF-26). |
| `user_id` | `uuid`, FK → `users.id` `ON DELETE CASCADE` | Borrar la cuenta borra sus tokens. |
| `purpose` | enum `email_token_purpose` (`verify_email`, `reset_password`) | |
| `created_at` | `timestamptz(3)` | Instante del envío; base del límite de 1 por minuto (RF-25). |
| `expires_at` | `timestamptz(3)` | `created_at` + 10 min (RF-23). |

Índices: único `(user_id, purpose)`, porque solo vale el último token de cada propósito (RF-24), e índice en `expires_at` para la limpieza.

### Migración

1. `ALTER TABLE users ADD COLUMN email_verified_at TIMESTAMPTZ(3);`
2. `UPDATE users SET email_verified_at = now();` (RF-02). Se añade a mano al SQL que genera `prisma migrate diff`. Va en la misma migración y antes de que la API nueva arranque, así que ninguna cuenta anterior queda sin verificar.
3. `CREATE TYPE email_token_purpose …`, `CREATE TABLE email_tokens …` y sus índices.

## 5. Lógica principal

### 5.1 Emisión de un token (`SendEmailTokenUseCase`, RF-03, RF-07, RF-11, RF-23 a RF-26)

1. `token = tokens.randomToken()` (256 bits, RNF-04); `{ expiresAt, throttleCutoff } = emailTokenSchedule(now)`.
2. `issued = emailTokens.issue({ userId, purpose, tokenHash: fingerprint(token), now, expiresAt, throttleCutoff })`. Si es `false` → `throttled`, sin enviar.
3. `result = sender.send({ kind: purpose, to: user.email, name: user.name, token })`. Si es `failed`, `console.warn(JSON.stringify({ event: 'EMAIL_DELIVERY_FAILED', purpose }))`, sin email ni token (RNF-03).
4. Devuelve `sent` o `failed`. Si el envío falla, el token queda guardado: hasta pasado 1 minuto no se puede pedir otro (caso límite de la spec).

### 5.2 Login (RF-08, RF-09, RF-29; RF-07 a RF-10 de la 002)

Turnstile → bloqueo (`tooManyAttemptsError`) → credenciales (fallo: `registerFailure` + `INVALID_CREDENTIALS`) → **email sin verificar: `registerFailure` + `EMAIL_NOT_VERIFIED`** → `loginAttempts.clear` → abrir sesión. El orden fija la precedencia del nivel 8 en el login.

### 5.3 Restablecimiento (`ResetPasswordUseCase`, RF-16 a RF-20)

`consume(reset_password)` → `null` → `INVALID_EMAIL_TOKEN` → `findById` (`null` si la cuenta se borró entre medias → `INVALID_EMAIL_TOKEN`) → `updatePasswordHash(hash(newPassword))` → `sessions.deleteAll` → `markEmailVerified` → `loginAttempts.clear(user.email)`. Los pasos no van en una transacción (D-6).

### 5.4 Bloqueo con tiempo restante (RF-36, RF-37)

`remainingLockMs = lockedUntil − now`. Minutos del mensaje: `Math.ceil(ms / 60 000)`, con «1 minuto» en singular y «N minutos» en plural; `Retry-After`: `Math.ceil(ms / 1000)`. Constante `MS_PER_MINUTE`.

### 5.5 Configuración al arrancar (RF-33, RF-34, RF-39, RF-40)

`RESEND_API_KEY` y `EMAIL_FROM` no vacías; `EMAIL_AUTO_VERIFY` ∈ {`true`, `false`}, sin valor por defecto, como `TURNSTILE_ENFORCE`. En producción: `EMAIL_FROM` con el dominio `resend.dev` (comparando la parte tras la última `@`, sin `>`) o `EMAIL_AUTO_VERIFY=true` → no arranca. Los mensajes nombran la variable, nunca su valor.

### 5.6 Plantilla del email (RF-31, RNF-06)

Un único esqueleto para los dos propósitos: tabla centrada de 512 px de ancho máximo sobre Paper 50 `#F7F5F2`; marca «Kompitu» en texto (Inter 700, Tide `#0F6E66`); tarjeta Paper 0 `#FFFDFA` con borde 1 px `#E7E2DB`, radio 12 px y padding 24 px; título 22 px/600 Ink 900 `#2A2622`; cuerpo 16 px/1.6; botón de 48 px, Tide con texto `#FFFDFA` y radio 8 px; badge «Caduca en 10 minutos» con Warning `#FBEFD9`/`#8A5A0C`; enlace de respaldo en 14 px Ink 500 `#6B645C`; pie de 12 px. `@media (prefers-color-scheme: dark)` con Coal `#191816`/`#22201E`/`#34312D`, texto `#EEEAE4` y botón `#5CC8B8` con texto `#191816`. Pila de fuentes `Inter, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif`. `lang="es"`, sin imágenes ni recursos externos. El texto plano repite el contenido con el enlace completo.

| | Verificación | Recuperación |
| :--- | :--- | :--- |
| Asunto | «Confirma tu email en Kompitu» | «Restablece tu contraseña de Kompitu» |
| Título | «Confirma tu email» | «Restablece tu contraseña» |
| Botón | «Verificar email» | «Cambiar contraseña» |
| Línea extra | — | «Al cambiarla se cerrarán todas tus sesiones.» |

## 6. Interfaz

| Método y ruta | Protección | Cuerpo | Éxito |
| :--- | :--- | :--- | :--- |
| `POST /auth/verify-email` | CSRF previo a la sesión | `{ token }` | `200`, `data: null` |
| `POST /auth/resend-verification` | CSRF previo + Turnstile (`resend_verification`) | `{ email, turnstileToken }` | `200`, `data: null`, siempre igual |
| `POST /auth/forgot-password` | CSRF previo + Turnstile (`forgot_password`) | `{ email, turnstileToken }` | `200`, `data: null`, siempre igual |
| `POST /auth/reset-password` | CSRF previo a la sesión | `{ token, newPassword }` | `200`, `data: null` |
| `POST /auth/register` | Sin cambios | Sin cambios | `201`; mensaje distinto si el envío falla |
| `POST /auth/login` | Sin cambios | Sin cambios | Nuevo `403 EMAIL_NOT_VERIFIED` |
| `PATCH /me/password` | Sin cambios | Sin cambios | `200`; borra las cookies |

`TOO_MANY_ATTEMPTS` (login, `PATCH /me/password`, `DELETE /me`): mensaje con el tiempo restante y cabecera `Retry-After`.

## 7. Decisiones técnicas

- **D-1 — Una fila por cuenta y propósito, emitida con un upsert condicionado.** `INSERT INTO email_tokens … ON CONFLICT (user_id, purpose) DO UPDATE SET token_hash = …, created_at = …, expires_at = … WHERE email_tokens.created_at <= ${throttleCutoff}`, con `$executeRaw` en plantilla etiquetada; `1` fila afectada = emitido. Sustituye el token anterior (RF-24) y aplica el límite (RF-25) de forma atómica, también con dos peticiones simultáneas. Es el patrón de `turnstile_tokens` (D-3 de la 005). Se descarta guardar todos los tokens y borrar los anteriores aparte (dos sentencias y una carrera en el límite).
- **D-2 — Consumo con `DELETE … RETURNING`.** `DELETE FROM email_tokens WHERE token_hash = ${hash} AND purpose = ${purpose} AND expires_at > ${now} RETURNING user_id`, con `$queryRaw` etiquetado. Una sola sentencia: dos peticiones con el mismo token no pueden ganar las dos (RF-23). Un token de otro propósito no se borra, así que no sirve para anular un enlace ajeno.
- **D-3 — Puerto de alto nivel que nunca lanza.** `AccountEmailSender.send` recibe el propósito, el destinatario, el nombre y el token, no el HTML: la aplicación no conoce URLs ni plantillas. Devuelve `sent`/`failed` en lugar de lanzar, como `TurnstileVerifier` (D-4 de la 005), para que cada caso de uso decida qué responder (RF-07, RF-11).
- **D-4 — Sin reintento hacia Resend.** Un reintento tras un tiempo agotado podría duplicar el email, y el usuario ya tiene el reenvío. Tiempo máximo de 5 s (RNF-01), constante `EMAIL_SEND_TIMEOUT_MS`.
- **D-5 — El origen del frontend es `CORS_ORIGIN`** (S-02). No se añade otra variable.
- **D-6 — Restablecimiento sin transacción.** Los pasos tocan tres repositorios (cuentas, sesiones e intentos). El token se consume primero, así que un fallo después no permite reutilizarlo; el usuario pide otro enlace. Se descarta una unidad de trabajo entre repositorios (más piezas para un fallo improbable).
- **D-7 — `Retry-After` desde `AppError`.** `AppError` gana `retryAfterSeconds?` y el `errorHandlerMiddleware` escribe la cabecera; el mensaje con los minutos se pasa como `message`. Se descarta un `AppError` específico del módulo `users` (el middleware compartido tendría que conocerlo).
- **D-8 — Plantillas como funciones puras en `infrastructure/`.** HTML con tablas y estilos en línea, escrito a mano: sin motor de plantillas ni dependencia (principio I). El nombre de la cuenta se escapa (`&`, `<`, `>`, `"`, `'`).
- **D-9 — `markEmailVerified` idempotente.** `updateMany` con `emailVerifiedAt: null`: verificar dos veces o restablecer una cuenta ya verificada no cambia la fecha.
- **D-10 — Controlador propio.** `AccountEmailController` para las cuatro rutas nuevas, en lugar de ampliar `AuthController`, que ya recibe seis dependencias.
- **D-11 — Mismos valores en Prisma y en el dominio.** El enum de Prisma usa `verify_email`/`reset_password`, en minúscula como `PomodoroStatus` (`running`, `paused`, `finished`) en la 004, así que no hace falta traducirlos.

## 8. Complexity Tracking

### Dependencias

| Necesidad | Sin dependencia (elegido) | Con dependencia (descartado) |
| :--- | :--- | :--- |
| Enviar emails por Resend | `fetch` nativo con `AbortSignal.timeout`, ~40 líneas en el adaptador | SDK `resend`: una dependencia de producción para una sola llamada HTTP |
| Plantillas HTML | Funciones puras con plantillas de cadena | Motores como `mjml` o `handlebars`: dependencias para dos emails |

### Piezas nuevas

Una tabla, un enum, una columna, dos puertos, un valor de dominio, cinco casos de uso, un adaptador HTTP, una plantilla, un repositorio, un controlador, tres variables de entorno.

## 9. Riesgos

- **R-1 — Rebotes en desarrollo.** `forgot-password` envía emails reales en desarrollo aunque `EMAIL_AUTO_VERIFY=true`. Las pruebas manuales y la colección 006 usan `delivered@resend.dev` o emails sin cuenta (que no envían nada), y la clave de desarrollo es distinta de la de producción.
- **R-2 — Latencia del registro.** El registro espera a Resend (hasta 5 s). Se acepta (clarificación de la spec: envío en la propia petición); RNF-01 excluye ese tiempo.
- **R-3 — Fallo a mitad del restablecimiento** (D-6): token consumido sin contraseña cambiada; el usuario pide otro enlace.
- **R-4 — Reloj del límite.** `throttleCutoff`, `now` y `expiresAt` salen del `Clock` de la aplicación, no de `now()` de PostgreSQL, para que los tests con `FakeClock` y la producción sigan la misma regla.
- **R-5 — Modo oscuro desigual.** Gmail ignora `prefers-color-scheme` y aplica su propia inversión; el modo claro se lee bien en ambos casos.
- **R-6 — Frontend no desplegado** (S-03): si la API se desplegara antes, los registros nuevos no podrían verificarse. QS-R lo recuerda.

## 10. Estrategia de tests

- **Dominio:** `email-token.value-object.test.ts` (caducidad y límite a partir de `now`); `login-throttle.value-object.test.ts` amplía `remainingLockMs` y `tooManyAttemptsError` (12 min 1 s → «13 minutos» y `Retry-After: 721`; 30 s → «1 minuto» y `30`); `user.entity.test.ts` amplía `isEmailVerified`.
- **Casos de uso**, con fakes en memoria: emisión (enviado, limitado a los 59 s y permitido a los 60 s, sustitución del anterior, fallo con aviso y sin token en el registro); verificación (vigente, usado, caducado a los 10 min, de otro propósito, cuenta ya verificada, no desbloquea); reenvío y recuperación (cuenta sin verificar, verificada, inexistente: mismo resultado; Turnstile con su acción); restablecimiento (contraseña, todas las sesiones, verificación, desbloqueo, token de verificación rechazado, cuenta borrada); login (sin verificar con la contraseña correcta → `EMAIL_NOT_VERIFIED` y cuenta como fallo; el sexto → `TOO_MANY_ATTEMPTS`; contraseña incorrecta → `INVALID_CREDENTIALS`); registro (`autoVerify` verdadero y falso, fallo del envío); cambio de contraseña (cierra también la sesión actual).
- **Infraestructura:** adaptador de Resend con `fetch` simulado (cabeceras, cuerpo, enlace con `#token=`, `2xx`, `4xx`, `5xx`, red caída, tiempo agotado; nunca registra la clave); plantilla (dos propósitos, nombre escapado `<script>` → `&lt;script&gt;`, sin nombre → «Hola», texto plano con el enlace); configuración (variables ausentes, `EMAIL_AUTO_VERIFY` inválida, producción con `resend.dev` o `true`); schemas; repositorios de Prisma con integración (upsert condicionado, dos `issue` simultáneos → uno gana, dos `consume` simultáneos → uno gana, cascada al borrar la cuenta, `markEmailVerified` no sobrescribe, `deleteAll`).
- **HTTP**, con `test.container`: las cuatro rutas (CSRF, validación, respuestas idénticas, precedencia), registro con aviso, login `403`, `PATCH /me/password` con `Set-Cookie` de borrado y `GET /me` posterior `INVALID_TOKEN`, `429` con `Retry-After`, sesiones en dos dispositivos cerradas a la vez.
- **Rendimiento:** p95 de `forgot-password` y `reset-password` con el emisor simulado (RNF-01).

## 11. Trazabilidad

| Requisito | Dónde |
| :--- | :--- |
| RF-01 a RF-07, RF-38 | `register-user.use-case.ts`, `send-email-token.use-case.ts`, `verify-email.use-case.ts`, migración |
| RF-08, RF-09, RF-29 | `login.use-case.ts`, `error-code.constant.ts` |
| RF-10 a RF-15 | `request-email-verification.use-case.ts`, `request-password-reset.use-case.ts`, `turnstile-verdict.value-object.ts` |
| RF-16 a RF-20 | `reset-password.use-case.ts` |
| RF-21, RF-22 | `change-password.use-case.ts`, `me.controller.ts`, `session.repository.ts` |
| RF-23 a RF-28 | `email-token.value-object.ts`, `prisma-email-token.repository.ts`, `purge-expired-auth-data.use-case.ts`, `user.schema.ts` |
| RF-30 a RF-32, RNF-06 | `resend-account-email-sender.adapter.ts`, `account-email.template.ts` |
| RF-33, RF-34, RF-39, RF-40 | `app.config.ts` |
| RF-35 a RF-37 | `verify-email.use-case.ts`, `login-throttle.value-object.ts`, `app.error.ts`, `error-handler.middleware.ts`, `cors.middleware.ts` |
| RNF-01 | `api.perf.test.ts` |
| RNF-02 a RNF-05 | adaptador, `send-email-token.use-case.ts`, `crypto-token.adapter.ts`, fakes |

## Registro de cambios

- **2026-12-20** — Enmienda de RF-37 (spec, 2026-12-20): `cors.middleware.ts` expone `Retry-After` al origen permitido. Nueva tarea T047.
