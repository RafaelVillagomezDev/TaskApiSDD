# Quickstart: Verificación del email y recuperación de la contraseña — guía de pruebas manuales

Guía para probar a mano la funcionalidad 006. Los *checkpoints* de `tasks.md` citan estos pasos (QS-01…). Todo el servidor corre en Docker (AGENTS.md); en tu máquina solo se usan `curl`, `sed` y `bash`.

Las pruebas envían emails de verdad con Resend. Usa **tu propio buzón** con un alias distinto por prueba (por ejemplo `nombre+qs01@gmail.com`; Gmail y la mayoría de proveedores entregan los alias `+…` en el mismo buzón), porque cada prueba necesita una cuenta nueva. `delivered@resend.dev` también acepta los envíos, pero el email solo se ve en el panel de Resend.

> **Con Postman:** `sdd/006-email-verification-password-reset/email-verification-password-reset.postman-collection.json` prueba las cuatro rutas sin enviar ningún email (con `EMAIL_AUTO_VERIFY=true` y emails sin cuenta, R-1 del plan): respuestas idénticas, enlaces inventados, validación, precedencia y `PATCH /me/password`, que cierra la sesión. Los enlaces de verdad se prueban aquí.

## Preparación

- `.env.dev` con las tres variables (AGENTS.md §3), sin guiones ni espacios antes de la clave:
  ```
  RESEND_API_KEY=<clave de Resend de desarrollo>
  EMAIL_FROM=Kompitu <no-reply@mail.yandrydev.cloud>
  EMAIL_AUTO_VERIFY=true
  ```
  Tras cambiar `.env.dev`, recrea el contenedor para que lo lea: `docker compose -f docker-compose.dev.yml up -d api` (`restart` no vuelve a leer `env_file`).
- Migración de la 006 aplicada (`docker compose -f docker-compose.dev.yml exec api pnpm prisma migrate deploy`) y la API reiniciada después (`docker compose -f docker-compose.dev.yml restart api`).

La API de desarrollo crea las cuentas ya verificadas (`EMAIL_AUTO_VERIFY=true`). Para probar la verificación, se arranca una segunda API en el puerto 3002 con `EMAIL_AUTO_VERIFY=false`, que sobrescribe la variable solo en su contenedor y usa la misma base de datos. Pega esto en tu terminal (zsh o bash):

```bash
DUMMY=XXXX.DUMMY.TOKEN.XXXX
API=localhost:3002
PASS='correct horse battery'
csrf_of() { sed -E 's/.*"csrfToken":"([^"]+)".*/\1/'; }
# post <ruta> <cuerpo JSON>: pide un token CSRF previo y envía la petición; muestra Retry-After si llega
post() { local p; p=$(curl -s "$API/auth/csrf" | csrf_of); curl -s -i -w ' → %{http_code}\n' -X POST "$API$1" -H "Content-Type: application/json" -H "X-CSRF-Token: $p" -d "$2" | grep -iE '^retry-after|^\{'; }
register() { post /auth/register "{\"email\":\"$1\",\"password\":\"$PASS\",\"name\":\"Ana\",\"turnstileToken\":\"$DUMMY\"}"; }
login() { post /auth/login "{\"email\":\"$1\",\"password\":\"${2:-$PASS}\",\"turnstileToken\":\"$DUMMY\"}"; }
# device <nombre> <email> [contraseña]: inicia sesión como un dispositivo, con sus cookies en /tmp/qs006-<nombre>
device() { local p; p=$(curl -s "$API/auth/csrf" | csrf_of); curl -s -c "/tmp/qs006-$1" -X POST "$API/auth/login" -H "Content-Type: application/json" -H "X-CSRF-Token: $p" -d "{\"email\":\"$2\",\"password\":\"${3:-$PASS}\",\"turnstileToken\":\"$DUMMY\"}" | csrf_of > "/tmp/qs006-$1.csrf"; echo "sesión $1 abierta"; }
me() { curl -s -w ' → %{http_code}\n' -b "/tmp/qs006-$1" "$API/me"; }

# temp_api <nombre> [-e VARIABLE=valor …]: la misma función que en la guía de la 005, en el puerto 3002
temp_api() {
  local name=$1; shift
  docker compose -f docker-compose.dev.yml run -d --rm --name "$name" -p 3002:3000 "$@" api \
    sh -c "pnpm prisma generate >/dev/null 2>&1 && pnpm exec vite-node src/server.main.ts" >/dev/null 2>&1
  for _ in $(seq 1 40); do curl -s -o /dev/null localhost:3002/auth/csrf && return; sleep 1; done; echo "no arrancó"
}
temp_api qs006 -e EMAIL_AUTO_VERIFY=false
```

