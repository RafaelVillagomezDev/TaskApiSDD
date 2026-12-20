# Tasks: Verificación del email y recuperación de la contraseña por email
Spec: `sdd/006-email-verification-password-reset/spec.md` (Aprobada) · Plan: `sdd/006-email-verification-password-reset/plan.md` (Aprobado) · Fecha: 2026-12-19

## Cómo leer este fichero

- **Formato:** `- [ ] T### [P] [Fase] Descripción (RF-xx) — archivo(s)`, con una línea **Verifica** con el comando que da la tarea por terminada.
- **[P]:** se puede hacer en paralelo con las demás tareas [P] de su bloque (archivos distintos y sin dependencias pendientes).
- **Fases:**
  - `[Base]`: la fase común (configuración, errores, esquema, dominio, adaptadores, emisión de tokens y limpieza).
  - `[H1]`: HU-01, verificar el email al registrarse, con el login y el bloqueo con tiempo restante (P1).
  - `[H2]`: HU-02, pedir otro enlace de verificación (P1).
  - `[H3]`: HU-03, recuperar la contraseña olvidada (P1).
  - `[H4]`: HU-04, volver a iniciar sesión tras cambiar la contraseña (P2).
  - `[Rob]`: la fase de robustez y documentación.
- **Dentro de cada bloque con tests:** primero los tests, que **deben fallar** (rojo); después la implementación, que los hace pasar (verde).
- **Comandos:** todo se ejecuta en Docker (AGENTS.md). Abreviatura: `dce` = `docker compose -f docker-compose.dev.yml exec api`.
- **Requisitos previos:**
  - Contenedores de desarrollo levantados (`docker compose -f docker-compose.dev.yml up -d`).
  - SonarQube levantado, para poder hacer push (CONSTITUTION.md, principio III).
  - **Antes de T002**, `.env.dev` con `RESEND_API_KEY=<clave de desarrollo de Resend, solo envío para mail.yandrydev.cloud>`, `EMAIL_FROM=Kompitu <no-reply@mail.yandrydev.cloud>` y `EMAIL_AUTO_VERIFY=true`; después hay que reiniciar `api`. Sin ellas, la API no arranca y `dependency.container.test.ts` falla. Las añade el usuario: los `.env.*` no se leen ni se escriben desde Claude Code.
- **Referencias:**
  - Los RF, RNF, CE y S son los de la spec 006, y las decisiones D-xx y los riesgos R-xx, los del plan 006. Cuando se cita otra funcionalidad se indica.
  - Las rutas `src/...` y `tests/...` son relativas a la raíz del repositorio; `users/` abrevia `src/modules/users/`.
- **Nunca** se escribe la clave de Resend en un fichero versionado, un test o un comentario (RNF-02), ni un token de email en un registro (RNF-03). En los tests se usa un texto inventado (`re_test_key`).

---

## Fase 0 — Base

### Configuración (RF-33, RF-34, RF-39, RF-40)
- [x] T001 [P] [Base] Tests de la configuración:
  - Faltan o están vacías `RESEND_API_KEY` o `EMAIL_FROM`, o falta `EMAIL_AUTO_VERIFY` → error que nombra la variable sin mostrar su valor.
  - `EMAIL_AUTO_VERIFY` distinta de `true`/`false` → error; `true` → `autoVerify: true`.
  - Con `NODE_ENV=production`: `EMAIL_FROM=Kompitu <onboarding@resend.dev>` → error; `EMAIL_AUTO_VERIFY=true` → error; `Kompitu <no-reply@mail.yandrydev.cloud>` con `false` → se acepta.
  - Fuera de producción, se aceptan los dos casos rechazados.

  (RF-33, RF-34, RF-39, RF-40, RNF-02) — `src/shared/infrastructure/config/tests/app.config.test.ts`
  - Verifica: `dce pnpm test src/shared/infrastructure/config` **falla**.
- [x] T002 [Base] `loadAppConfig` lee y valida las tres variables; `AppConfig.email` lleva `{ resendApiKey, from, autoVerify }`; los problemas de producción se suman a los de la 005 en `productionProblems` (plan 5.5) — `src/shared/infrastructure/config/app.config.ts`
  - Verifica: `dce pnpm test src/shared/infrastructure/config` pasa.
- [x] T003 [P] [Base] `.env.example` con `RESEND_API_KEY=`, `EMAIL_FROM=` y `EMAIL_AUTO_VERIFY=` sin valor y su comentario (principio IV) — `.env.example`
  - Verifica: `grep -nE "RESEND|EMAIL_" .env.example` muestra las tres sin valor.

### Errores y `Retry-After` (RF-29, RF-37, D-7)
- [x] T004 [P] [Base] Tests: `EMAIL_NOT_VERIFIED` (`403`) e `INVALID_EMAIL_TOKEN` (`400`) en el `it.each` de HTTP, mensaje y orden 8; un `AppError` con `retryAfterSeconds: 702` produce la cabecera `Retry-After: 702`, y uno sin él no la produce; el cuerpo sigue siendo el sobre de error (RF-29, RF-37, principio VII) — `src/shared/infrastructure/http/tests/error-handler.middleware.test.ts`, `src/shared/domain/tests/app.error.test.ts` (nuevo)
  - Verifica: `dce pnpm test error-handler app.error` **falla**.
