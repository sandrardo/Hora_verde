// Hora Verde - service worker. Sube VERSION al cambiar cualquier archivo del "app shell".
const VERSION = "v15";
const CACHE = "ecotech-shell-" + VERSION;
const CACHE_DATOS = "ecotech-datos-" + VERSION;
const SHELL = [
  "./app.html", "./movil.css", "./movil.js", "./core.js", "./sostenibilidad.js", "./data/modelo.js", "./manifest.webmanifest",
  "./brand/logo-mark.svg", "./brand/logo.svg",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png",
];
const PRECIOS = "data/precios.js";
const DATOS = [PRECIOS, "data/modelo.js"]; // se sirven con stale-while-revalidate (el modelo se reentrena)
const API_HOST = "apidatos.ree.es";

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL);
    for (const f of DATOS) { try { await (await caches.open(CACHE_DATOS)).add(f); } catch (err) { /* opcional */ } }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keep = [CACHE, CACHE_DATOS];
    for (const k of await caches.keys()) if (k.startsWith("ecotech-") && !keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Red primero para la app: con conexion siempre se ve la ultima version; sin conexion, la copia guardada.
async function shellNetworkFirst(req) {
  const c = await caches.open(CACHE);
  try {
    const res = await fetch(req, { cache: "no-cache" });
    if (res && res.ok) c.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

async function staleWhileRevalidate(req) {
  const c = await caches.open(CACHE_DATOS);
  const hit = await c.match(req, { ignoreSearch: true });
  const red = fetch(req).then((res) => { if (res && res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await red) || Response.error();
}

async function networkFirst(req) {
  const c = await caches.open(CACHE_DATOS);
  try {
    const res = await fetch(req);
    if (res && res.ok) c.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await c.match(req);
    if (!hit) throw err;
    // Se marca para que la app sepa que NO es una respuesta en directo.
    const h = new Headers(hit.headers);
    h.set("x-eco-cache", "1");
    return new Response(await hit.blob(), { status: hit.status, statusText: hit.statusText, headers: h });
  }
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname === API_HOST) { e.respondWith(networkFirst(req)); return; }
  if (url.origin !== self.location.origin) return;
  if (DATOS.some((f) => url.pathname.endsWith("/" + f))) { e.respondWith(staleWhileRevalidate(req)); return; }
  const base = self.registration.scope;
  if (SHELL.some((p) => new URL(p, base).href === url.href.split("?")[0].split("#")[0])) e.respondWith(shellNetworkFirst(req));
});
