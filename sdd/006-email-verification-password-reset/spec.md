# Feature: Verificación del email y recuperación de la contraseña por email
Rama: 006-login-reset-send-email · Estado: Aprobada · Fecha: 2026-12-19

## Contexto y objetivo

Hoy cualquiera puede registrar una cuenta con un email que no es suyo (002): la API no comprueba que el email exista ni que pertenezca a quien se registra. Y quien olvida su contraseña no tiene forma de recuperar la cuenta: `PATCH /me/password` exige la contraseña actual y una sesión abierta.

Esta funcionalidad envía emails transaccionales con Resend para:
- **Verificar el email** al registrarse: la cuenta no puede iniciar sesión hasta que su dueño abre el enlace que recibe.
- **Recuperar la contraseña** olvidada con un enlace enviado al email de la cuenta.

Cada enlace caduca a los 10 minutos y vale una sola vez. Cambiar o restablecer la contraseña cierra todas las sesiones de la cuenta, también la de quien la cambia: hay que volver a iniciar sesión.

## Relación con las funcionalidades 002 y 005

Esta spec **amplía** la 002 (`sdd/002-user-accounts/spec.md`) y la 005 (`sdd/005-turnstile-bot-protection/spec.md`), que no se editan. Donde se contradicen, prevalece esta:

| De la 002 / 005 | Queda así |
| :--- | :--- |
| RF-06 de la 002 (registro sin sesión) | Sin cambios. Además, la cuenta nace sin verificar y se envía el email de verificación (RF-01, RF-03). |
| RF-07 de la 002 (login correcto abre sesión) | Solo si el email de la cuenta está verificado (RF-08). |
| RF-09 de la 002 (bloqueo tras 5 fallos) | Ampliado: también cuenta como fallo un login con la contraseña correcta de una cuenta sin verificar (RF-09). Verificar el email no desbloquea (RF-35); restablecer la contraseña sí (RF-19). `TOO_MANY_ATTEMPTS` indica el tiempo que queda de bloqueo en el mensaje y en la cabecera `Retry-After` (RF-36, RF-37). |
| RF-27 de la 002 (cambiar la contraseña mantiene abierta la sesión desde la que se hace) | **Sustituido** por RF-21: cambiar la contraseña cierra todas las sesiones de la cuenta, también la actual, y borra sus cookies. |
| RF-34 de la 002 (precedencia de errores), ampliado por RF-63 de la 004 y RF-14 de la 005 | Ampliado con `EMAIL_NOT_VERIFIED` e `INVALID_EMAIL_TOKEN` en el nivel de los errores de negocio (RF-29). |
| RF-35 de la 002 (CORS con credenciales) | Ampliado: las respuestas al origen del frontend exponen la cabecera `Retry-After` (RF-37). |
| RF-01 de la 005 (rutas que llevan `turnstileToken`) | Ampliado a `POST /auth/resend-verification` y `POST /auth/forgot-password`, con sus propias acciones (RF-10). |

La 001, la 003 y la 004 no cambian.

## Términos

- **Email verificado:** cuenta cuyo dueño ha demostrado que controla el buzón abriendo un enlace de verificación o de recuperación.
- **Token de email:** valor aleatorio y secreto que va en un enlace enviado por email. Tiene un propósito (`verificar el email` o `restablecer la contraseña`), caduca a los 10 minutos y se acepta una sola vez.
- **Enlace:** URL del frontend que contiene el token de email. El frontend lo lee y lo envía a la API en el cuerpo de una petición.

## Historias de usuario (con prioridad y prueba independiente)

### HU-01 — Verificar mi email al registrarme (P1)
Como persona que se registra, quiero recibir un enlace en mi email y confirmarlo, para demostrar que el email es mío y poder entrar.
- **Por qué P1:** sin ella, cualquiera puede registrar cuentas con emails ajenos o inexistentes.
- **Prueba independiente:** con el envío de emails simulado, un registro responde `201`, el login con esa cuenta responde `EMAIL_NOT_VERIFIED`, y tras enviar a `POST /auth/verify-email` el token del email simulado, el login responde `200`.
- **Escenarios:**
  - Dado un registro válido, cuando se crea la cuenta, entonces se envía un email de verificación a ese email y no se abre sesión.
  - Dada una cuenta sin verificar y su contraseña correcta, cuando inicia sesión, entonces se rechaza con `EMAIL_NOT_VERIFIED` y cuenta como intento fallido.
  - Dados 5 logins con la contraseña correcta de una cuenta sin verificar en 15 minutos, cuando lo intenta otra vez, entonces se rechaza con `TOO_MANY_ATTEMPTS`, que indica cuánto falta para desbloquear; verificar el email no lo desbloquea.
  - Dada una cuenta sin verificar y una contraseña incorrecta, cuando inicia sesión, entonces se rechaza con `INVALID_CREDENTIALS`, como cualquier otra cuenta.
  - Dado un token de verificación vigente, cuando se envía a `POST /auth/verify-email`, entonces la cuenta queda verificada y no se abre sesión.
  - Dado un token de verificación ya usado o de hace más de 10 minutos, cuando se envía, entonces se rechaza con `INVALID_EMAIL_TOKEN`.