- [x] T005 [Base] Los dos códigos en `ERROR_CODES` con los mensajes de la spec; `AppError` gana el cuarto parámetro opcional `retryAfterSeconds?: number`; el `errorHandlerMiddleware` escribe `Retry-After` si llega (D-7) — `src/shared/domain/error-code.constant.ts`, `src/shared/domain/app.error.ts`, `src/shared/infrastructure/http/error-handler.middleware.ts`
  - Verifica: `dce pnpm test error-handler app.error` pasa.

### Base de datos (RF-02, RF-23 a RF-27)
- [x] T006 [Base] `User.emailVerifiedAt` (`email_verified_at`, `Timestamptz(3)`, opcional), enum `EmailTokenPurpose` (`verify_email`, `reset_password`, `@@map("email_token_purpose")`) y modelo `EmailToken` con único `(user_id, purpose)`, índice en `expires_at` y `onDelete: Cascade`, con sus comentarios (plan §4, D-11) — `prisma/schema.prisma`
  - Verifica: `dce pnpm exec prisma validate`.
- [x] T007 [Base] Migración con `prisma migrate diff`, más el `UPDATE users SET email_verified_at = now();` a mano entre la columna y la tabla, con un comentario antepuesto (RF-02, AGENTS.md §3). `email_tokens` se añade a la lista de tablas de `tests/integration/test-database.helper.ts` — `prisma/migrations/<AAAAMMDDHHMMSS>_email_verification/migration.sql`, `tests/integration/test-database.helper.ts`
  - Verifica: `dce pnpm prisma migrate deploy`, `dce pnpm prisma generate` y `dce pnpm exec prisma migrate status` → al día; `SELECT count(*) FROM users WHERE email_verified_at IS NULL` → 0. Reiniciar `api`.

### Dominio
- [x] T008 [P] [Base] Tests de dominio:
  - `emailTokenSchedule(now)`: `expiresAt` = now + 600 000 ms; `throttleCutoff` = now − 60 000 ms.
  - `User.isEmailVerified`: `false` con `emailVerifiedAt: null` y `true` con una fecha.
  - `LoginThrottle.remainingLockMs`: 0 sin bloqueo o con el bloqueo vencido.
  - `tooManyAttemptsError`: a 12 min 1 s del fin → mensaje «Demasiados intentos fallidos: podrás volver a intentarlo en 13 minutos.» y `retryAfterSeconds` 721; a 30 s → «en 1 minuto.» y 30; a 15 min exactos → «en 15 minutos.» y 900.

  (RF-23, RF-25, RF-36, RF-37) — `users/domain/tests/email-token.value-object.test.ts`, `users/domain/tests/user.entity.test.ts`, `users/domain/tests/login-throttle.value-object.test.ts`
  - Verifica: `dce pnpm test users/domain` **falla**.
- [x] T009 [Base] `email-token.value-object.ts` (tipo `EmailTokenPurpose`, `EMAIL_TOKEN_TTL_MS`, `EMAIL_TOKEN_RESEND_INTERVAL_MS`, `EMAIL_TOKEN_MAX_LENGTH`, `emailTokenSchedule`); `UserProps`/`NewUser` con `emailVerifiedAt` e `isEmailVerified`; `remainingLockMs`, `MS_PER_MINUTE` y `tooManyAttemptsError` en el valor del bloqueo; puertos `EmailTokenRepository` y `AccountEmailSender`; `UserRepository.markEmailVerified`; `SessionRepository.deleteAll` (se mantiene `deleteAllExcept` hasta T040); `TurnstileAction` con `resend_verification` y `forgot_password` (plan §3) — `users/domain/*.ts`
  - Verifica: `dce pnpm test users/domain` pasa y `dce pnpm exec tsc --noEmit` solo falla en los fakes y adaptadores que T010 a T014 completan.

### Adaptadores
- [x] T010 [P] [Base] Fakes: `FakeAccountEmailSender` (guarda `kind`, `to`, `name` y `token`; `failNext()`; `lastTokenFor(email, kind)`), `InMemoryEmailTokenRepository` (misma semántica que D-1 y D-2), y `emailVerifiedAt`, `markEmailVerified` y `deleteAll` en los repositorios en memoria de cuentas y sesiones — `tests/support/fake-account-email-sender.adapter.ts`, `tests/support/in-memory-email-token.repository.ts`, `tests/support/in-memory-user.repository.ts`, `tests/support/in-memory-session.repository.ts`
  - Verifica: `dce pnpm exec tsc --noEmit` sin errores en `tests/support`.
