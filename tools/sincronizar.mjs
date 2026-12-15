// Sincroniza el PVPC de Red Eléctrica (REE) y genera data/precios.json + data/precios.js.
// Node 18+, ESM, sin dependencias.  Uso: node tools/sincronizar.mjs
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const API = "https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real";
const AQUI = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = join(AQUI, "..", "data");
const LATIDO_MS = 2 * 3600e3; // reescribe aunque no haya cambios si lo escrito tiene mas de 2 h

/* ---------------- Fechas (siempre Europe/Madrid) ---------------- */
export function fechaMadrid(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
export function horaMadrid(date = new Date()) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  return { h: Number(p.find((x) => x.type === "hour").value), m: Number(p.find((x) => x.type === "minute").value) };
}
export function sumarDias(fecha, n) {
  const d = new Date(fecha + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* ---------------- Funciones puras ---------------- */
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;
const media = (a) => a.reduce((s, x) => s + x, 0) / a.length;

// Niveles por terciles del propio dia: "g" barata, "m" media, "r" cara.
export function niveles(vals) {
  const o = [...vals].sort((a, b) => a - b);
  const bajo = o[Math.floor(vals.length / 3)];
  const alto = o[Math.floor((vals.length * 2) / 3)];
  return vals.map((v) => (v <= bajo ? "g" : v >= alto ? "r" : "m"));
}

// Horas ordenadas de la mas barata a la mas cara (empate: la hora menor primero).
export function ranking(horas) {
  return horas.map((v, hora) => ({ hora, cKwh: r3(v / 10) })).sort((a, b) => a.cKwh - b.cKwh || a.hora - b.hora);
}

// Hora de inicio de la ventana consecutiva de n horas con menor suma (empate: la primera).
export function mejorVentana(vals, n) {
  let best = -1, bestSum = Infinity;
  for (let i = 0; i + n <= vals.length; i++) {
    const s = vals.slice(i, i + n).reduce((a, b) => a + b, 0);
    if (s < bestSum) { bestSum = s; best = i; }
  }
  return best;
}

// Agrupa los valores de REE por fecha de Madrid y descarta los dias que no tienen exactamente 24 horas.
export function agruparDias(values) {
  const por = {};
  for (const v of values || []) {
    if (typeof v?.value !== "number" || typeof v.datetime !== "string") continue;
    const f = v.datetime.slice(0, 10), h = Number(v.datetime.slice(11, 13));
    (por[f] = por[f] || new Map()).set(h, v.value);
  }
  const out = [];
  for (const f of Object.keys(por).sort()) {
    const m = por[f];
    if (m.size !== 24) continue;
    const horas = Array.from({ length: 24 }, (_, h) => m.get(h));
    if (horas.some((x) => x === undefined)) continue;
    out.push({ fecha: f, horas });
  }
  return out;
}

export function construirDia({ fecha, horas }) {
  return {
    fecha,
    horas,
    cKwh: horas.map((v) => r3(v / 10)),
    nivel: niveles(horas),
    media: r2(media(horas)),
    min: Math.min(...horas),
    max: Math.max(...horas),
    ranking: ranking(horas),
    mejoresVentanas: { 2: mejorVentana(horas, 2), 3: mejorVentana(horas, 3), 4: mejorVentana(horas, 4) },
  };
}

export function construirSemana(dias) {
  if (!dias.length) return null;
  const medias = dias.map((d) => media(d.horas));
  const mediaPorHora = Array.from({ length: 24 }, (_, h) => r2(media(dias.map((d) => d.horas[h]))));
  const topHoras = mediaPorHora.map((v, hora) => ({ hora, cKwh: r3(v / 10) })).sort((a, b) => a.cKwh - b.cKwh || a.hora - b.hora).slice(0, 3);
  return {
    mediaSemana: r2(media(medias)),
    diaMasBarato: dias[medias.indexOf(Math.min(...medias))].fecha,
    diaMasCaro: dias[medias.indexOf(Math.max(...medias))].fecha,
    mediaPorHora,
    topHoras,
  };
}

// values: lista cruda de REE. hoy: fecha Madrid "YYYY-MM-DD". Devuelve la estructura completa.
export function construir(values, { hoy, actualizadoREE = null, ahora = new Date() }) {
  const dias = agruparDias(values).map(construirDia);
  return {
    dias,
    semana: construirSemana(dias),
    manana: dias.some((d) => d.fecha === sumarDias(hoy, 1)),
    actualizadoREE,
    sincronizado: ahora.toISOString(),
  };
}

/* ---------------- Red ---------------- */
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchConReintentos(url, { intentos = 4, base = 1000, fetchFn = fetch } = {}) {
  let ultimo;
  for (let i = 0; i < intentos; i++) {
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(20000), headers: { accept: "application/json" } });
      if (res.ok) return await res.json();
      ultimo = new Error("HTTP " + res.status);
      if (res.status >= 400 && res.status < 500 && res.status !== 429) break; // no tiene sentido reintentar
    } catch (e) { ultimo = e; }
    if (i < intentos - 1) await dormir(base * 2 ** i);
  }
  throw ultimo;
}