Cada email trae un botón que abre `http://localhost:5173/verify-email#token=…` o `…/reset-password#token=…`. Para estas pruebas no hace falta el frontend: copia el enlace del botón (o el que aparece debajo, en texto) y quédate con lo que va tras `#token=`. En los comandos, `TOKEN=…` es ese texto.

Al terminar todas las pruebas: `docker stop qs006 && rm -f /tmp/qs006-*`.

## QS-01 — Verificar el email al registrarse (HU-01, RF-01 a RF-08)

```bash
EMAIL='nombre+qs01@gmail.com'   # tu buzón con un alias nuevo
register "$EMAIL"
login "$EMAIL"
```
→ `201` «Cuenta creada con éxito» y llega «Confirma tu email en Kompitu» desde `no-reply@mail.yandrydev.cloud`, con el diseño de Kompitu, el botón «Verificar email», el aviso «Caduca en 10 minutos» y el enlace de respaldo. El login → `403 EMAIL_NOT_VERIFIED` «Tienes que verificar tu email antes de iniciar sesión: revisa tu correo o pide otro enlace.».

```bash
TOKEN=…   # el texto tras #token= del enlace
post /auth/verify-email "{\"token\":\"$TOKEN\"}"
post /auth/verify-email "{\"token\":\"$TOKEN\"}"
login "$EMAIL"
```
→ `200` «Email verificado: ya puedes iniciar sesión»; el segundo intento, `400 INVALID_EMAIL_TOKEN` «El enlace no es válido o ha caducado: pide uno nuevo.» (un solo uso); el login, `200`.

## QS-02 — Sin verificar, el login cuenta como fallo; verificar no desbloquea (RF-09, RF-35 a RF-37)

```bash
EMAIL='nombre+qs02@gmail.com'
register "$EMAIL"
for i in 1 2 3 4 5 6; do login "$EMAIL"; done
```
→ cinco `403 EMAIL_NOT_VERIFIED` y el sexto `429 TOO_MANY_ATTEMPTS` «Demasiados intentos fallidos: podrás volver a intentarlo en 15 minutos.», con la cabecera `Retry-After: 900` (o un poco menos).

```bash
TOKEN=…   # el del email de QS-02
post /auth/verify-email "{\"token\":\"$TOKEN\"}"
login "$EMAIL"
```
→ `200` al verificar, pero el login sigue en `429`, con menos minutos: verificar no desbloquea (RF-35). Pasados los 15 minutos, `200`.

## QS-03 — Pedir otro enlace de verificación (HU-02, RF-10 a RF-13, RF-24, RF-25)

```bash
EMAIL='nombre+qs03@gmail.com'
register "$EMAIL"
sleep 60   # el límite es de 1 email por minuto y cuenta
post /auth/resend-verification "{\"email\":\"$EMAIL\",\"turnstileToken\":\"$DUMMY\"}"
post /auth/resend-verification "{\"email\":\"$EMAIL\",\"turnstileToken\":\"$DUMMY\"}"
post /auth/resend-verification "{\"email\":\"nadie-$RANDOM@example.com\",\"turnstileToken\":\"$DUMMY\"}"
```
→ las tres, `200` «Si el email pertenece a una cuenta pendiente de verificar, recibirás un enlace en unos minutos», idénticas. Solo llega **un** email nuevo: la segunda petición cae dentro del minuto y la tercera no tiene cuenta.

Con el token del **primer** email → `400 INVALID_EMAIL_TOKEN` (el nuevo lo sustituye); con el del segundo → `200`.

## QS-04 — Recuperar la contraseña olvidada en dos dispositivos (HU-03, RF-14 a RF-20)

Con la cuenta verificada de QS-01:

```bash
EMAIL='nombre+qs01@gmail.com'
device portatil "$EMAIL"
device movil "$EMAIL"
post /auth/forgot-password "{\"email\":\"$EMAIL\",\"turnstileToken\":\"$DUMMY\"}"
post /auth/forgot-password "{\"email\":\"nadie-$RANDOM@example.com\",\"turnstileToken\":\"$DUMMY\"}"
```
→ las dos, `200` «Si el email pertenece a una cuenta, recibirás un enlace para restablecer la contraseña en unos minutos», idénticas. Llega «Restablece tu contraseña de Kompitu», con el botón «Cambiar contraseña» y la línea «Al cambiarla se cerrarán todas tus sesiones.».

```bash
TOKEN=…   # el texto tras #token= del enlace
NEW='otra frase bastante larga'
post /auth/reset-password "{\"token\":\"$TOKEN\",\"newPassword\":\"$NEW\"}"
me portatil; me movil
post /auth/reset-password "{\"token\":\"$TOKEN\",\"newPassword\":\"una tercera frase larga\"}"
login "$EMAIL"; login "$EMAIL" "$NEW"
```
→ `200` «Contraseña restablecida: inicia sesión con la nueva»; las dos sesiones, `401 INVALID_TOKEN`; el enlace reutilizado, `400 INVALID_EMAIL_TOKEN`; el login con la anterior, `401 INVALID_CREDENTIALS`, y con la nueva, `200`.

