# Feature: Aviso por email al darse de baja
Rama: 007-account-deletion-email · Estado: Aprobada · Fecha: 2026-12-24

## Contexto y objetivo

Hoy, al borrar la cuenta con `DELETE /me` (RF-29 de la 002), la API elimina la cuenta y todos sus datos y responde `200`, pero el dueño del email no recibe nada. Si la baja la hizo otra persona que conocía la contraseña, el dueño solo se entera cuando intenta iniciar sesión.

Esta funcionalidad envía al email de la cuenta, **después de borrarla**, un email que confirma la baja, dice que los datos no se pueden recuperar, ofrece un enlace para crear una cuenta nueva y avisa de qué hacer si no ha sido él.

## Relación con las funcionalidades 002 y 006

Esta spec **amplía** la 002 (`sdd/002-user-accounts/spec.md`) y la 006 (`sdd/006-email-verification-password-reset/spec.md`), que no se editan. Donde se contradicen, prevalece esta:

| De la 002 / 006 | Queda así |
| :--- | :--- |
| RF-29 de la 002 (borrar la cuenta) | Sin cambios en lo que se borra ni en la respuesta. Además, tras borrarla se envía el aviso de baja (RF-01). |
| RF-31 de la 006 (contenido de los emails: botón con token, caducidad de 10 minutos, «si no lo has pedido, ignóralo») | Se aplica solo a los emails con token. El aviso de baja tiene su propio contenido (RF-05). |
| RF-38 de la 006 (verificación automática) | Ampliado: mientras está activada, tampoco se envía el aviso de baja (RF-04). |

La 001, la 003, la 004 y la 005 no cambian.

## Términos

- **Aviso de baja:** email informativo que confirma que la cuenta se ha eliminado. No lleva token ni enlace a la cuenta borrada.

## Historias de usuario (con prioridad y prueba independiente)

### HU-01 — Saber que mi cuenta se ha eliminado (P1)
Como usuario que borra su cuenta, quiero recibir un email que lo confirme, para tener constancia de la baja y saber cómo volver si cambio de idea.
- **Prueba independiente:** con la verificación automática desactivada, iniciar sesión, borrar la cuenta con la contraseña correcta y comprobar que llega a su email el aviso de baja con el enlace de registro; la cuenta ya no existe.
- **RF:** RF-01, RF-02, RF-05, RF-06.

### HU-02 — Enterarme si otro borra mi cuenta (P2)
Como dueño de un email, quiero que me avisen si alguien borra mi cuenta, para cambiar mi contraseña en los demás sitios donde la uso.
- **Prueba independiente:** borrar una cuenta desde una sesión y comprobar que el aviso incluye la línea «Si no has sido tú…».
- **RF:** RF-01, RF-05.

## Requisitos funcionales (EARS, con ID RF-xx)

Los RF de esta spec se numeran desde RF-01 dentro de la funcionalidad 007. Cuando se cita un requisito de otra funcionalidad se indica («RF-29 de la 002»).

### Envío
- **RF-01** — Cuando se borra una cuenta (RF-29 de la 002), el sistema deberá enviar el aviso de baja al email de la cuenta borrada.
- **RF-02** — El sistema deberá enviar el aviso de baja solo después de haber borrado la cuenta: si el borrado falla, no se envía.
- **RF-03** — Si el envío del aviso de baja falla, entonces el sistema deberá mantener la cuenta borrada, responder a `DELETE /me` igual que si se hubiera enviado y registrar un aviso sin el email ni el nombre de la cuenta.
- **RF-04** — Mientras la verificación automática esté activada (RF-38 de la 006), cuando se borra una cuenta, el sistema deberá borrarla sin enviar el aviso de baja.

### Contenido
- **RF-05** — El sistema deberá enviar el aviso de baja en español, desde el remitente configurado (RF-30 de la 006), en HTML y en texto plano con el mismo contenido:
  - Asunto: «Tu cuenta de Kompitu se ha eliminado».
  - Saludo: «Hola, <nombre>.» si la cuenta tenía nombre; si no, «Hola,».
  - «Hemos eliminado tu cuenta de Kompitu y todos sus datos: tareas, avisos, sesiones pomodoro y rachas. No se pueden recuperar.»
  - «Puedes crear una cuenta nueva con este email cuando quieras.», con un botón «Crear una cuenta nueva» que enlaza al registro (RF-06).
  - Nota final: «Si no has sido tú, alguien conocía tu contraseña: cámbiala en los demás sitios donde la uses.»
  - Sin token, sin aviso de caducidad y sin la línea «si no lo has pedido, ignora este email».
- **RF-06** — El sistema deberá construir el enlace de registro con el origen del frontend del entorno (S-02 de la 006): `<origen>/register`.

## Contrato de la API

### Cambios en rutas existentes