- [x] T011 [P] [Base] Tests de la plantilla: los dos propósitos con su asunto, título, botón y la línea de sesiones solo en la recuperación; el enlace aparece en el botón, en el enlace de respaldo y en el texto plano; `name: '<script>'` → `&lt;script&gt;` en el HTML; `name: null` → «Hola,»; `lang="es"`; sin `<img` ni `http` distinto del enlace (RF-31, RNF-06, D-8) — `users/infrastructure/tests/account-email.template.test.ts`
  - Verifica: `dce pnpm test account-email.template` **falla**.
- [x] T012 [Base] `renderAccountEmail({ kind, name, link })` → `{ subject, html, text }` con los valores de plan 5.6 — `users/infrastructure/account-email.template.ts`
  - Verifica: `dce pnpm test account-email.template` pasa.
- [x] T013 [P] [Base] Tests del adaptador de Resend con `fetch` simulado: `POST https://api.resend.com/emails` con `Authorization: Bearer re_test_key`, JSON `{ from, to: [to], subject, html, text }` y `signal`; enlace `http://localhost:5173/verify-email#token=<token>` y `/reset-password#token=`; `200` → `sent`; `422`, `500`, red caída y tiempo agotado → `failed` sin lanzar; ningún `console.*` contiene la clave (RF-30, RF-32, RNF-02, D-3, D-4) — `users/infrastructure/tests/resend-account-email-sender.adapter.test.ts`
  - Verifica: `dce pnpm test resend-account-email-sender` **falla**.
- [x] T014 [Base] `ResendAccountEmailSender(apiKey, from, frontendOrigin, fetchFn = fetch)` con `EMAIL_SEND_TIMEOUT_MS = 5000` (D-3, D-4, D-5) — `users/infrastructure/resend-account-email-sender.adapter.ts`
  - Verifica: `dce pnpm test resend-account-email-sender` pasa.
- [x] T015 [P] [Base] Tests de integración de Prisma:
  - `issue`: primera vez → `true`; otro a los 59 s → `false` y el hash anterior sigue; a los 60 s → `true` y sustituye el hash; otro propósito no se ve afectado.
  - Dos `issue` simultáneos → exactamente uno `true`.
  - `consume`: vigente → `userId` y la fila desaparece; segundo → `null`; caducado → `null`; propósito distinto → `null` y la fila sigue; dos simultáneos → uno gana.
  - Borrar la cuenta borra sus tokens; `deleteExpired` solo borra los caducados.
  - `markEmailVerified` escribe la fecha y no la sobrescribe; `deleteAll` cierra todas las sesiones de la cuenta y no las de otra.

  (RF-23 a RF-27, D-1, D-2, D-9) — `users/infrastructure/tests/prisma-email-token.repository.int.test.ts`, `users/infrastructure/tests/prisma-user.repository.int.test.ts`, `users/infrastructure/tests/prisma-session.repository.int.test.ts`
  - Verifica: `dce pnpm test prisma-email-token prisma-user prisma-session` **falla**.
- [x] T016 [Base] `PrismaEmailTokenRepository` (`$executeRaw` y `$queryRaw` en plantilla etiquetada); `emailVerifiedAt` en `user.mapper.ts` y `PrismaUserRepository` con `markEmailVerified`; `PrismaSessionRepository.deleteAll` (D-1, D-2, D-9) — `users/infrastructure/prisma-email-token.repository.ts`, `users/infrastructure/user.mapper.ts`, `users/infrastructure/prisma-user.repository.ts`, `users/infrastructure/prisma-session.repository.ts`
  - Verifica: `dce pnpm test prisma-email-token prisma-user prisma-session` pasa.

### Emisión de tokens (RF-07, RF-11, RF-23 a RF-26)
- [x] T017 [P] [Base] Test de `SendEmailTokenUseCase`: envía con un token cuya huella queda guardada y nunca el token en claro → `sent`; segundo envío a los 59 s → `throttled` sin llamar al emisor; a los 60 s → `sent` y el primer token ya no se puede consumir; emisor que falla → `failed` y `console.warn` con `EMAIL_DELIVERY_FAILED` y el propósito, sin el email ni el token (RNF-03) — `users/application/tests/send-email-token.use-case.test.ts`
  - Verifica: `dce pnpm test send-email-token` **falla**.
- [x] T018 [Base] `SendEmailTokenUseCase.execute({ user, purpose })` (plan 5.1) — `users/application/send-email-token.use-case.ts`
  - Verifica: `dce pnpm test send-email-token` pasa.

### Limpieza (RF-27)
- [x] T019 [Base] Test y cambio: `PurgeExpiredAuthDataUseCase` recibe `EmailTokenRepository` y borra los tokens caducados en cada pasada; cableado en los dos contenedores — `users/application/tests/purge-expired-auth-data.use-case.test.ts`, `users/application/purge-expired-auth-data.use-case.ts`, `src/dependency.container.ts`, `tests/support/test.container.ts`
  - Verifica: `dce pnpm test purge-expired-auth-data` pasa tras fallar.