- **RF:** RF-01 a RF-09, RF-23, RF-26 a RF-32, RF-35 a RF-37.

### HU-02 — Pedir otro enlace de verificación (P1)
Como persona registrada sin verificar, quiero pedir un enlace nuevo, por si el primero caducó o no llegó.
- **Por qué P1:** con enlaces de 10 minutos y sin login hasta verificar, sin reenvío una cuenta podría quedar inutilizable.
- **Prueba independiente:** `POST /auth/resend-verification` con el email de una cuenta sin verificar responde `200` y envía un email; con un email inexistente responde exactamente lo mismo y no envía nada.
- **Escenarios:**
  - Dada una cuenta sin verificar, cuando pide otro enlace, entonces se envía uno nuevo y el anterior deja de valer.
  - Dado un email sin cuenta o de una cuenta ya verificada, cuando pide otro enlace, entonces la respuesta es idéntica y no se envía nada.
  - Dada una petición hace menos de 1 minuto, cuando se pide otra, entonces la respuesta es idéntica y no se envía nada.
- **RF:** RF-10 a RF-13, RF-23 a RF-32.

### HU-03 — Recuperar mi contraseña olvidada (P1)
Como usuario que ha olvidado su contraseña, quiero recibir un enlace para elegir una nueva, para volver a entrar en mi cuenta.
- **Por qué P1:** hoy una contraseña olvidada deja la cuenta perdida.
- **Prueba independiente:** `POST /auth/forgot-password` con el email de una cuenta responde `200` y envía un email; `POST /auth/reset-password` con su token y una contraseña nueva responde `200`; el login con la nueva responde `200` y con la anterior `INVALID_CREDENTIALS`.
- **Escenarios:**
  - Dada una cuenta, cuando pide recuperar la contraseña, entonces se envía un enlace a su email.
  - Dado un email sin cuenta, cuando pide recuperar la contraseña, entonces la respuesta es idéntica y no se envía nada.
  - Dado un token de recuperación vigente y una contraseña nueva válida, cuando se restablece, entonces se guarda la nueva, se cierran todas las sesiones de la cuenta, el email queda verificado y el email deja de estar bloqueado por intentos fallidos.
  - Dado un token de recuperación ya usado, caducado o de verificación, cuando se intenta restablecer, entonces se rechaza con `INVALID_EMAIL_TOKEN` y la contraseña no cambia.
- **RF:** RF-10, RF-11, RF-14 a RF-20, RF-23 a RF-32.

### HU-04 — Volver a iniciar sesión tras cambiar la contraseña (P2)
Como usuario que cambia su contraseña desde su cuenta, quiero que se cierren todas mis sesiones, también la actual, para que nadie siga dentro con la contraseña anterior.
- **Por qué P2:** endurece un comportamiento que ya existe (RF-27 de la 002) en lugar de añadir uno nuevo.
- **Prueba independiente:** tras `PATCH /me/password` correcto, `GET /me` con las mismas cookies responde `INVALID_TOKEN` y la respuesta borra las cookies de sesión.
- **Escenarios:**
  - Dadas dos sesiones abiertas, cuando el usuario cambia la contraseña desde una, entonces se cierran las dos y se borran las cookies de la petición.
  - Dada una contraseña actual incorrecta, cuando intenta cambiarla, entonces se rechaza con `WRONG_PASSWORD` como en la 002 y ninguna sesión se cierra.
- **RF:** RF-21, RF-22.

## Requisitos funcionales (EARS, con ID RF-xx)

Los RF de esta spec se numeran desde RF-01 dentro de la funcionalidad 006. Cuando se cita un requisito de otra funcionalidad se indica («RF-09 de la 002»).

Cada RF sigue un patrón EARS: ubicuo («El sistema deberá…»), por evento («Cuando…, el sistema deberá…»), por estado («Mientras…, el sistema deberá…»), no deseado («Si…, entonces el sistema deberá…») o una combinación de ellos.

