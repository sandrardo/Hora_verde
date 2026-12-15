# Subir Hora Verde a GitHub Pages (guía rápida, 5 min)

## Opción rápida: sin instalar nada (desde el navegador)
1. Entra en https://github.com e inicia sesión.
2. Arriba a la derecha: **+ → New repository**.
   - Nombre: `hora-verde` · **Public** · sin README → **Create repository**.
3. En el repositorio vacío pulsa **"uploading an existing file"**.
4. Abre la carpeta `ecotech-grupo2` en el Explorador y selecciona **todo su contenido** (Ctrl+A) **menos** `tmp-shots` y `tmp-shots-web`. Arrástralo a la página.
   - Si no deja arrastrar carpetas, sube primero los archivos sueltos. Después sube, una por una, las carpetas `brand`, `data`, `icons`, `docs` y `tools`.
5. Abajo pulsa **Commit changes** y espera a que termine.
6. Ve a **Settings → Pages** y configura:
   - Source: **Deploy from a branch**
   - Branch: **main**, carpeta **/ (root)** → **Save**.
7. Espera 1–2 minutos y recarga esa página. Aparecerá la dirección:
   `https://TU-USUARIO.github.io/hora-verde/`

## Direcciones
- Web: `https://TU-USUARIO.github.io/hora-verde/`
- App (para el móvil, instalable): `https://TU-USUARIO.github.io/hora-verde/app.html`
  - En el móvil: abre el enlace y en el menú elige **Añadir a pantalla de inicio**.

## Opción con Git (si lo tienes instalado)
```bash
cd ecotech-grupo2
git init -b main
git add .
git commit -m "Hora Verde: web y app"
git remote add origin https://github.com/TU-USUARIO/hora-verde.git
git push -u origin main
```
Después, haz el paso 6 de arriba (Settings → Pages).

## Después (opcional)
- **Precios automáticos cada 15 min y bot de Telegram:** dependen de la carpeta oculta `.github/workflows`. Al arrastrar archivos desde el navegador no se sube, así que usa la opción con Git. El bot necesita además su token y el canal, según `docs/telegram.md`.
- **Sin esos automatismos, la web y la app funcionan igual:** consultan a Red Eléctrica en directo al abrirse.
