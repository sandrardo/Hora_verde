// Hora Verde · canal de Telegram: publica cada día la mejor hora para gastar luz.
// Node 18+, ESM, sin dependencias.
//   node tools/telegram.mjs --preview            imprime el mensaje (sin token ni Telegram)
//   node tools/telegram.mjs --send               publica en TELEGRAM_CHAT_ID con TELEGRAM_BOT_TOKEN
//   node tools/telegram.mjs --send --if-new      solo si es la ventana 20:15–21:14 (Madrid) y mañana ya está publicado
//   --dia=YYYY-MM-DD                             fuerza el día (debe existir en los datos)
// Variables de entorno: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, APP_URL (opcional). El token nunca se escribe en ningún sitio.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { DATA_DIR, fechaMadrid, horaMadrid, sumarDias, descargar, construir } from "./sincronizar.mjs";

const require = createRequire(import.meta.url);
const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..");

// Ventana (hora de Madrid) en la que --if-new publica. Los dos cron de telegram.yml caen con 1 h de diferencia,
// así que solo uno (el que coincide con ~20:30 Madrid según horario de verano/invierno) entra aquí.
export const VENTANA_NUEVO = { desde: 20 * 60 + 15, hasta: 21 * 60 + 14 };

/* ---------------- Utilidades puras ---------------- */
export function escapeHTML(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export function fechaLarga(fecha) {
  const d = new Date(fecha + "T12:00:00Z");
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
}

// Número con coma decimal (sin depender de ICU).
export function num(x, d = 1) {
  return (Math.round(x * 10 ** d) / 10 ** d).toFixed(d).replace(".", ",");
}
const hh = (h) => String(h).padStart(2, "0") + ":00";
const franja = (i, n) => `${hh(i)}–${hh(i + n)}`;

// Ventana de n horas consecutivas (dentro de [desde,24)) con menor ("min") o mayor ("max") suma. Empate: la primera.
export function ventana(vals, n, modo, desde = 0) {
  const n2 = Math.max(1, Math.min(n, vals.length - desde));
  let mejor = -1, mejorS = modo === "min" ? Infinity : -Infinity;
  for (let i = desde; i + n2 <= vals.length; i++) {
    const s = vals.slice(i, i + n2).reduce((a, b) => a + b, 0);
    if (modo === "min" ? s < mejorS : s > mejorS) { mejorS = s; mejor = i; }
  }
  return mejor < 0 ? null : { inicio: mejor, n: n2, media: mejorS / n2 };
}

/* ---------------- Consejos de concienciación ---------------- */
// tipo "co2" necesita la estimación de CO2; si no hay, se salta al siguiente consejo.
export const CONSEJOS = [
  { id: "co2-coche", tipo: "co2" },
  { id: "lavadora", tipo: "texto", texto: "La mayor parte de la energía de una lavadora se va en calentar el agua: un programa en frío o a 30 °C ahorra mucho." },
  { id: "co2-arbol", tipo: "co2" },
  { id: "standby", tipo: "texto", texto: "Los aparatos en espera siguen gastando (orientativo: un 5–10 % de la factura). Una regleta con interruptor lo corta de golpe." },
  { id: "led", tipo: "texto", texto: "Una bombilla LED gasta en torno a un 80 % menos que una incandescente para dar la misma luz." },
  { id: "calefaccion", tipo: "texto", texto: "Cada grado menos en la calefacción ahorra aproximadamente un 7 % de ese consumo." },
];

export function elegirConsejo(fecha) {
  const dia = Math.floor(new Date(fecha + "T00:00:00Z").getTime() / 86400000);
  return CONSEJOS[((dia % CONSEJOS.length) + CONSEJOS.length) % CONSEJOS.length];
}

/* ---------------- Mensaje ---------------- */
// datosDia: {fecha, horas[24] EUR/MWh}. ren: array de 24 % renovable del día, o null.
// opts: {S (módulo sostenibilidad.js), appUrl, desdeHora}. Sin S o sin ren no hay líneas de CO2.
export function construirMensaje(datosDia, ren, opts = {}) {
  const { S = null, appUrl = "", desdeHora = 0 } = opts;
  const horas = datosDia.horas;
  const L = [`🌿 <b>Hora Verde</b> · ${escapeHTML(fechaLarga(datosDia.fecha))}`];
  const bar = ventana(horas, 2, "min", desdeHora);
  const cara = ventana(horas, 3, "max", desdeHora);
  const c = (v) => num(v / 10, 1) + " c€/kWh";
  if (desdeHora > 0) L.push(`<i>Horas que quedan hoy (desde las ${hh(desdeHora)})</i>`);
  if (bar) L.push(`Lo más barato: <b>${franja(bar.inicio, bar.n)}</b> (${c(bar.media)})`);
  if (cara) L.push(`Evita: <b>${franja(cara.inicio, cara.n)}</b> (${c(cara.media)})`);

  let co2 = null; // {limpia, ahorroKg}
  if (S && Array.isArray(ren) && ren.length === 24 && ren.every((x) => typeof x === "number" && isFinite(x))) {
    const g = ren.map((r) => S.intensidadCO2(r));
    if (g.every((x) => typeof x === "number")) {
      const limpia = ventana(g, 2, "min", desdeHora);
      const sucia = ventana(g, 2, "max", desdeHora);
      if (limpia) {
        co2 = { limpia, ahorroKg: sucia ? Math.max(0, (sucia.media - limpia.media) / 1000) : 0 };
        L.push(`Más limpia (estimado): <b>${franja(limpia.inicio, limpia.n)}</b>`);
      }
    }
  }

  // Consejo del día; los de CO2 solo si hay estimación útil, si no se pasa al siguiente.
  const eq = co2 && co2.ahorroKg > 0 && S.equivalenciasReales ? S.equivalenciasReales(co2.ahorroKg) : null;
  let k = CONSEJOS.indexOf(elegirConsejo(datosDia.fecha));
  for (let i = 0; i < CONSEJOS.length; i++, k = (k + 1) % CONSEJOS.length) {
    const t = CONSEJOS[k];
    if (t.tipo === "texto") { L.push(`💡 ${escapeHTML(t.texto)}`); break; }
    if (!eq) continue;
    const g = Math.round(co2.ahorroKg * 1000);
    if (t.id === "co2-coche") {
      L.push(`💡 Mover 1 kWh a la hora más limpia evita ≈ ${num(g, 0)} g de CO₂ (estimado), como ${num(eq.km, 1)} km en coche.`);
    } else {
      const arbol = (eq.items.find((x) => x.id === "arbol") || {}).texto;
      if (!arbol) continue;
      L.push(`💡 Mover 1 kWh a la hora más limpia evita ≈ ${num(g, 0)} g de CO₂ (estimado): ${escapeHTML(arbol)}.`);
    }
    break;
  }
  if (appUrl) L.push(`Abre la app: ${escapeHTML(appUrl)}`);
  return L.join("\n");
}

/* ---------------- Datos ---------------- */
export function elegirDia(dias, hoy, ahoraH, forzado = null) {
  if (forzado) { const d = dias.find((x) => x.fecha === forzado); return d ? { dia: d, desdeHora: 0 } : null; }
  const m = dias.find((x) => x.fecha === sumarDias(hoy, 1));
  if (m) return { dia: m, desdeHora: 0 };
  const h = dias.find((x) => x.fecha === hoy);
  return h ? { dia: h, desdeHora: Math.min(ahoraH, 23) } : null;
}

export async function cargarModelo(dir = DATA_DIR) {
  try {
    const ctx = { window: {} };
    vm.runInNewContext(await readFile(join(dir, "modelo.js"), "utf8"), ctx, { timeout: 2000 });
    return ctx.window.MODELO || null;
  } catch { return null; }
}

async function cargarPrecios(hoy, log) {
  try {
    const { values, actualizadoREE } = await descargar(hoy);
    const datos = construir(values, { hoy, actualizadoREE });
    if (datos.dias.length) return datos;
  } catch (e) { log("Aviso: no se pudo leer REE (" + e.message + "); uso data/precios.json"); }
  return JSON.parse(await readFile(join(DATA_DIR, "precios.json"), "utf8"));
}

/* ---------------- Telegram ---------------- */
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export function faltanVariables(env) {
  return ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"].filter((k) => !String(env[k] || "").trim());
}

export async function enviar(texto, { env = process.env, fetchFn = fetch, intentos = 4, base = 1000, dormirFn = dormir } = {}) {
  const faltan = faltanVariables(env);
  if (faltan.length) throw new Error("Faltan variables de entorno: " + faltan.join(", ") + ". Defínelas (ver docs/telegram.md).");
  const token = env.TELEGRAM_BOT_TOKEN.trim(), chat = env.TELEGRAM_CHAT_ID.trim();
  const limpio = (s) => String(s).split(token).join("***");
  let ultimo = null;
  for (let i = 0; i < intentos; i++) {
    try {
      const res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: chat, text: texto, parse_mode: "HTML", disable_web_page_preview: true }),
        signal: AbortSignal.timeout(20000),
      });
      let j = null;
      try { j = await res.json(); } catch { /* respuesta no JSON */ }
      if (j && j.ok === true) return j;
      const desc = (j && j.description) || "HTTP " + res.status;
      ultimo = new Error("Telegram rechazó el mensaje: " + limpio(desc));
      if (res.status !== 429 && res.status < 500) throw ultimo; // error del cliente: reintentar no sirve
    } catch (e) {
      if (e === ultimo) throw e;
      ultimo = new Error("Error de red al contactar con Telegram: " + limpio(e.message || e));
    }
    if (i < intentos - 1) await dormirFn(base * 2 ** i);
  }
  throw ultimo;
}