### Verificación del email
- **RF-01** — Cuando se crea una cuenta (RF-06 de la 002), el sistema deberá guardarla con el email sin verificar.
- **RF-02** — Cuando se instala esta funcionalidad, el sistema deberá marcar como verificado el email de todas las cuentas que ya existan.
- **RF-03** — Cuando se crea una cuenta, el sistema deberá enviar al email de la cuenta un email de verificación con un enlace que contiene un token de email de propósito `verificar el email`.
- **RF-04** — Cuando llega a `POST /auth/verify-email` un token de verificación vigente, el sistema deberá marcar como verificado el email de su cuenta, consumir el token y responder sin abrir ninguna sesión.
- **RF-05** — Si el token enviado a `POST /auth/verify-email` no existe, ya se usó, ha caducado o es de otro propósito, entonces el sistema deberá rechazar la petición con `INVALID_EMAIL_TOKEN`.
- **RF-06** — Cuando llega a `POST /auth/verify-email` un token vigente de una cuenta ya verificada, el sistema deberá consumirlo y responder igual que en RF-04.
- **RF-07** — Si el envío del email de verificación falla al crear una cuenta, entonces el sistema deberá mantener la cuenta creada, responder al registro con `201` y un mensaje que avisa de que el email no se ha podido enviar y que pida otro enlace, y registrar un aviso sin el token.

### Login
- **RF-08** — Si la cuenta tiene el email sin verificar y la contraseña es correcta, entonces el sistema deberá rechazar el login con `EMAIL_NOT_VERIFIED` sin abrir sesión.
- **RF-09** — El sistema deberá comprobar el bloqueo (RF-09 de la 002) y la contraseña antes que la verificación del email, de modo que `EMAIL_NOT_VERIFIED` solo responda a quien conoce la contraseña; un login rechazado con `EMAIL_NOT_VERIFIED` cuenta como intento fallido para RF-09 de la 002.

### Reenvío de la verificación
- **RF-10** — El sistema deberá exigir en `POST /auth/resend-verification` y `POST /auth/forgot-password` el campo `turnstileToken` con las mismas reglas que el login y el registro (RF-01 a RF-33 de la 005), con las acciones `resend_verification` y `forgot_password` respectivamente.
- **RF-11** — El sistema deberá responder con el mismo código, estado HTTP, mensaje y cuerpo a toda petición de `POST /auth/resend-verification` y `POST /auth/forgot-password` que supere la validación y Turnstile, exista o no la cuenta, esté o no verificada, se envíe o no el email, y falle o no el envío; si el envío falla, deberá registrar un aviso sin el token.
- **RF-12** — Cuando llega a `POST /auth/resend-verification` el email de una cuenta sin verificar, el sistema deberá enviarle un email de verificación nuevo (RF-03).
- **RF-13** — Si el email enviado a `POST /auth/resend-verification` no pertenece a ninguna cuenta o su cuenta ya está verificada, entonces el sistema deberá responder sin enviar ningún email.

### Recuperación de la contraseña
- **RF-14** — Cuando llega a `POST /auth/forgot-password` el email de una cuenta, verificada o no, el sistema deberá enviarle un email con un enlace que contiene un token de email de propósito `restablecer la contraseña`.
- **RF-15** — Si el email enviado a `POST /auth/forgot-password` no pertenece a ninguna cuenta, entonces el sistema deberá responder sin enviar ningún email.
- **RF-16** — Cuando llega a `POST /auth/reset-password` un token de recuperación vigente y una contraseña nueva válida (RF-04 de la 002), el sistema deberá guardar la contraseña nueva y consumir el token.
- **RF-17** — Cuando se restablece la contraseña (RF-16), el sistema deberá cerrar todas las sesiones de la cuenta.
- **RF-18** — Cuando se restablece la contraseña (RF-16), el sistema deberá marcar como verificado el email de la cuenta.
- **RF-19** — Cuando se restablece la contraseña (RF-16), el sistema deberá poner a cero los intentos fallidos del email de la cuenta, de modo que deje de estar bloqueado (RF-09 de la 002).
- **RF-20** — Si el token enviado a `POST /auth/reset-password` no existe, ya se usó, ha caducado o es de otro propósito, entonces el sistema deberá rechazar la petición con `INVALID_EMAIL_TOKEN` sin cambiar la contraseña.

### Cambio de contraseña con sesión
- **RF-21** — Cuando un usuario cambia su contraseña indicando la actual correcta y una nueva válida, el sistema deberá guardar la nueva, cerrar todas las sesiones de la cuenta, incluida la de la petición, y borrar sus cookies (sustituye a RF-27 de la 002).
- **RF-22** — Si al cambiar la contraseña la actual es incorrecta, entonces el sistema deberá responder como en RF-28 de la 002, sin cerrar ninguna sesión.