### Checkpoint Base
- `dce pnpm test` pasa entero: el comportamiento observable aún no cambia.
- Hecho (2026-12-19): 96 suites y 1304 tests en verde; principio V sin resultados. Migración `20261219125441_email_verification` aplicada en desarrollo (0 cuentas sin verificar). `NewUser.emailVerifiedAt` queda opcional (sin él, la cuenta nace sin verificar, como en la base de datos) para no tocar los tests que crean cuentas directamente.
- Principio V: `grep -rnE "from ['\"](express|@prisma/client|zod|argon2|node:crypto)" src/modules/users/domain src/modules/users/application` no devuelve resultados.

---

## Fase H1 — Verificar mi email al registrarme (HU-01, P1)

### Tests (deben fallar)
- [x] T020 [P] [H1] Test del registro: con `autoVerify: false`, la cuenta nace sin verificar, se envía un email `verify_email` a su email y devuelve `verificationEmail: 'sent'`; con el emisor fallando → `'failed'` y la cuenta existe; con `autoVerify: true`, nace verificada y no se envía nada → `'skipped'`; Turnstile y `EMAIL_ALREADY_REGISTERED` como en la 005 (RF-01, RF-03, RF-07, RF-38) — `users/application/tests/register-user.use-case.test.ts`
  - Verifica: `dce pnpm test register-user` **falla**.
- [x] T021 [P] [H1] Test de `VerifyEmailUseCase`: token vigente → la cuenta queda verificada y el token deja de valer; segundo uso, a los 10 min exactos, de `reset_password` o inventado → `INVALID_EMAIL_TOKEN`; cuenta ya verificada → éxito sin cambiar la fecha; con el email bloqueado, verificar no borra los intentos (RF-04 a RF-06, RF-35) — `users/application/tests/verify-email.use-case.test.ts`
  - Verifica: `dce pnpm test verify-email` **falla**.
- [x] T022 [P] [H1] Test del login: cuenta sin verificar con la contraseña correcta → `EMAIL_NOT_VERIFIED`, sin sesión y con un fallo registrado; 5 intentos así → el sexto `TOO_MANY_ATTEMPTS` con el tiempo restante y `retryAfterSeconds`; contraseña incorrecta en cuenta sin verificar → `INVALID_CREDENTIALS`; bloqueada y sin verificar → `TOO_MANY_ATTEMPTS`; tras verificar, el login entra y pone a cero los intentos (RF-08, RF-09, RF-29, RF-36, RF-37) — `users/application/tests/login.use-case.test.ts`, `users/application/tests/confirm-password.use-case.test.ts`
  - Verifica: `dce pnpm test login confirm-password` **falla**.
- [x] T023 [H1] Tests HTTP:
  - `POST /auth/register` con `autoVerify: false` → `201` con el mensaje de la 002; con el emisor fallando → `201` con «Cuenta creada, pero no hemos podido enviarte el email de verificación: pide otro enlace».
  - `POST /auth/verify-email` con el token del emisor simulado → `200` con «Email verificado: ya puedes iniciar sesión» y sin `Set-Cookie`; reutilizado → `400 INVALID_EMAIL_TOKEN`; `token` vacío o de 257 caracteres → `400 VALIDATION_ERROR`; sin `X-CSRF-Token` → `403 INVALID_CSRF_TOKEN`.
  - `POST /auth/login` sin verificar → `403 EMAIL_NOT_VERIFIED`; bloqueado → `429` con `Retry-After` y los minutos en el mensaje; también en `PATCH /me/password` bloqueado.
  - Flujo completo: registro → login `403` → verificar → login `200` (prueba independiente de HU-01).

  `createTestContainer` acepta `{ email: { autoVerify } }` (por defecto `true`) y expone `accountEmailSender` y `emailTokens` (RF-01 a RF-09, RF-28, RF-29, RF-36, RF-37, CE-01) — `users/infrastructure/tests/auth.routes.test.ts`, `users/infrastructure/tests/me.routes.test.ts`, `tests/support/test.container.ts`
  - Verifica: `dce pnpm test auth.routes me.routes` **falla** solo en los casos nuevos.

### Implementación
- [x] T024 [H1] `RegisterUserUseCase` con `SendEmailTokenUseCase`, `Clock` y `autoVerify`, y resultado `{ user, verificationEmail }` (RF-01, RF-03, RF-07, RF-38) — `users/application/register-user.use-case.ts`
  - Verifica: `dce pnpm test register-user` pasa.
- [x] T025 [H1] `VerifyEmailUseCase.execute({ token })` (RF-04 a RF-06, RF-35) — `users/application/verify-email.use-case.ts`
  - Verifica: `dce pnpm test verify-email` pasa.
- [x] T026 [H1] Login con la comprobación de la verificación tras la contraseña (plan 5.2) y `tooManyAttemptsError` en el login y en la confirmación de la contraseña (RF-08, RF-09, RF-36, RF-37) — `users/application/login.use-case.ts`, `users/application/confirm-password.use-case.ts`
  - Verifica: `dce pnpm test login confirm-password` pasa.