Si el email estaba bloqueado (por ejemplo, la cuenta de QS-02 antes de los 15 minutos), restablecer la contraseña lo desbloquea (RF-19).

## QS-05 — Cambiar la contraseña cierra todas las sesiones, también la propia (HU-04, RF-21, RF-22)

Con la cuenta de QS-04 y su contraseña nueva:

```bash
device portatil "$EMAIL" "$NEW"
device movil "$EMAIL" "$NEW"
curl -s -i -b /tmp/qs006-portatil -X PATCH "$API/me/password" -H "Content-Type: application/json" \
  -H "X-CSRF-Token: $(cat /tmp/qs006-portatil.csrf)" -d "{\"currentPassword\":\"$NEW\",\"newPassword\":\"$PASS\"}" | grep -iE '^HTTP|^set-cookie|^\{'
me portatil; me movil
```
→ `200` «Contraseña cambiada con éxito» con dos `Set-Cookie` que borran `access_token` y `refresh_token` (`Expires=Thu, 01 Jan 1970`); después, las dos sesiones → `401 INVALID_TOKEN`. Con la contraseña actual errónea, `403 WRONG_PASSWORD` y las sesiones siguen abiertas.

En el navegador (cuando el frontend lo tenga): cambiar la contraseña en Chrome cierra también la sesión abierta en Firefox y lleva a ambos al login.

## QS-06 — El email en Gmail y Apple Mail, en modo claro y oscuro (RF-31, RNF-06)

Abre los emails de QS-01 y QS-04 en:
- **Gmail web**, con el tema claro y el oscuro.
- **Apple Mail** (macOS o iOS), con el sistema en modo claro y en modo oscuro.

Comprueba:
- La marca «Kompitu», la tarjeta centrada de unos 512 px y el botón verde azulado de 48 px, que abre el enlace.
- El badge «Caduca en 10 minutos» y el enlace de respaldo, que se puede copiar.
- En móvil, que nada se sale de la pantalla.
- En Apple Mail en modo oscuro, el fondo casi negro con el texto claro y el botón verde agua con texto oscuro.

Gmail ignora el modo oscuro del email y aplica su propia inversión de colores (R-5 del plan): basta con que se lea bien. El texto plano (en Gmail: ⋮ → «Mostrar original») repite el contenido con el enlace completo.

## QS-R — Producción

Con la clave real de Resend **solo en `.env.prod` y en la pestaña *Environment* de Dokploy** (nunca en el chat, el repositorio ni los registros), y en el orden de S-03:

1. El frontend con las páginas `/verify-email` y `/reset-password` (leen el token del fragmento, lo quitan de la URL y lo envían en el cuerpo), los formularios de reenvío y recuperación, y el manejo de `EMAIL_NOT_VERIFIED`, **ya desplegado** en `https://kompitu.yandrydev.cloud`. Si la API se despliega antes, los registros nuevos no se pueden verificar (R-6).
2. Variables de producción: `RESEND_API_KEY=<clave de producción>`, `EMAIL_FROM=Kompitu <no-reply@mail.yandrydev.cloud>` y **`EMAIL_AUTO_VERIFY=false`**. Comprueba que producción rechaza una configuración insegura: con `EMAIL_AUTO_VERIFY=true` o un remitente de `resend.dev`, la API no arranca y el log nombra la variable, nunca su valor (RF-34, RF-40). Vuelve a los valores buenos.
3. `docker compose -f docker-compose.prod.yml run --rm migrate` (en Dokploy, el servicio `migrate` lo hace en cada despliegue): crea `email_tokens` y marca como verificadas **todas** las cuentas existentes (RF-02, CE-05). Las cuentas de antes siguen entrando sin hacer nada.
4. Registro con un buzón real desde el frontend → llega el email desde `no-reply@mail.yandrydev.cloud` con enlaces a `https://kompitu.yandrydev.cloud/verify-email#token=…`; el enlace verifica y el login entra.
5. Recuperación desde el frontend con dos navegadores con sesión abierta → al restablecer, los dos vuelven al login.

Si algo falla en el envío, el registro responde `201` con «Cuenta creada, pero no hemos podido enviarte el email de verificación: pide otro enlace» y el log de la API muestra `{"event":"EMAIL_DELIVERY_FAILED","purpose":"verify_email"}`, sin el email ni el token. Revisa la clave y el dominio en el panel de Resend.