### Tokens de email
- **RF-23** — El sistema deberá aceptar cada token de email una sola vez, durante los 10 minutos siguientes a su envío, aunque lleguen varias peticiones a la vez con el mismo token.
- **RF-24** — Cuando envía un token de email nuevo a una cuenta, el sistema deberá invalidar los tokens anteriores de esa cuenta con el mismo propósito.
- **RF-25** — Si se pide un email de verificación o de recuperación para una cuenta que recibió otro del mismo propósito hace menos de 1 minuto, entonces el sistema deberá responder igual (RF-11) sin enviarlo ni invalidar el anterior.
- **RF-26** — El sistema deberá guardar de cada token de email solo su huella, sin el token en claro.
- **RF-27** — Cuando pasan 10 minutos desde el envío de un token de email, el sistema deberá borrar su huella.
- **RF-28** — El sistema deberá aceptar en el cuerpo de `POST /auth/verify-email` y `POST /auth/reset-password` el campo `token`, una cadena de 1 a 256 caracteres; si no lo es, deberá rechazar la petición con `VALIDATION_ERROR`.

### Precedencia de errores
- **RF-29** — Si una petición incumple varias reglas a la vez, entonces el sistema deberá responder con el primer error según la precedencia de RF-34 de la 002 (ampliada por RF-63 de la 004 y RF-14 de la 005), con `EMAIL_NOT_VERIFIED` e `INVALID_EMAIL_TOKEN` en el nivel de los errores de negocio. Dentro de ese nivel, en el login, el orden es `TOO_MANY_ATTEMPTS`, `INVALID_CREDENTIALS` y `EMAIL_NOT_VERIFIED`.
  - *Ejemplo:* `POST /auth/reset-password` con un token caducado y una contraseña nueva de 3 caracteres → `VALIDATION_ERROR`. Login de una cuenta sin verificar y bloqueada → `TOO_MANY_ATTEMPTS`.

### Emails
- **RF-30** — El sistema deberá enviar los emails desde el remitente configurado para el entorno, al email de la cuenta y en español.
- **RF-31** — El sistema deberá enviar cada email en HTML y en texto plano, con el mismo contenido: saludo (con el nombre de la cuenta si lo tiene), qué se ha pedido, un botón o enlace al frontend con el token, el aviso de que caduca en 10 minutos y que, si no lo ha pedido, puede ignorar el email. El de recuperación avisa además de que se cerrarán todas las sesiones.
- **RF-32** — El sistema deberá construir los enlaces con el origen del frontend del entorno: `<origen>/verify-email#token=<token>` y `<origen>/reset-password#token=<token>`, con el token en el fragmento para que el navegador no lo envíe al servidor del frontend.

### Bloqueo por intentos fallidos
- **RF-35** — Cuando se verifica el email de una cuenta (RF-04), el sistema deberá mantener los intentos fallidos y el bloqueo de su email (RF-09 de la 002).
- **RF-36** — Cuando rechaza una petición con `TOO_MANY_ATTEMPTS`, el sistema deberá indicar en el mensaje los minutos que faltan para que acabe el bloqueo, redondeados hacia arriba (`1 minuto` en singular).
- **RF-37** — Cuando rechaza una petición con `TOO_MANY_ATTEMPTS`, el sistema deberá enviar la cabecera `Retry-After` con los segundos que faltan para que acabe el bloqueo, redondeados hacia arriba, y permitir que el frontend la lea desde su origen (`Access-Control-Expose-Headers: Retry-After` en las respuestas al origen permitido de RF-35 de la 002).

### Configuración
- **RF-33** — Si falta la clave del servicio de envío de emails o el remitente, entonces el sistema deberá negarse a arrancar.
- **RF-34** — Mientras el entorno sea producción, si el remitente pertenece al dominio de pruebas del servicio de emails (`resend.dev`), entonces el sistema deberá negarse a arrancar.
- **RF-38** — Mientras la verificación automática esté activada, cuando se crea una cuenta, el sistema deberá guardarla con el email ya verificado y no enviar el email de verificación (excepción a RF-01 y RF-03).
- **RF-39** — Si falta la configuración de la verificación automática o no es activada/desactivada, entonces el sistema deberá negarse a arrancar.
- **RF-40** — Mientras el entorno sea producción, si la verificación automática está activada, entonces el sistema deberá negarse a arrancar.

## Contrato de la API

Todas las rutas nuevas son públicas (sin sesión), exigen el token CSRF previo a la sesión (`GET /auth/csrf`, como el login y el registro de la 002) y responden con los sobres del principio VII. Los campos desconocidos del cuerpo se ignoran, como en la 002.

