# Tasks: Aviso por email al darse de baja
Spec: `sdd/007-account-deletion-email/spec.md` (Aprobada) · Plan: `sdd/007-account-deletion-email/plan.md` (Aprobado) · Fecha: 2026-12-24

## Cómo leer este fichero

- **Formato:** `- [ ] T### [P] [Fase] Descripción (RF-xx) — archivo(s)`, con una línea **Verifica** con el comando que da la tarea por terminada.
- **[P]:** se puede hacer en paralelo con las demás tareas [P] de su bloque (archivos distintos y sin dependencias pendientes).
- **Fases:**
  - `[Base]`: refactor sin cambio observable (regresión de la 006, plantilla genérica, helper de envío), puerto, fake y `delete` que devuelve `boolean`.
  - `[H1]`: HU-01, saber que mi cuenta se ha eliminado (P1).
  - `[H2]`: HU-02, enterarme si otro borra mi cuenta (P2).
  - `[Rob]`: la fase de robustez y documentación.
- **Dentro de cada bloque con tests:** primero los tests, que **deben fallar** (rojo); después la implementación, que los hace pasar (verde). La excepción es T001: la regresión se escribe en verde, **antes** del refactor, y debe seguir en verde después (D-7).
- **Comandos:** todo se ejecuta en Docker (AGENTS.md). Abreviatura: `dce` = `docker compose -f docker-compose.dev.yml exec api`.
- **Requisitos previos:** contenedores de desarrollo levantados; SonarQube levantado para poder hacer push. Sin variables de entorno nuevas (S-01).
- **Referencias:** los RF, RNF, CE y S son los de la spec 007, y las decisiones D-xx y los riesgos R-xx, los del plan 007. `users/` abrevia `src/modules/users/`.
- **Nunca** se escribe la clave de Resend en un fichero versionado ni en un test (`re_test_key`), ni el email o el nombre de la cuenta en un registro (RNF-02).

---

## Fase 0 — Base

### Regresión de los emails de la 006 (CE-03, D-7, R-1)
- [x] T001 [Base] Test de regresión **antes de tocar la plantilla**: guarda como constantes del test el asunto, el HTML y el texto que `renderAccountEmail` produce hoy para `verify_email` y `reset_password` (nombre `Ana` y sin nombre, con un enlace fijo) y los compara con `toBe` — `users/infrastructure/tests/account-email.template.test.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/account-email.template` pasa **sin cambiar el código**.
  - Hecho (2026-12-24): los cuatro emails de la 006 (verificación y recuperación, con y sin nombre) se generaron con el código anterior en `users/infrastructure/tests/fixtures/account-email-006.fixture.ts`, constantes y no snapshots de Jest; pasaron antes del cambio.

### Plantilla genérica (RF-05, RNF-04, D-2)
- [x] T002 [Base] Tests de `renderEmail(content)` (plan 5.2):
  - Con botón: botón y bloque «¿El botón no funciona?» con el `href` escapado; en el texto, `<label>: <href>`.
  - Sin botón: ni botón ni bloque del enlace, en el HTML ni en el texto.
  - Insignia, nota y pie opcionales: aparecen solo si llegan.
  - `greetingName` `<b>Ana</b>` → escapado; `null` → «Hola,».

  (RF-05, RNF-04) — `users/infrastructure/tests/account-email.template.test.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/account-email.template` **falla** (no existe `renderEmail`).
- [x] T003 [Base] `renderEmail(content: EmailContent)` con el HTML y el texto actuales parametrizados; `renderAccountEmail` construye un `EmailContent` por propósito y llama a `renderEmail` — `users/infrastructure/account-email.template.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/account-email.template` pasa, **T001 incluido**.
  - Hecho (2026-12-24): la regresión detectó una línea vacía que la plantilla anterior dejaba donde va la nota en la verificación; `renderEmail` la conserva para que los emails de la 006 salgan idénticos (CE-03).

### Helper de envío a Resend (RNF-01, D-3)
- [x] T004 [P] [Base] Tests de `sendResendEmail` con `fetch` simulado: URL, método, `Authorization: Bearer re_test_key`, cuerpo `{ from, to: [to], subject, html, text }`, `signal`; `2xx` → `'sent'`; `4xx`, `5xx`, red caída y tiempo agotado → `'failed'`, sin lanzar — `users/infrastructure/tests/resend-email.client.test.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/resend-email.client` **falla**.
- [x] T005 [Base] `sendResendEmail({ apiKey, from, to, email, fetchFn })`, con `RESEND_EMAILS_URL` y `EMAIL_SEND_TIMEOUT_MS` movidos aquí; `ResendAccountEmailSender.send` delega en él (plan 5.4) — `users/infrastructure/resend-email.client.ts`, `users/infrastructure/resend-account-email-sender.adapter.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/resend-` pasa: el test del adaptador de la 006 sigue en verde sin cambios, salvo el import de `RESEND_EMAILS_URL` si hace falta.
  - Hecho (2026-12-24): `send` del adaptador de la 006 delega en el helper; su test solo cambia el import de `RESEND_EMAILS_URL`.