- [x] T027 [H1] `verifyEmailBodySchema`; `AccountEmailController.verifyEmail`; ruta `POST /auth/verify-email` con `presessionCsrf` y `jsonBodyMiddleware`; mensaje de aviso en `AuthController.register`; cableado en los dos contenedores con `ResendAccountEmailSender(config.email.resendApiKey, config.email.from, config.corsOrigin)` y `autoVerify = config.email.autoVerify` (RF-04, RF-07, RF-28, D-5, D-10) — `users/infrastructure/user.schema.ts`, `users/infrastructure/account-email.controller.ts`, `users/infrastructure/auth.routes.ts`, `users/infrastructure/auth.controller.ts`, `src/dependency.container.ts`, `tests/support/test.container.ts`
  - Verifica: `dce pnpm test auth.routes me.routes user.schema src/tests/dependency.container` pasa.

### Checkpoint H1
- `dce pnpm test` pasa entero.
- Hecho (2026-12-19): 97 suites y 1331 tests en verde. `createTestContainer` crea las cuentas verificadas por defecto (`email.autoVerify: true`), así que `signIn` y los tests de las specs anteriores no cambian; los tests de la 006 usan `{ email: { autoVerify: false } }`. `createContainer` admite además `accountEmailSender` en sus `overrides`, igual que `turnstileVerifier`.
- quickstart.md (API temporal con `EMAIL_AUTO_VERIFY=false`):
  - **QS-01:** registro con un buzón propio → llega el email con el diseño de Kompitu y el enlace `…/verify-email#token=…`; login antes de verificar → `403`; `POST /auth/verify-email` con el token → `200`; login → `200`.
  - **QS-02:** 5 logins sin verificar → el sexto `429` con `Retry-After`; verificar no desbloquea.

---

## Fase H2 — Pedir otro enlace de verificación (HU-02, P1)

### Tests (deben fallar)
- [x] T028 [P] [H2] Test de `RequestEmailVerificationUseCase`: cuenta sin verificar → se envía un email nuevo y el token anterior deja de valer; cuenta verificada, email inexistente o segunda petición a los 30 s → no se envía nada; el emisor fallando no lanza; Turnstile con la acción `resend_verification` antes de buscar el email; el resultado no distingue los casos (RF-10 a RF-13, RF-24, RF-25) — `users/application/tests/request-email-verification.use-case.test.ts`
  - Verifica: `dce pnpm test request-email-verification` **falla**.
- [x] T029 [H2] Tests HTTP de `POST /auth/resend-verification`: cuenta sin verificar, verificada, inexistente, limitada y con el emisor fallando → el mismo `200` byte a byte; `email` mal formado → `400`; sin `turnstileToken` en modo obligatorio → `400`; token de Turnstile rechazado → `403 TURNSTILE_FAILED`; precedencia CSRF > validación > Turnstile (RF-10, RF-11, RF-29, CE-03) — `users/infrastructure/tests/auth.routes.test.ts`
  - Verifica: `dce pnpm test auth.routes` **falla** solo en los casos nuevos.

### Implementación
- [x] T030 [H2] `RequestEmailVerificationUseCase.execute({ email, turnstileToken? })` (RF-10 a RF-13) — `users/application/request-email-verification.use-case.ts`
  - Verifica: `dce pnpm test request-email-verification` pasa.
- [x] T031 [H2] `emailRequestBodySchema` en `createAuthBodySchemas` (con `turnstileToken` según el modo); `AccountEmailController.resendVerification`; ruta y cableado (RF-10, RF-11) — `users/infrastructure/user.schema.ts`, `users/infrastructure/account-email.controller.ts`, `users/infrastructure/auth.routes.ts`, `src/dependency.container.ts`, `tests/support/test.container.ts`
  - Verifica: `dce pnpm test auth.routes user.schema` pasa.

### Checkpoint H2
- `dce pnpm test` pasa entero.
- Hecho (2026-12-19): suite en verde junto con H3. QS-03 queda para la guía manual (T043).
- **QS-03:** reenvío con un buzón propio sin verificar → llega un email nuevo y el enlace anterior responde `400`; con un email inventado → mismo `200` y no llega nada.

---

## Fase H3 — Recuperar mi contraseña olvidada (HU-03, P1)

### Tests (deben fallar)
- [x] T032 [P] [H3] Test de `RequestPasswordResetUseCase`: cuenta verificada o sin verificar → email `reset_password`; email inexistente o segunda petición a los 30 s → nada; Turnstile con `forgot_password`; el emisor fallando no lanza (RF-14, RF-15, RF-25) — `users/application/tests/request-password-reset.use-case.test.ts`
  - Verifica: `dce pnpm test request-password-reset` **falla**.
- [x] T033 [P] [H3] Test de `ResetPasswordUseCase`: token vigente → la contraseña nueva verifica con el hasher, todas las sesiones se cierran, la cuenta queda verificada y los intentos fallidos a cero; token usado, caducado o de `verify_email` → `INVALID_EMAIL_TOKEN` y la contraseña no cambia; cuenta borrada tras emitir el token → `INVALID_EMAIL_TOKEN` (RF-16 a RF-20, D-6) — `users/application/tests/reset-password.use-case.test.ts`
  - Verifica: `dce pnpm test reset-password` **falla**.