### `POST /auth/verify-email`

```json
{ "token": "<token del enlace>" }
```

`200 OK`:

```json
{ "success": true, "status": 200, "message": "Email verificado: ya puedes iniciar sesión", "data": null }
```

### `POST /auth/resend-verification`

```json
{ "email": "ana@example.com", "turnstileToken": "<token del widget>" }
```

`200 OK`, sea cual sea el caso (RF-11):

```json
{
  "success": true,
  "status": 200,
  "message": "Si el email pertenece a una cuenta pendiente de verificar, recibirás un enlace en unos minutos",
  "data": null
}
```

### `POST /auth/forgot-password`

```json
{ "email": "ana@example.com", "turnstileToken": "<token del widget>" }
```

`200 OK`, sea cual sea el caso (RF-11):

```json
{
  "success": true,
  "status": 200,
  "message": "Si el email pertenece a una cuenta, recibirás un enlace para restablecer la contraseña en unos minutos",
  "data": null
}
```

### `POST /auth/reset-password`

```json
{ "token": "<token del enlace>", "newPassword": "una-contraseña-nueva" }
```

`newPassword` sigue las reglas de RF-04 de la 002. `200 OK`:

```json
{ "success": true, "status": 200, "message": "Contraseña restablecida: inicia sesión con la nueva", "data": null }
```

### Cambios en rutas existentes

- `POST /auth/register`: mismo contrato; además, envía el email de verificación (RF-03). Si el envío falla, la respuesta sigue siendo `201` con la cuenta, pero con otro mensaje (RF-07):

```json
{
  "success": true,
  "status": 201,
  "message": "Cuenta creada, pero no hemos podido enviarte el email de verificación: pide otro enlace",
  "data": { "user": { "...": "igual que en la 002" } }
}
```