### Puerto, fake y repositorio (RF-02, D-4)
- [x] T006 [P] [Base] Puerto `AccountDeletedNotifier` (`notify({ to, name }): Promise<'sent' | 'failed'>`, nunca lanza) y fake `InMemoryAccountDeletedNotifier` (guarda los avisos y se puede configurar para devolver `'failed'`) — `users/domain/account-deleted-notifier.port.ts`, `tests/support/in-memory-account-deleted-notifier.ts`
  - Verifica: `dce pnpm exec tsc --noEmit` sin errores.
  - Hecho (2026-12-24): el fake se llama `tests/support/fake-account-deleted-notifier.adapter.ts`, como los demás fakes de adaptadores (`fake-account-email-sender.adapter.ts`).
- [x] T007 [P] [Base] Test de integración: `delete` devuelve `true` al borrar una cuenta y `false` al repetirlo — `users/infrastructure/tests/prisma-user.repository.int.test.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/prisma-user.repository` **falla**.
- [x] T008 [Base] `UserRepository.delete(id): Promise<boolean>`; Prisma devuelve `count > 0` y el fake, `this.rows.delete(id)`. Revisar con `grep -rn "users.delete\|repository.delete(userId" src tests` los llamantes (R-4) — `users/domain/user.repository.ts`, `users/infrastructure/prisma-user.repository.ts`, `tests/support/in-memory-user.repository.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/prisma-user.repository` pasa.
  - Hecho (2026-12-24): ningún llamante usaba el resultado de `delete` (R-4). Checkpoint Base: 101 suites y 1404 tests en verde, `tsc --noEmit` sin errores.

### Checkpoint Base
- `dce pnpm test` pasa entero: el comportamiento observable aún no cambia (CE-03).
- Principio V: `grep -rnE "from ['\"](express|@prisma/client|zod)" src/modules/users/domain src/modules/users/application` no devuelve resultados.

---

## Fase H1 — Saber que mi cuenta se ha eliminado (HU-01, P1)

### Tests (deben fallar)
- [x] T009 [P] [H1] Tests del caso de uso, con fakes (plan 5.1):
  - Contraseña correcta → la cuenta se borra y **después** se envía un aviso a su email con su nombre (RF-01, RF-02).
  - `WRONG_PASSWORD` o `TOO_MANY_ATTEMPTS` → ni se borra ni se avisa (RF-02).
  - `notifyOnDelete=false` → se borra sin avisar (RF-04).
  - `delete` devuelve `false` → no se avisa (caso de las dos bajas simultáneas).
  - El aviso devuelve `'failed'` → no lanza; `console.warn` recibe `ACCOUNT_DELETED_EMAIL_FAILED` y ni el email ni el nombre (RF-03, RNF-02).

  — `users/application/tests/delete-account.use-case.test.ts`
  - Verifica: `dce pnpm test users/application/tests/delete-account` **falla**.
- [x] T010 [P] [H1] Tests del adaptador con `fetch` simulado: asunto «Tu cuenta de Kompitu se ha eliminado», saludo con y sin nombre, los párrafos de RF-05, botón «Crear una cuenta nueva» con `http://localhost:5173/register` en el HTML y en el texto, sin «Caduca» ni «ignora este email»; un fallo de Resend → `'failed'` (RF-05, RF-06) — `users/infrastructure/tests/resend-account-deleted-notifier.adapter.test.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/resend-account-deleted-notifier` **falla**.
- [x] T011 [P] [H1] Tests HTTP de `DELETE /me`: con el aviso enviado, fallido y desactivado, responde el mismo `200` («Cuenta eliminada con éxito», `data: null`) y borra las cookies; el fake recibe exactamente un aviso en el primer caso y ninguno en el tercero (RF-01, RF-03, RF-04, CE-01) — `users/infrastructure/tests/me.routes.test.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/me.routes` **falla**.
  - Hecho (2026-12-24): con `EMAIL_AUTO_VERIFY=false` la cuenta nace sin verificar, así que el test la marca verificada en el repositorio en memoria antes de iniciar sesión.

### Implementación
- [x] T012 [H1] `DeleteAccountUseCase` recibe `AccountDeletedNotifier` y `notifyOnDelete: boolean`, y avisa tras borrar (plan 5.1) — `users/application/delete-account.use-case.ts`
  - Verifica: `dce pnpm test users/application/tests/delete-account` pasa.
- [x] T013 [H1] `ResendAccountDeletedNotifier(apiKey, from, frontendOrigin, fetchFn = fetch)`: contenido de RF-05 con `renderEmail` y envío con `sendResendEmail` (plan 5.3) — `users/infrastructure/resend-account-deleted-notifier.adapter.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/resend-account-deleted-notifier` pasa.
- [x] T014 [H1] Cableado: `new ResendAccountDeletedNotifier(config.email.resendApiKey, config.email.from, config.corsOrigin)` y `!config.email.autoVerify` en `DeleteAccountUseCase`; el fake en el contenedor de tests (D-6) — `src/dependency.container.ts`, `tests/support/test.container.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/me.routes src/tests` pasa.
  - Hecho (2026-12-24): 102 suites y 1419 tests en verde; `tsc --noEmit` sin errores.