- [x] T034 [H3] Tests HTTP:
  - `POST /auth/forgot-password`: cuenta existente, inexistente, limitada y emisor fallando → el mismo `200`; validación y Turnstile como en T029.
  - `POST /auth/reset-password`: con el token del emisor simulado y una contraseña válida → `200` «Contraseña restablecida: inicia sesión con la nueva»; las sesiones abiertas en dos «dispositivos» responden `401 INVALID_TOKEN` en `GET /me` y `401 INVALID_REFRESH_TOKEN` en `POST /auth/refresh`; login con la anterior → `401 INVALID_CREDENTIALS` y con la nueva → `200`; email bloqueado → se desbloquea; `newPassword` de 11 caracteres → `400`; token caducado y contraseña corta → `400 VALIDATION_ERROR` (precedencia).
  - Dos `reset-password` simultáneos con el mismo token → un `200` y un `400`.

  (RF-14 a RF-20, RF-23, RF-29, CE-02, CE-04) — `users/infrastructure/tests/auth.routes.test.ts`
  - Verifica: `dce pnpm test auth.routes` **falla** solo en los casos nuevos.

### Implementación
- [x] T035 [H3] `RequestPasswordResetUseCase.execute({ email, turnstileToken? })` (RF-14, RF-15) — `users/application/request-password-reset.use-case.ts`
  - Verifica: `dce pnpm test request-password-reset` pasa.
- [x] T036 [H3] `ResetPasswordUseCase.execute({ token, newPassword })` (plan 5.3) — `users/application/reset-password.use-case.ts`
  - Verifica: `dce pnpm test reset-password` pasa.
- [x] T037 [H3] `resetPasswordBodySchema`; `AccountEmailController.forgotPassword` y `resetPassword`; rutas y cableado (RF-14, RF-16, RF-28) — `users/infrastructure/user.schema.ts`, `users/infrastructure/account-email.controller.ts`, `users/infrastructure/auth.routes.ts`, `src/dependency.container.ts`, `tests/support/test.container.ts`
  - Verifica: `dce pnpm test auth.routes user.schema` pasa.

### Checkpoint H3
- `dce pnpm test` pasa entero.
- Hecho (2026-12-19): 100 suites y 1384 tests en verde. `EmailRequestInput` es común al reenvío y a la recuperación. `AccountEmailController` recibe los `AuthBodySchemas` para construir `emailRequestBodySchema` según el modo de Turnstile. QS-04 queda para la guía manual (T043).
- **QS-04:** recuperación con un buzón propio → llega el email con la línea de las sesiones; con sesiones abiertas en dos navegadores, restablecer cierra las dos; el enlace reutilizado → `400`.

---

## Fase H4 — Volver a iniciar sesión tras cambiar la contraseña (HU-04, P2)

### Tests (deben fallar)
- [x] T038 [P] [H4] Test de `ChangePasswordUseCase`: contraseña actual correcta → se cierran **todas** las sesiones, también la de la petición; incorrecta → `WRONG_PASSWORD` y ninguna sesión cerrada (RF-21, RF-22) — `users/application/tests/change-password.use-case.test.ts`
  - Verifica: `dce pnpm test change-password` **falla**.
- [x] T039 [H4] Tests HTTP de `PATCH /me/password`: `200` con `Set-Cookie` que borra `access_token` y `refresh_token`; `GET /me` con las mismas cookies → `401 INVALID_TOKEN`; otra sesión de la misma cuenta → `401`; contraseña actual incorrecta → `403 WRONG_PASSWORD` y la sesión sigue (RF-21, RF-22, CE-04) — `users/infrastructure/tests/me.routes.test.ts`
  - Verifica: `dce pnpm test me.routes` **falla** solo en los casos nuevos.

### Implementación
- [x] T040 [H4] `ChangePasswordInput` sin `sessionId`, `sessions.deleteAll(user.id)`; `MeController.changePassword` llama a `clearSessionCookies(res)`; se elimina `deleteAllExcept` del puerto, de los dos repositorios y de su test de integración, porque ya no tiene usos (RF-21) — `users/application/change-password.use-case.ts`, `users/infrastructure/me.controller.ts`, `users/domain/session.repository.ts`, `users/infrastructure/prisma-session.repository.ts`, `tests/support/in-memory-session.repository.ts`, `users/infrastructure/tests/prisma-session.repository.int.test.ts`
  - Verifica: `dce pnpm test change-password me.routes prisma-session` pasa y `git grep -n deleteAllExcept` no devuelve nada.