- `POST /auth/login`: nuevo rechazo `403 EMAIL_NOT_VERIFIED` (RF-08), que cuenta como intento fallido (RF-09).
- `TOO_MANY_ATTEMPTS` (login, `PATCH /me/password` y `DELETE /me`): mismo código y estado `429`; el mensaje indica el tiempo que queda y la respuesta lleva `Retry-After` (RF-36, RF-37):

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 702
```

```json
{
  "success": false,
  "status": 429,
  "error": {
    "code": "TOO_MANY_ATTEMPTS",
    "message": "Demasiados intentos fallidos: podrás volver a intentarlo en 12 minutos."
  }
}
```
- `PATCH /me/password`: mismo cuerpo y respuesta `200`; además, cierra todas las sesiones y la respuesta borra las cookies de sesión (RF-21). El frontend debe llevar al usuario al login.

### Respuestas de error nuevas

- `403 Forbidden` → `EMAIL_NOT_VERIFIED` (RF-08):

```json
{
  "success": false,
  "status": 403,
  "error": {
    "code": "EMAIL_NOT_VERIFIED",
    "message": "Tienes que verificar tu email antes de iniciar sesión: revisa tu correo o pide otro enlace."
  }
}
```

- `400 Bad Request` → `INVALID_EMAIL_TOKEN` (RF-05, RF-20), el mismo cuerpo sea cual sea el motivo:

```json
{
  "success": false,
  "status": 400,
  "error": { "code": "INVALID_EMAIL_TOKEN", "message": "El enlace no es válido o ha caducado: pide uno nuevo." }
}
```

### Códigos de error nuevos

| Orden | Código | HTTP | Cuándo |
| :--- | :--- | :--- | :--- |
| 6 | `VALIDATION_ERROR` | 400 | Además de lo anterior: `token` ausente o fuera de 1–256 caracteres, `email` mal formado o `newPassword` inválida en las rutas nuevas |
| 7 | `TURNSTILE_FAILED` / `TURNSTILE_UNAVAILABLE` | 403 / 503 | Además de lo de la 005: en `POST /auth/resend-verification` y `POST /auth/forgot-password` (RF-10) |
| 8 | `EMAIL_NOT_VERIFIED` | 403 | Login con la contraseña correcta de una cuenta sin verificar (RF-08) |
| 8 | `INVALID_EMAIL_TOKEN` | 400 | Token de email inexistente, usado, caducado o de otro propósito (RF-05, RF-20) |

## Requisitos no funcionales (RNF-xx, sin tecnología)

- **RNF-01** — RNF-01 de la 001 (p95 < 300 ms) se mantiene en las rutas nuevas y en `POST /auth/register` sin contar el tiempo del servicio de envío de emails ni el de Cloudflare. La API deja de esperar al servicio de emails pasados 5 segundos y aplica RF-07 o RF-11.
- **RNF-02** — La clave del servicio de emails vive solo en la configuración de cada entorno: nunca en el código, en ficheros versionados, en una respuesta ni en los registros.
- **RNF-03** — Los tokens de email no se registran nunca, ni en los registros de la API ni en la URL de una petición a la API: viajan en el cuerpo.
- **RNF-04** — Los tokens de email se generan con un generador aleatorio seguro y tienen al menos 256 bits de entropía.
- **RNF-05** — Los tests automáticos no llaman al servicio de emails: el envío se simula.
- **RNF-06** — El email cumple el sistema de diseño de Kompitu (`TaskFrontSDD/DESIGN.md`) en lo que admiten los clientes de correo: colores Paper/Ink y Tide en modo claro, Coal en modo oscuro cuando el cliente lo soporta, Inter con fuentes del sistema de respaldo, tarjeta de radio 12 px con borde de 1 px y sin sombra, botón primario de 48 px de alto y radio 8 px, ancho máximo de 512 px, contraste mínimo de 4,5:1 y `lang="es"`. Sin imágenes, sin recursos externos y sin iconos.

## Casos límite

- Registro con el envío del email fallido → la cuenta existe, el registro responde `201` con el mensaje de aviso y el usuario pide otro enlace (RF-07, HU-02).
- Cuenta sin verificar que inicia sesión 5 veces con la contraseña correcta → la sexta responde `TOO_MANY_ATTEMPTS` con el tiempo restante (RF-09, RF-36). Si verifica el email, sigue bloqueada hasta que acaba el bloqueo (RF-35); si restablece la contraseña, se desbloquea al momento (RF-19).
- Bloqueo al que le quedan 30 segundos → mensaje «en 1 minuto» y `Retry-After: 30` (RF-36, RF-37).
- Frontend en otro origen que la API (`kompitu.yandrydev.cloud` y `apikompitu.yandrydev.cloud`; `localhost:5173` y `localhost:3000`) → sin `Access-Control-Expose-Headers`, el navegador oculta `Retry-After` al frontend; con ella, el frontend muestra los minutos restantes (RF-37).
- Doble clic en el enlace de verificación → la primera petición verifica; la segunda responde `INVALID_EMAIL_TOKEN` (RF-23). El frontend puede ofrecer iniciar sesión.
- Dos peticiones simultáneas con el mismo token de recuperación → solo una cambia la contraseña; la otra responde `INVALID_EMAIL_TOKEN` (RF-23).
- Dos enlaces de recuperación pedidos con más de 1 minuto de diferencia → solo vale el último (RF-24).
- Segunda petición de recuperación a los 30 segundos → `200` sin enviar nada; el primer enlace sigue valiendo (RF-25).
- Token de verificación enviado a `POST /auth/reset-password` → `INVALID_EMAIL_TOKEN` (RF-20).
- Restablecer la contraseña de una cuenta sin verificar → queda verificada y puede iniciar sesión (RF-18).
- Restablecer la contraseña de un email bloqueado por 5 fallos → el login con la nueva funciona al momento (RF-19).
- Restablecer con la misma contraseña que ya tenía → se acepta, como en la 002; las sesiones se cierran igualmente.
- Registro con el email de una cuenta sin verificar → `EMAIL_ALREADY_REGISTERED`, como en la 002; quien controla el buzón recupera la cuenta con `POST /auth/forgot-password` (RF-14, RF-18).
- Cuenta borrada con tokens de email pendientes → los tokens desaparecen con ella; usarlos → `INVALID_EMAIL_TOKEN`.
- Servicio de emails caído en `POST /auth/forgot-password` → `200` idéntico y aviso en los registros (RF-11); el usuario lo pide de nuevo pasado 1 minuto.
- Verificar el email desde otro navegador o dispositivo → funciona: el token no depende de la sesión ni de cookies.
- Sesiones abiertas en varios dispositivos y cambio o restablecimiento de la contraseña desde uno → se cierran todas a la vez; cada dispositivo recibe `INVALID_TOKEN` en su siguiente petición y no puede renovar la sesión (`INVALID_REFRESH_TOKEN`), sin esperar a que caduque su token de acceso (RF-17, RF-21, CE-04). La API no avisa en tiempo real: una pestaña sin actividad muestra lo ya cargado hasta su siguiente petición.
- Un dispositivo renueva su sesión a la vez que se cambia la contraseña → la sesión queda cerrada igualmente, termine antes o después la renovación (RF-17, RF-21).
- Login con la contraseña antigua justo antes del cambio → su sesión se cierra con las demás; justo después → `INVALID_CREDENTIALS`.
- Cuentas creadas antes de esta funcionalidad → verificadas al instalarla (RF-02): siguen entrando sin hacer nada.

## Fuera de alcance

- Cambiar el email de una cuenta.
- Borrar las cuentas que nunca se verifican.
- Emails en otros idiomas, plantillas configurables o con imágenes.
- Las páginas `/verify-email` y `/reset-password` del frontend y el widget de Turnstile en sus formularios: son de TaskFrontSDD.
- Configurar el dominio en Resend: ya está verificado (`mail.yandrydev.cloud`).
- Límites de envío por IP o globales, más allá de RF-25 y Turnstile.

## Criterios de éxito (CE-xx)

- **CE-01** — 0 sesiones abiertas por cuentas creadas desde esta funcionalidad sin haber verificado su email.
- **CE-02** — 0 tokens de email aceptados más de una vez o pasados 10 minutos, también con peticiones simultáneas.
- **CE-03** — Las respuestas de `POST /auth/resend-verification` y `POST /auth/forgot-password` no permiten saber si un email tiene cuenta.
- **CE-04** — Tras cambiar o restablecer la contraseña, 0 sesiones anteriores siguen abiertas.
- **CE-05** — Ninguna cuenta anterior a esta funcionalidad pierde el acceso.

## Supuestos

- **S-01** — El servicio de envío es Resend, con el dominio `mail.yandrydev.cloud` verificado. Remitente en todos los entornos: `Kompitu <no-reply@mail.yandrydev.cloud>`. La clave de Resend se crea por entorno, con permiso solo de envío para ese dominio.
- **S-02** — El origen del frontend de cada entorno es el que ya usa la API para CORS (RF-35 de la 002): `http://localhost:5173` en desarrollo y `https://kompitu.yandrydev.cloud` en producción.
- **S-03** — Orden de despliegue: frontend con las páginas `/verify-email` y `/reset-password` (que leen el token del fragmento, lo borran de la URL y lo envían en el cuerpo), los formularios nuevos y el manejo de `EMAIL_NOT_VERIFIED` → API. Hasta que la API se despliega, esas páginas solo reciben `ROUTE_NOT_FOUND` y no llegan enlaces. Sin interruptor en la API.
- **S-04** — Las acciones de Turnstile `resend_verification` y `forgot_password` cumplen el formato de Cloudflare (hasta 32 caracteres, letras, dígitos, `_` y `-`). El modo opcional u obligatorio de la 005 (`TURNSTILE_ENFORCE`) se aplica también a estas rutas.
- **S-06** — La verificación automática (RF-38) existe solo para que las colecciones de Postman y los E2E del frontend puedan registrar una cuenta e iniciar sesión en desarrollo, como las claves de prueba de Turnstile (RF-33 y RF-19 de la 005). Desarrollo la activa; producción no arranca con ella activada (RF-40). Los tests automáticos de la API prueban los dos modos.
- **S-05** — En `POST /auth/resend-verification` y `POST /auth/forgot-password`, un envío fallido no cambia la respuesta (RF-11) para no revelar si un email tiene cuenta; el usuario puede pedir otro enlace pasado 1 minuto. En el registro sí se avisa (RF-07), porque la existencia de la cuenta ya no es secreta.