export async function descargar(hoy = fechaMadrid()) {
  const a = sumarDias(hoy, -6), b = sumarDias(hoy, 1);
  const json = await fetchConReintentos(`${API}?start_date=${a}T00:00&end_date=${b}T23:59&time_trunc=hour`);
  const pvpc = (json.included || []).find((x) => x.type === "PVPC");
  if (!pvpc) throw new Error("La respuesta de REE no incluye PVPC");
  return { values: pvpc.attributes.values, actualizadoREE: pvpc.attributes["last-update"] ?? null };
}

/* ---------------- Ejecucion ---------------- */
async function leerPrevio(dir) {
  try { return JSON.parse(await readFile(join(dir, "precios.json"), "utf8")); } catch { return null; }
}
const sinSync = ({ sincronizado, ...resto }) => JSON.stringify(resto);

export async function sincronizar({ dir = DATA_DIR, log = console.log, ahora = new Date() } = {}) {
  const hoy = fechaMadrid(ahora);
  const previo = await leerPrevio(dir);
  const { values, actualizadoREE } = await descargar(hoy);
  const datos = construir(values, { hoy, actualizadoREE, ahora });
  if (!datos.dias.some((d) => d.fecha === hoy)) throw new Error("REE no devolvio el dia de hoy completo");

  const nuevoManana = datos.manana && !(previo && previo.manana);
  const cambiado = !previo || sinSync(previo) !== sinSync(datos);
  const viejo = !previo || ahora - new Date(previo.sincronizado) > LATIDO_MS;
  let escrito = false;
  if (cambiado || viejo) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "precios.json"), JSON.stringify(datos, null, 1) + "\n");
    await writeFile(join(dir, "precios.js"), "window.PRECIOS = " + JSON.stringify(datos) + ";\n");
    escrito = true;
  }
  const s = datos.semana;
  log(nuevoManana ? "🆕 Los precios de MAÑANA acaban de aparecer." : datos.manana ? "Mañana: ya estaba publicado." : "Mañana: aún no publicado.");
  log(`Días: ${datos.dias.length} (${datos.dias.map((d) => d.fecha.slice(5)).join(", ")}) · mañana: ${datos.manana ? "sí" : "no"} · REE: ${actualizadoREE ?? "?"} · ${escrito ? "archivos escritos" : "sin cambios, no se reescribe"}`);
  if (s) log(`Semana: media ${r2(s.mediaSemana / 10)} c€/kWh · más barato ${s.diaMasBarato} · más caro ${s.diaMasCaro} · horas top ${s.topHoras.map((t) => String(t.hora).padStart(2, "0") + "h").join(", ")}`);
  return { datos, nuevoManana, escrito };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  sincronizar().catch((e) => { console.error("Error al sincronizar:", e.message); process.exit(1); });
}