### Checkpoint H4
- `dce pnpm test` pasa entero.
- Hecho (2026-12-19): 100 suites y 1383 tests en verde (el test de integración de `deleteAllExcept` desaparece con el método). `git grep -n deleteAllExcept` solo lo encuentra en el plan y las tareas de la 002, que describen lo que se hizo entonces y no se tocan. QS-05 queda para la guía manual (T043).
- **QS-05:** cambiar la contraseña desde un navegador cierra también la sesión de otro y la propia.

---

## Fase R — Robustez y documentación

- [x] T041 [P] [Rob] Rendimiento: `POST /auth/forgot-password` y `POST /auth/reset-password` con el emisor simulado, p95 < 300 ms (RNF-01) — `tests/performance/api.perf.test.ts`
  - Verifica: `dce pnpm test:perf` pasa.
  - Hecho (2026-12-19): 29 pruebas en verde; p95 de `forgot-password` 2,0 ms y de `reset-password` 14,7 ms, con un juego de cuentas propio por endpoint para no chocar con el límite de 1 por minuto. `PATCH /me/password` ya cierra la sesión (RF-21): su medida inicia sesión antes de cada petición, fuera del tiempo medido (25,7 ms).
- [x] T042 [P] [Rob] Colección de Postman de la 006: respuestas idénticas de reenvío y recuperación (con un email sin cuenta, que no envía nada, R-1), `INVALID_EMAIL_TOKEN`, `token` vacío y de 257 caracteres, `newPassword` corta, precedencia de CSRF, `PATCH /me/password` que cierra la sesión y `GET /me` posterior → `401`. Con `EMAIL_AUTO_VERIFY=true` y la clave de Turnstile que siempre pasa (RF-11, RF-21, RF-28, RF-29) — `sdd/006-email-verification-password-reset/email-verification-password-reset.postman-collection.json`
  - Verifica: Newman sobre la colección 006 y sobre las de la 001, la 002, la 004 y la 005 sin fallos (las anteriores no cambian, RF-38).
  - Hecho (2026-12-19): Newman sin fallos en la 006 (23 peticiones), la 001, la 002 y la 004. La colección de la 002 **sí cambia**: sus pasos 12, 14, 16 y 18 asumían que la sesión desde la que se cambia la contraseña sigue abierta, y RF-21 la cierra; ahora el 14 espera `401 INVALID_TOKEN` y el 16 abre la sesión que usan los siguientes. La de la 005 falla en sus 3 casos de modo obligatorio porque el `.env.dev` actual tiene `TURNSTILE_ENFORCE=false`; no es un efecto de la 006.
- [x] T043 [P] [Rob] Guía manual con QS-01 a QS-06 y QS-R: API temporal en el puerto 3002 con `EMAIL_AUTO_VERIFY=false` (función `temp_api` de la 005), buzón propio o `delivered@resend.dev`, el email en Gmail y Apple Mail en modo claro y oscuro (QS-06, RNF-06) y QS-R (R-1, R-5) — `sdd/006-email-verification-password-reset/quickstart.md`
  - Verifica: ejecutar QS-01 a QS-06 a mano.
  - Hecho (2026-12-19): guía escrita; las funciones de la terminal se probaron contra la API de desarrollo. Ejecutar QS-01 a QS-06 con un buzón real queda para el responsable del proyecto.
- [x] T044 [Rob] AGENTS.md §3, *Configuración inicial*: las tres variables, sus valores de desarrollo (`EMAIL_AUTO_VERIFY=true`) y producción (`false`), claves de Resend distintas por entorno, que la API no arranca sin ellas y el orden de despliegue de S-03 — `AGENTS.md`
  - Verifica: `grep -nE "RESEND_API_KEY|EMAIL_FROM|EMAIL_AUTO_VERIFY" AGENTS.md` muestra las tres y el orden de despliegue.
  - Hecho (2026-12-19): las tres variables en §3 y la 006 en la descripción del módulo `users` de §2.
- [x] T045 [Rob] README:
  - Estado de la 006.
  - *Qué hace la API*: verificación del email y recuperación de la contraseña.
  - Variables de entorno en la puesta en marcha.
  - *Endpoints disponibles*: las cuatro rutas nuevas y los cambios en registro, login y `PATCH /me/password`.
  - *Códigos de error*: `EMAIL_NOT_VERIFIED`, `INVALID_EMAIL_TOKEN` y `Retry-After` en `TOO_MANY_ATTEMPTS`.
  - *Reglas de negocio*: enlaces de 10 minutos y un solo uso, 1 por minuto, cambio de contraseña que cierra todas las sesiones.
  - Postman y estructura de `sdd/006-…` con `tasks.md`, `quickstart.md` y la colección.

  (Gobierno 7) — `README.md`
  - Verifica: `git diff --stat README.md` muestra cambios en el mismo commit que AGENTS.md y `sdd/006-…`.
  - Hecho (2026-12-19): estado, *Qué hace la API*, puesta en marcha, endpoints, códigos de error, reglas de negocio, modelo de datos, Postman, estructura de carpetas y *Estado del proyecto*.