### Checkpoint H1
- `dce pnpm test` pasa entero.

---

## Fase H2 — Enterarme si otro borra mi cuenta (HU-02, P2)

- [x] T015 [H2] Test: el aviso incluye la nota «Si no has sido tú, alguien conocía tu contraseña: cámbiala en los demás sitios donde la uses.» en el HTML y en el texto plano (RF-05) — `users/infrastructure/tests/resend-account-deleted-notifier.adapter.test.ts`
  - Verifica: `dce pnpm test users/infrastructure/tests/resend-account-deleted-notifier` pasa (la nota ya la pone T013; si falla, se corrige T013).
  - Hecho (2026-12-24): pasa a la primera, porque T013 ya pone la nota, como preveía la tarea.

---

## Fase R — Robustez y documentación

- [x] T016 [P] [Rob] Rendimiento: `DELETE /me` con el notificador simulado, p95 < 300 ms; las cuentas y sus sesiones se crean fuera del tiempo medido (RNF-01) — `tests/performance/api.perf.test.ts`
  - Verifica: `dce pnpm test:perf` pasa.
  - Hecho (2026-12-24): p95 de `DELETE /me` 16,5 ms; `pnpm test:perf` con 30 pruebas en verde.
- [x] T017 [P] [Rob] Guía manual: QS-01, API temporal con `EMAIL_AUTO_VERIFY=false` (como en la 006), registrar con un buzón real, verificar, borrar la cuenta → llega el aviso, se lee en modo claro y oscuro y el botón abre `/register`; QS-02, con `EMAIL_AUTO_VERIFY=true` no llega nada; QS-R en producción (RF-01, RF-04, RF-06, RNF-04) — `sdd/007-account-deletion-email/quickstart.md`
  - Verifica: ejecutar QS-01 y QS-02 a mano.
  - Hecho (2026-12-24): guía escrita; las funciones de la terminal se probaron contra la API de desarrollo (QS-02 con un email inventado: `201`, `200` y `401` al repetir, sin aviso). QS-01, QS-03 y QS-04 con un buzón real quedan para el responsable del proyecto.
- [x] T018 [Rob] README: estado de la 007, fila de `DELETE /me` en *Endpoints disponibles*, *Qué hace la API*, estructura de `sdd/007-…` con `tasks.md` y `quickstart.md`, y *Estado del proyecto* (Gobierno 7) — `README.md`
  - Verifica: `git diff --stat README.md` muestra cambios en el mismo commit que `sdd/007-…`.
  - Hecho (2026-12-24): estado, *Qué hace la API*, fila de `DELETE /me`, estructura de carpetas y *Estado del proyecto*.
- [ ] T019 [Rob] QS-R contra producción: desplegar solo la API (S-03), borrar una cuenta de prueba con un buzón real y comprobar que llega el aviso desde `no-reply@mail.yandrydev.cloud` — `sdd/007-account-deletion-email/quickstart.md`
  - Verifica: ejecutar QS-R a mano. Queda para el usuario, como QS-R de las funcionalidades anteriores.

### Checkpoint Robustez
- `dce pnpm test`, `dce pnpm test:coverage` y `dce pnpm test:perf` pasan; `./scripts/sonar-scan.sh` → quality gate en verde (sin duplicación entre los dos adaptadores de Resend).
- Principio V: `grep -rnE "from ['\"](express|@prisma/client|zod)" src/modules/*/domain src/modules/*/application` no devuelve resultados.
- RNF-02: el único `console.*` nuevo es `ACCOUNT_DELETED_EMAIL_FAILED`, sin datos de la cuenta (revisión del diff antes del commit).
- `graphify update .`.
- Hecho (2026-12-24): `pnpm test` y `pnpm test:perf` en verde; principio V sin resultados; el único `console.*` nuevo es `ACCOUNT_DELETED_EMAIL_FAILED`; grafo actualizado. `pnpm test:coverage` con 102 suites y 1420 tests (líneas 98,3 %, ramas 94,0 %). **Pendiente:** el análisis de SonarQube, que hace el hook `pre-push`.

---

## Cobertura RF → tareas

| Requisito | Tareas |
| :--- | :--- |
| RF-01 | T009, T011, T012, T014 |
| RF-02 | T007, T008, T009, T012 |
| RF-03 | T009, T011, T012 |
| RF-04 | T009, T011, T012, T014, T017 |
| RF-05 | T002, T003, T010, T013, T015 |
| RF-06 | T010, T013, T017 |
| RNF-01 | T004, T005, T016 |
| RNF-02 | T009, Checkpoint Robustez |
| RNF-03 | T006 y todos los tests con el notificador simulado |
| RNF-04 | T002, T003, T017 |

Los criterios de éxito se comprueban así:
- **CE-01:** T009 y T011.
- **CE-02:** T009 (fallo) y T004 (tiempo agotado a los 5 s).
- **CE-03:** T001, que debe seguir en verde tras T003 y T005.