## Clarificaciones

- **2026-12-19** — ¿Qué puede hacer una cuenta sin verificar? → Nada: no puede iniciar sesión hasta verificar (`EMAIL_NOT_VERIFIED`), con un endpoint de reenvío. Las cuentas existentes quedan verificadas al instalar la funcionalidad. Se descarta dejar entrar con límites y borrar las cuentas sin verificar pasado un tiempo.
- **2026-12-19** — ¿Cómo se envían los emails? → Desde la propia petición, llamando a la API REST de Resend sin dependencias nuevas. Se descartan el SDK `resend` (una dependencia para una sola llamada) y una bandeja de salida con planificador (más piezas para poco volumen, y el usuario podría esperar a un email aún no enviado mientras corren sus 10 minutos).
- **2026-12-19** — ¿Límite de envíos? → 1 email por minuto por cuenta y propósito, sin avisar: la respuesta es idéntica (RF-25). Se descartan `429` (revela que la cuenta existe), no limitar y un máximo por hora.
- **2026-12-19** — ¿Restablecer la contraseña desbloquea el login? → Sí: pone a cero los intentos fallidos (RF-19). Se descarta mantener el bloqueo (deja fuera al usuario legítimo).
- **2026-12-19** — ¿Remitente y destinatario? → Remitente `Kompitu <no-reply@mail.yandrydev.cloud>` (S-01); destinatario, el email de la propia cuenta (RF-30). Producción no arranca con un remitente de pruebas (RF-34).
- **2026-12-19** — ¿Idioma y formato? → Solo español, HTML con versión en texto plano y el diseño de Kompitu adaptado a clientes de correo (RF-31, RNF-06). Se descartan solo texto plano y una plantilla con imágenes.
- **2026-12-19** — ¿Qué pasa si falla el envío? → En el registro, `201` con un mensaje que avisa (RF-07); en reenvío y recuperación, respuesta idéntica y aviso en los registros (RF-11). Se descartan el silencio en las tres (el usuario esperaría un email que no llega) y `503` en las tres (revela qué emails tienen cuenta).
- **2026-12-19** — ¿`EMAIL_NOT_VERIFIED` cuenta como intento fallido? → Sí, aunque la contraseña sea correcta (RF-09). Verificar el email no desbloquea (RF-35). `TOO_MANY_ATTEMPTS` indica el tiempo restante en el mensaje y en `Retry-After`, en todos los bloqueos (RF-36, RF-37). Se descartan no contarlo y que verificar desbloquee.
- **2026-12-19** — ¿Qué rutas nuevas llevan Turnstile? → Solo `POST /auth/forgot-password` y `POST /auth/resend-verification`, las que envían emails (RF-10). Se descartan las cuatro (paso inútil al abrir el enlace) y ninguna.
- **2026-12-19** — ¿Estados HTTP? → `EMAIL_NOT_VERIFIED` → `403`; `INVALID_EMAIL_TOKEN` → `400`. Se descartan `401` (el frontend intentaría renovar la sesión), `410` y `404`.
- **2026-12-19** — ¿Dónde va el token en el enlace? → En el fragmento (`#token=`), que el navegador no envía al servidor (RF-32). Se descarta la query (acabaría en los logs de nginx y en `Referer`).
- **2026-12-19** — ¿Orden de despliegue? → Frontend y después API, sin interruptor (S-03). Se descartan un interruptor `EMAIL_VERIFICATION_ENFORCE` y desplegar a la vez.
- **2026-12-19** — Detectado al planificar: las colecciones de Postman (001, 002, 004, 005) y los E2E del frontend registran una cuenta y después inician sesión, y no pueden abrir el enlace del email. ¿Qué se hace? → Verificación automática configurable, solo fuera de producción: la cuenta nace verificada y no se envía el email de verificación (RF-38 a RF-40, S-06). Se descartan un script que verifica las cuentas de prueba con `psql` (obliga a rehacer las cuatro colecciones y no sirve a los E2E) y leer un buzón de pruebas real (servicio externo, lento y frágil).
- **2026-12-19** — ¿Qué pasa con las sesiones de otros dispositivos al cambiar la contraseña? → Se cierran todas a la vez, porque cada token se comprueba en el servidor en cada petición; se añaden los casos límite de varios dispositivos y de las carreras con la renovación y el login.

