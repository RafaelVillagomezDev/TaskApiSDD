# Quickstart: Aviso por email al darse de baja — guía de pruebas manuales

Guía para probar a mano la funcionalidad 007. Todo el servidor corre en Docker (AGENTS.md); en tu máquina solo se usan `curl`, `sed` y `bash`.

Las pruebas QS-01 y QS-03 envían emails de verdad con Resend. Usa **tu propio buzón** con un alias distinto por prueba (por ejemplo `nombre+qs701@gmail.com`), porque cada prueba registra y borra una cuenta nueva.

## Preparación

- `.env.dev` con `RESEND_API_KEY`, `EMAIL_FROM` y `EMAIL_AUTO_VERIFY=true`, como en la 006 (AGENTS.md §3). La 007 no añade variables.
- La API de desarrollo (`localhost:3000`) no envía el aviso, porque `EMAIL_AUTO_VERIFY=true` (RF-04). Para probarlo, se arranca una segunda API en el puerto 3002 con `EMAIL_AUTO_VERIFY=false`, con la misma función `temp_api` de la guía de la 006.

Pega esto en tu terminal (zsh o bash):

```bash
DUMMY=XXXX.DUMMY.TOKEN.XXXX
PASS='correct horse battery'
csrf_of() { sed -E 's/.*"csrfToken":"([^"]+)".*/\1/'; }
# post <api> <ruta> <cuerpo JSON>: pide un token CSRF previo y envía la petición
post() { local p; p=$(curl -s "$1/auth/csrf" | csrf_of); curl -s -w ' → %{http_code}\n' -X POST "$1$2" -H "Content-Type: application/json" -H "X-CSRF-Token: $p" -d "$3"; }
register() { post "$1" /auth/register "{\"email\":\"$2\",\"password\":\"$PASS\",\"name\":\"Ana\",\"turnstileToken\":\"$DUMMY\"}"; }
# delete_me <api> <email>: inicia sesión y borra la cuenta con su contraseña
delete_me() {
  local p csrf
  p=$(curl -s "$1/auth/csrf" | csrf_of)
  csrf=$(curl -s -c /tmp/qs007-cookies -X POST "$1/auth/login" -H "Content-Type: application/json" -H "X-CSRF-Token: $p" \
    -d "{\"email\":\"$2\",\"password\":\"$PASS\",\"turnstileToken\":\"$DUMMY\"}" | csrf_of)
  curl -s -w ' → %{http_code}\n' -b /tmp/qs007-cookies -X DELETE "$1/me" -H "Content-Type: application/json" \
    -H "X-CSRF-Token: $csrf" -d "{\"password\":\"$PASS\"}"
}
# temp_api <nombre> [-e VARIABLE=valor …]: la misma función que en las guías de la 005 y la 006, en el puerto 3002
temp_api() {
  local name=$1; shift
  docker compose -f docker-compose.dev.yml run -d --rm --name "$name" -p 3002:3000 "$@" api \
    sh -c "pnpm prisma generate >/dev/null 2>&1 && pnpm exec vite-node src/server.main.ts" >/dev/null 2>&1
  for _ in $(seq 1 40); do curl -s -o /dev/null localhost:3002/auth/csrf && return; sleep 1; done; echo "no arrancó"
}
temp_api qs007 -e EMAIL_AUTO_VERIFY=false
```

Al terminar todas las pruebas: `docker stop qs007 && rm -f /tmp/qs007-*`.

## QS-01 — Llega el aviso tras borrar la cuenta (HU-01, HU-02, RF-01, RF-02, RF-05, RF-06)

```bash
EMAIL='nombre+qs701@gmail.com'   # tu buzón con un alias nuevo
register localhost:3002 "$EMAIL"
TOKEN=…   # el texto tras #token= del enlace de «Confirma tu email en Kompitu»
post localhost:3002 /auth/verify-email "{\"token\":\"$TOKEN\"}"
delete_me localhost:3002 "$EMAIL"
```
→ El borrado responde `{"success":true,"status":200,"message":"Cuenta eliminada con éxito","data":null} → 200`. Llega «Tu cuenta de Kompitu se ha eliminado» desde `no-reply@mail.yandrydev.cloud`, con:
- «Hola, Ana.» y el párrafo de que se han eliminado la cuenta y todos sus datos, que no se pueden recuperar.
- «Puedes crear una cuenta nueva con este email cuando quieras.» y el botón «Crear una cuenta nueva», que abre `http://localhost:5173/register`.
- La nota «Si no has sido tú, alguien conocía tu contraseña: cámbiala en los demás sitios donde la uses.».
- Ni «Caduca en 10 minutos» ni «ignora este email».

Repetir `delete_me localhost:3002 "$EMAIL"` → el login falla y el borrado responde `401`. No llega un segundo aviso.

## QS-02 — En desarrollo no se envía (RF-04)

```bash
EMAIL='nombre+qs702@gmail.com'
register localhost:3000 "$EMAIL"
delete_me localhost:3000 "$EMAIL"
```
→ `200` «Cuenta eliminada con éxito» y **no llega ningún email**: la API de desarrollo tiene `EMAIL_AUTO_VERIFY=true`.

## QS-03 — Resend caído: la cuenta se borra igual (RF-03, RNF-02)

```bash
docker stop qs007
temp_api qs007 -e EMAIL_AUTO_VERIFY=false -e RESEND_API_KEY=re_clave_invalida
EMAIL='nombre+qs703@gmail.com'
register localhost:3002 "$EMAIL"    # con la clave inválida no llega la verificación: la cuenta se verifica a mano
docker compose -f docker-compose.dev.yml exec db sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"UPDATE users SET email_verified_at = now() WHERE email = '$EMAIL'\""
delete_me localhost:3002 "$EMAIL"
docker logs qs007 2>&1 | grep ACCOUNT_DELETED_EMAIL_FAILED
```
→ `200` «Cuenta eliminada con éxito» y en el log `{"event":"ACCOUNT_DELETED_EMAIL_FAILED"}`, **sin el email ni el nombre**. Vuelve a la API temporal buena: `docker stop qs007 && temp_api qs007 -e EMAIL_AUTO_VERIFY=false`.

## QS-04 — El aviso en Gmail y Apple Mail, en modo claro y oscuro (RNF-04)

Abre el aviso de QS-01 en Gmail web (tema claro y oscuro) y en Apple Mail (sistema en modo claro y oscuro). Comprueba que se ve como los emails de la 006: la marca «Kompitu», la tarjeta centrada, el botón verde azulado y su enlace de respaldo. En Apple Mail en modo oscuro, el fondo casi negro con el texto claro. Gmail aplica su propia inversión de colores (R-5 del plan de la 006): basta con que se lea bien.

## QS-R — Producción

Solo se despliega la API (S-03): sin migraciones ni variables nuevas. `EMAIL_AUTO_VERIFY=false` en producción, como exige la 006 (RF-40 de la 006).

1. Desde `https://kompitu.yandrydev.cloud`, registra una cuenta con un buzón real, verifícala e inicia sesión.
2. Borra la cuenta desde la pantalla de la cuenta.
3. Llega «Tu cuenta de Kompitu se ha eliminado» desde `no-reply@mail.yandrydev.cloud`, y el botón abre `https://kompitu.yandrydev.cloud/register`.

Si no llega, la baja se ha hecho igualmente: el log de la API muestra `{"event":"ACCOUNT_DELETED_EMAIL_FAILED"}`. Revisa la clave y el dominio en el panel de Resend.
