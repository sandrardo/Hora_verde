# EcoTech Grupo 2 · web de la luz barata y verde

Web estática (`index.html`, `app.js`, `style.css`, sin build) que avisa de las horas más baratas de la luz con datos reales de Red Eléctrica (REE). Se abre con doble clic (`file://`) o publicada en GitHub Pages.

## Cómo funciona

```
 REE (apidatos.ree.es, PVPC por hora)
        │  cada 15 min (GitHub Actions) o 5/2/15 min (vigilar.mjs local)
        ▼
 tools/sincronizar.mjs ──► ordena y deriva: 24 h por día, c€/kWh, niveles (terciles),
        │                   ranking, mejores ventanas de 2/3/4 h, resumen semanal
        ▼
 data/precios.json  +  data/precios.js (window.PRECIOS)
        │  (commit solo si cambia)
        ▼
 index.html carga data/precios.js ► app.js pinta al instante con lo sincronizado
        │                           y a la vez consulta la API de REE en directo
        ▼                           (gana la fuente con más días / last-update más nuevo)
 Pantalla: "Sincronizado HH:MM · REE HH:MM"
```

Si `window.PRECIOS` no existe, o tiene más de 3 h estando online, la web usa la API de REE directamente sin avisar. Si no hay conexión, usa lo sincronizado aunque sea viejo.

## Uso

Requiere Node 18+ (sin dependencias).

```
node tools/sincronizar.mjs        # una sincronización: escribe data/precios.json y data/precios.js
node tools/vigilar.mjs            # bucle local, Ctrl+C para parar
node --test tools/sincronizar.test.mjs
```

- Descarga de hace 6 días a mañana (fechas de Madrid). Un día solo cuenta con 24 valores; si mañana aún no está, simplemente falta (no es un error). Reintenta con espera creciente.
- Imprime si «mañana» acaba de aparecer respecto al `precios.json` anterior.
- Para no llenar el historial de commits, solo reescribe los archivos si cambian los datos o si lo escrito tiene más de 2 h (latido, para que la web no lo vea como viejo).
- `vigilar.mjs`: cada 5 min; entre 20:00 y 23:30 (Madrid) cada 2 min hasta que aparece mañana; con mañana presente, cada 15 min. Una línea de log por ejecución.

## Publicar en GitHub Pages + Actions

1. Sube esta carpeta a un repositorio. Si la carpeta **es** el repositorio, `.github/workflows/sincronizar.yml` ya está en la raíz, que es donde GitHub lo lee. Si es una subcarpeta de otro repo, copia el workflow a `<raíz>/.github/workflows/` y ajusta rutas (`working-directory`, `git add`).
2. En *Settings → Pages* elige *Deploy from a branch* y la rama/carpeta que sirve `index.html`.
3. En *Settings → Actions → General → Workflow permissions* da permiso de escritura (el workflow declara `contents: write`).
4. El workflow corre cada 15 min y con *Run workflow* manual; hace commit de `data/precios.*` como `github-actions[bot]` solo si hay cambios.

## Límites honestos

- El precio PVPC es fijo para cada hora del día: **no cambia durante el día**. Lo que cambia es que a ~20:15 REE publica el día siguiente. Sincronizar más a menudo no da precios nuevos.
- REE publica con unos minutos de retraso, y el cron de GitHub Actions puede retrasarse más (no está garantizado al minuto). La web también consulta REE en directo para compensarlo.
- Los días con cambio de hora (23 o 25 valores) se descartan por no tener 24 horas.
- Los niveles barata/media/cara son terciles de cada día: son relativos a ese día, no un umbral en euros.
- Los datos de renovables siguen siendo una estimación propia (ver la web).

## Versión móvil (PWA) y exportación

`app.html` es una versión pensada para el móvil (390×844, funciona de 320 a 480 px): barra inferior con Hoy, Semana, Aparatos, Comunidad y Avisos. Usa los mismos datos que la web de escritorio (`window.PRECIOS` de `data/precios.js` y la API de REE en directo). La web de escritorio (`index.html`) tiene un botón «Abrir versión móvil».

Archivos: `app.html`, `movil.css`, `movil.js`, `core.js` (lógica pura, también usada en los tests), `manifest.webmanifest`, `sw.js` (service worker) e `icons/`.

```
node --test tools/core.test.mjs      # tests de la lógica (core.js)
node tools/generar-iconos.mjs        # regenera icons/*.png (sin dependencias)
```

Vistas directas por URL: `app.html#hoy`, `#semana`, `#aparatos`, `#comunidad`, `#avisos`.

### Probar en local por http

El service worker y la instalación **solo funcionan por http(s) o `localhost`** (con `file://` la app funciona, pero sin instalación ni modo sin conexión):

```
npx serve .                    # o bien
python -m http.server 8080     # y abre http://localhost:8080/app.html
```

### Instalar

- **Android (Chrome/Edge):** al abrir la app aparece el botón «Instalar» (o menú ⋮ → *Instalar aplicación*).
- **iPhone/iPad (Safari):** *Compartir → Añadir a pantalla de inicio*.
- **Escritorio (Chrome/Edge):** icono de instalar en la barra de direcciones.

Cuando se cambie cualquier archivo del shell, sube `VERSION` en `sw.js` para que los móviles actualicen su caché.

### Exportar más adelante (Capacitor) — NO ejecutado aquí

Estos pasos son una guía y no se han ejecutado en este repositorio:

```
npm init -y
npm i @capacitor/core @capacitor/cli
npx cap init "Horas verdes" es.ecotech.horasverdes --web-dir .
# en capacitor.config.json: "webDir": "." (esta carpeta) y, como Capacitor copia todo el webDir,
# conviene mover la web a una subcarpeta (p. ej. www/) o excluir node_modules, tools/ y .github/
npm i @capacitor/android @capacitor/ios
npx cap add android
npx cap add ios
npx cap sync
npx cap open android   # o ios
```

Qué cambia al llevarla a tiendas:

- **Punto de entrada:** Capacitor abre `index.html` de `webDir`; hay que copiar/renombrar `app.html` a `index.html` en la carpeta empaquetada (o ajustar `server.url`/`webDir`).
- **Service worker y manifest:** dentro de la app nativa no hacen falta (los assets van empaquetados); el registro ya se omite si no es http(s).
- **Datos:** `data/precios.js` quedaría congelado en el paquete. La app seguirá consultando la API de REE en directo (CORS abierto); otra opción es apuntar a la URL publicada (GitHub Pages) del `precios.json`.
- **Avisos:** las notificaciones locales de la web solo funcionan con la app abierta. En nativo se usaría `@capacitor/local-notifications` y, para avisos con la app cerrada, el paso de ntfy/push que queda pendiente.
- **Tiendas:** iconos y splash propios (`@capacitor/assets`), política de privacidad, cuentas de desarrollador (Google Play y Apple Developer, esta última de pago anual), firma de la app y revisión de las tiendas.