- [ ] T046 [Rob] Guía QS-R contra producción, con la clave real solo en `.env.prod` y Dokploy:
  1. El frontend con `/verify-email` y `/reset-password` ya está desplegado (S-03).
  2. `run --rm migrate` → todas las cuentas existentes con `email_verified_at`; `up --build -d`. La API no arranca con `EMAIL_AUTO_VERIFY=true` o un remitente de `resend.dev` (RF-34, RF-40).
  3. Registro con un buzón real → llega el email desde `no-reply@mail.yandrydev.cloud`, el enlace verifica y el login entra.
  4. Recuperación desde el frontend → cierra las sesiones de otro dispositivo.

  (RF-02, RF-34, RF-40, S-03, R-6, CE-05) — `sdd/006-email-verification-password-reset/quickstart.md`
  - Verifica: ejecutar QS-R a mano. Queda para el usuario, como QS-R de las funcionalidades anteriores.
  - Guía escrita en `quickstart.md` (QS-R); su ejecución en producción queda pendiente.

- [x] T047 [Rob] `Access-Control-Expose-Headers: Retry-After` en las respuestas al origen permitido, para que el frontend lea `Retry-After` desde otro origen (enmienda de RF-37, 2026-12-20). Tests: el middleware la añade al origen del frontend y no a otro origen; un login bloqueado desde el origen del frontend responde `429` con `Retry-After` y la cabecera expuesta (RF-37) — `shared/infrastructure/http/cors.middleware.ts`, `shared/infrastructure/http/tests/cors.middleware.test.ts`, `users/infrastructure/tests/auth.routes.test.ts`
  - Hecho (2026-12-20): los dos tests fallaban antes del cambio y pasan después; suite completa con 100 suites y 1385 tests en verde y `tsc --noEmit` sin errores.

### Checkpoint Robustez
- `dce pnpm test`, `dce pnpm test:coverage` y `dce pnpm test:perf` pasan; `./scripts/sonar-scan.sh` → quality gate en verde.
- Principio V: `grep -rnE "from ['\"](express|@prisma/client|zod|argon2|node:crypto)" src/modules/*/domain src/modules/*/application src/shared/domain src/shared/application` no devuelve resultados.
- RNF-02 y RNF-03: `git grep -nE "RESEND_API_KEY=.+|re_[A-Za-z0-9]{10,}"` no muestra ninguna clave real; ningún `console.*` del módulo recibe un token o un email (revisión del diff antes del commit).
- Hecho (2026-12-19): `pnpm test` y `pnpm test:coverage` con 100 suites y 1383 tests en verde, y `pnpm test:perf` con 29. Quality gate de `taskapisdd-006-login-reset-send-email` en verde: cobertura del 97,1 %, 0 % de duplicación, 0 incidencias y 0 hotspots. El único hotspot, S2068 en el adaptador de Resend (una propiedad `reset_password` con la ruta `/reset-password`), se resolvió en el código con una función, sin marcarlo como falso positivo. Principio V sin resultados. `git grep` de claves solo encuentra el marcador `<clave de Resend de desarrollo>` del README. El único `console.*` nuevo es `EMAIL_DELIVERY_FAILED` con el propósito.

---

## Cobertura RF → tareas

| RF / RNF | Tareas |
| :--- | :--- |
| RF-01, RF-03, RF-38 | T020, T023, T024, T027 |
| RF-02 | T007, T046 |
| RF-04 a RF-06 | T021, T023, T025, T027 |
| RF-07 | T017, T020, T023, T024, T027 |
| RF-08, RF-09 | T022, T023, T026 |
| RF-10 a RF-13 | T028, T029, T030, T031 |
| RF-14, RF-15 | T032, T034, T035, T037 |
| RF-16 a RF-20 | T033, T034, T036, T037 |
| RF-21, RF-22 | T038, T039, T040 |
| RF-23 a RF-26 | T008, T015, T016, T017, T018, T034 |
| RF-27 | T015, T016, T019 |
| RF-28 | T023, T027, T037 |
| RF-29 | T004, T005, T023, T029, T034 |
| RF-30 a RF-32 | T011, T012, T013, T014 |
| RF-33, RF-34, RF-39, RF-40 | T001, T002, T046 |
| RF-35 | T021, T025 |
| RF-36, RF-37 | T004, T005, T008, T022, T023, T026, T047 |
| RNF-01 | T041 |
| RNF-02, RNF-03 | T001, T013, T017, Checkpoint Robustez |
| RNF-04 | T018 (usa `TokenService.randomToken()`, 256 bits) |
| RNF-05 | T010 y todos los tests con el emisor simulado |
| RNF-06 | T011, T012, T043 |

Todos los RF y RNF tienen al menos una tarea de test y una de implementación, salvo RNF-01 (rendimiento), que solo tiene tarea de test (T041), y RNF-05, que es una condición de todos los tests.

Los criterios de éxito se comprueban así:
- **CE-01:** T022 y T023.
- **CE-02:** T015 y T034.
- **CE-03:** T029 y T034.
- **CE-04:** T034 y T039.
- **CE-05:** T007 y QS-R (T046).