## Registro de cambios

- **2026-12-19** — Creación a partir de la petición del responsable del proyecto (verificación del email con Resend, recuperación de la contraseña, enlaces de 10 minutos y un solo uso, volver a iniciar sesión tras cambiar la contraseña y tras registrarse) y de las seis clarificaciones. Sin marcas `[NEEDS CLARIFICATION]`. Estado → *Clarificada*, pendiente de la aprobación del responsable del proyecto.
- **2026-12-19** — Seis decisiones más del responsable del proyecto y casos límite de varios dispositivos: RF-07 (aviso en el registro si falla el envío), RF-09 (`EMAIL_NOT_VERIFIED` cuenta como fallo), RF-11, RF-32 (token en el fragmento) y RF-35 a RF-37 (verificar no desbloquea; tiempo restante y `Retry-After` en `TOO_MANY_ATTEMPTS`); tabla de relación con la 002, HU-01, contrato, casos límite, S-03 y S-05 actualizados. Aprobada por el responsable del proyecto. Estado → *Aprobada*.
- **2026-12-19** — Enmienda tras la aprobación, detectada al planificar: verificación automática solo fuera de producción (RF-38 a RF-40, S-06), para que Postman y los E2E puedan iniciar sesión tras registrarse. Confirmada por el responsable del proyecto. Estado: *Aprobada*.
- **2026-12-20** — Enmienda tras la aprobación, detectada al planificar la 006 del frontend y aprobada por el responsable del proyecto: `Retry-After` no es una cabecera que el navegador exponga por defecto a una petición entre orígenes, así que el frontend no podía leerla. RF-37 añade `Access-Control-Expose-Headers: Retry-After` para el origen permitido; nueva fila en la tabla de relación con la 002 y un caso límite. Estado: *Aprobada*.