`DELETE /me` (RF-29 de la 002): mismo cuerpo, mismas respuestas y mismos errores. La respuesta llega después del intento de envío, que se espera como mucho 5 segundos (RNF-01).

```json
{ "success": true, "status": 200, "message": "Cuenta eliminada con éxito", "data": null }
```

Sin códigos de error nuevos.

## Requisitos no funcionales (RNF-xx, sin tecnología)

- **RNF-01** — RNF-01 de la 001 (p95 < 300 ms) se mantiene en `DELETE /me` sin contar el tiempo del servicio de emails. La API deja de esperar al servicio de emails pasados 5 segundos y aplica RF-03, como en RNF-01 de la 006.
- **RNF-02** — Los registros del fallo de envío no contienen el email, el nombre ni ningún dato de la cuenta borrada.
- **RNF-03** — Los tests automáticos no llaman al servicio de emails: el envío se simula (RNF-05 de la 006).
- **RNF-04** — El aviso de baja cumple el mismo sistema de diseño que los emails de la 006 (RNF-06 de la 006). Los emails de verificación y de recuperación no cambian.

## Casos límite

- Contraseña incorrecta en `DELETE /me` → `WRONG_PASSWORD` como en la 002; ni se borra ni se envía nada (RF-02).
- Servicio de emails caído o lento → la cuenta queda borrada, `200` igual que siempre y aviso en los registros (RF-03, RNF-01). No hay reintento.
- Cuenta sin nombre → saludo «Hola,» (RF-05).
- Nombre con caracteres HTML (`<b>Ana</b>`) → aparece escapado en el HTML, como en la 006.
- Desarrollo con `EMAIL_AUTO_VERIFY=true` (Postman, E2E) → se borra la cuenta y no sale ningún email (RF-04).
- Dos peticiones `DELETE /me` simultáneas de la misma cuenta → solo la petición que borra de verdad la fila de la cuenta envía el aviso; la otra responde `200` como hoy en la 002, sin enviar nada (RF-02). Un solo email por baja (CE-01).
- Crear una cuenta nueva con el mismo email justo después → funciona, como en la 002; el aviso de baja de la anterior puede llegar después del email de verificación de la nueva.

## Fuera de alcance

- Periodo de gracia o deshacer la baja.
- Email de contacto o de soporte en el aviso.
- Reintentar el envío o guardarlo en una bandeja de salida.
- Avisos por email de otras acciones de la cuenta (cambio de contraseña, de nombre, inicio de sesión nuevo).
- La página `/register` del frontend: ya existe en TaskFrontSDD.

## Criterios de éxito (CE-xx)

- **CE-01** — Con la verificación automática desactivada, toda cuenta borrada con éxito genera exactamente un intento de envío del aviso de baja a su email.
- **CE-02** — 0 bajas que fallan o se retrasan más de 5 segundos por culpa del servicio de emails.
- **CE-03** — Los emails de verificación y de recuperación de la 006 salen con el mismo asunto, HTML y texto que antes de esta funcionalidad.

## Supuestos

- **S-01** — Mismo servicio, remitente y dominio que la 006 (S-01 de la 006). Sin variables de entorno nuevas.
- **S-02** — La ruta de registro del frontend es `/register` (`ROUTES.register` en TaskFrontSDD).
- **S-03** — Despliegue: solo la API, sin interruptor ni migraciones.

## Clarificaciones

- **2026-12-24** — ¿Cuándo se envía el aviso? → Después de borrar la cuenta, nunca antes (RF-02). Si el envío falla, la cuenta queda borrada y se registra el fallo (RF-03).
- **2026-12-24** — ¿Se envía en desarrollo? → No: mientras la verificación automática está activada no se envía, igual que el registro no envía la verificación (RF-04). Se descarta enviarlo siempre (rebotes a emails inventados de Postman y los E2E, que dañan la reputación del dominio).
- **2026-12-24** — ¿Qué dice el email? → El texto de RF-05, aprobado por el responsable del proyecto, con un enlace al registro para crear otra cuenta (RF-06). Se descartan un email de contacto y quitar la línea «Si no has sido tú».
- **2026-12-24** — ¿Cómo se construye? → Un adaptador propio para el aviso de baja, con la plantilla de los emails ampliada para recibir el contenido por parámetro y la llamada al servicio de emails compartida en un helper, sin código duplicado. Se descarta ampliar el puerto de la 006 con un tipo sin token. Detalle en `plan.md`.

## Registro de cambios

- **2026-12-24** — Creación a partir de la petición del responsable del proyecto (aviso por email al borrar la cuenta, enviado después del borrado) y de cuatro clarificaciones. Sin marcas `[NEEDS CLARIFICATION]`. Estado → *Clarificada*, pendiente de la aprobación del responsable del proyecto.
- **2026-12-24** — Caso límite de dos `DELETE /me` simultáneos: un solo aviso, el de la petición que borra la fila. Aprobada por el responsable del proyecto. Estado → *Aprobada*.