export function enVentanaNuevo(ahora = new Date()) {
  const { h, m } = horaMadrid(ahora);
  const t = h * 60 + m;
  return t >= VENTANA_NUEVO.desde && t <= VENTANA_NUEVO.hasta;
}

/* ---------------- Ejecución ---------------- */
export async function generar({ ahora = new Date(), log = console.log, forzado = null, env = process.env } = {}) {
  const hoy = fechaMadrid(ahora);
  const datos = await cargarPrecios(hoy, log);
  const sel = elegirDia(datos.dias, hoy, horaMadrid(ahora).h, forzado);
  if (!sel) throw new Error("No hay precios para el día pedido.");
  const S = require(join(RAIZ, "sostenibilidad.js"));
  let ren = null;
  const modelo = await cargarModelo();
  if (modelo) {
    const r = await S.cargarRenovables({ modelo, ahora });
    ren = sel.dia.fecha === sumarDias(hoy, 1) ? r.manana : sel.dia.fecha === hoy ? r.hoy : null;
  }
  return {
    texto: construirMensaje(sel.dia, ren, { S, appUrl: env.APP_URL || "", desdeHora: sel.desdeHora }),
    manana: sel.dia.fecha === sumarDias(hoy, 1),
  };
}

async function main(argv) {
  const preview = argv.includes("--preview"), send = argv.includes("--send"), ifNew = argv.includes("--if-new");
  const forzado = (argv.find((a) => a.startsWith("--dia=")) || "").slice(6) || null;
  if (!preview && !send) {
    console.error("Uso: node tools/telegram.mjs --preview | --send [--if-new] [--dia=YYYY-MM-DD]");
    return 2;
  }
  try {
    if (send && ifNew && !enVentanaNuevo()) { console.log("--if-new: fuera de la ventana 20:15–21:14 (Madrid); no se publica."); return 0; }
    if (send) { // validar entorno antes de gastar red en REE
      const falta = faltanVariables(process.env);
      if (falta.length) throw new Error("Faltan variables de entorno: " + falta.join(", ") + ". Defínelas (ver docs/telegram.md).");
    }
    const { texto, manana } = await generar({ forzado });
    if (send && ifNew && !manana) { console.log("--if-new: los precios de mañana aún no están publicados; no se publica."); return 0; }
    if (preview) { console.log(texto); return 0; }
    await enviar(texto);
    console.log("Mensaje publicado en Telegram.");
    return 0;
  } catch (e) {
    console.error("Error: " + e.message);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((c) => process.exit(c));
}
