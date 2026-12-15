import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { construirMensaje, elegirConsejo, escapeHTML, enviar, enVentanaNuevo, elegirDia, fechaLarga, CONSEJOS } from "./telegram.mjs";
const require = createRequire(import.meta.url);
const S = require("../sostenibilidad.js");

// Dia falso: barato (100 EUR/MWh) 14-16h, caro (400) 19-22h, resto 200.
const horas = Array.from({ length: 24 }, (_, h) => (h === 14 || h === 15 ? 100 : h >= 19 && h <= 21 ? 400 : 200));
const dia = { fecha: "2026-12-16", horas }; // miércoles
// Renovables: 80 % entre 12-14h, 10 % el resto.
const ren = Array.from({ length: 24 }, (_, h) => (h === 12 || h === 13 ? 80 : 10));
// Una fecha por cada consejo (dias consecutivos desde una base cuyo indice es conocido).
const fechas = Array.from({ length: CONSEJOS.length }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10));

test("mensaje: contiene la franja mas barata y la mas cara con formato espanol", () => {
  const m = construirMensaje(dia, ren, { S });
  assert.match(m, /Hora Verde<\/b> · miércoles 16 dic/);
  assert.match(m, /Lo más barato: <b>14:00–16:00<\/b> \(10,0 c€\/kWh\)/);
  assert.match(m, /Evita: <b>19:00–22:00<\/b> \(40,0 c€\/kWh\)/);
  assert.doesNotMatch(m, /\d\.\d c€/); // nunca punto decimal
});

test("mensaje: linea de hora mas limpia marcada como estimado", () => {
  const m = construirMensaje(dia, ren, { S });
  assert.match(m, /Más limpia \(estimado\): <b>12:00–14:00<\/b>/);
});

test("mensaje: sin ren se omiten todas las lineas de CO2 (para cualquier fecha)", () => {
  for (const f of fechas) {
    const m = construirMensaje({ ...dia, fecha: f }, null, { S });
    assert.doesNotMatch(m, /CO₂|limpia|estimado/, f);
    assert.match(m, /💡/, "sigue habiendo un consejo no CO2");
    assert.match(m, /Lo más barato/);
  }
});

test("mensaje: con ren, el consejo CO2 usa gramos y km con coma", () => {
  const f = fechas.find((x) => elegirConsejo(x).id === "co2-coche");
  const m = construirMensaje({ ...dia, fecha: f }, ren, { S });
  assert.match(m, /evita ≈ \d+ g de CO₂ \(estimado\), como \d+,\d km en coche/);
});

test("mensaje: escapa HTML en la URL de la app y la incluye", () => {
  const m = construirMensaje(dia, null, { S, appUrl: "https://x.es/a?b=1&c=<2>" });
  assert.match(m, /Abre la app: https:\/\/x\.es\/a\?b=1&amp;c=&lt;2&gt;$/);
  assert.equal(escapeHTML("<b>&</b>"), "&lt;b&gt;&amp;&lt;/b&gt;");
  assert.doesNotMatch(construirMensaje(dia, null, { S }), /Abre la app/);
});

test("mensaje: dia actual solo considera las horas que quedan", () => {
  const m = construirMensaje(dia, null, { S, desdeHora: 16 });
  assert.match(m, /desde las 16:00/);
  assert.doesNotMatch(m, /14:00–16:00/);
});

test("consejos: rotacion determinista por fecha y recorre todos", () => {
  assert.equal(elegirConsejo("2026-12-16").id, elegirConsejo("2026-12-16").id);
  assert.equal(new Set(fechas.map((f) => elegirConsejo(f).id)).size, CONSEJOS.length);
  assert.notEqual(elegirConsejo("2026-12-16").id, elegirConsejo("2026-12-17").id);
});

test("fecha larga en espanol y ventana --if-new en hora de Madrid", () => {
  assert.equal(fechaLarga("2026-12-16"), "miércoles 16 dic");
  assert.equal(enVentanaNuevo(new Date("2026-12-15T19:30:00Z")), true); // 20:30 CET
  assert.equal(enVentanaNuevo(new Date("2026-12-15T18:30:00Z")), false); // 19:30 CET
  assert.equal(enVentanaNuevo(new Date("2026-07-15T18:30:00Z")), true); // 20:30 CEST
  assert.equal(enVentanaNuevo(new Date("2026-07-15T19:30:00Z")), false); // 21:30 CEST
});

test("elegirDia: manana si esta publicado, si no hoy con horas restantes", () => {
  const dias = [{ fecha: "2026-12-15", horas }, { fecha: "2026-12-16", horas }];
  assert.deepEqual([elegirDia(dias, "2026-12-15", 10).dia.fecha, elegirDia(dias, "2026-12-15", 10).desdeHora], ["2026-12-16", 0]);
  const s = elegirDia(dias.slice(0, 1), "2026-12-15", 17);
  assert.deepEqual([s.dia.fecha, s.desdeHora], ["2026-12-15", 17]);
  assert.equal(elegirDia([], "2026-12-15", 3), null);
});

test("enviar: faltan variables -> error claro y no hay red", async () => {
  let llamadas = 0;
  const fetchFn = async () => { llamadas++; return {}; };
  await assert.rejects(() => enviar("hola", { env: {}, fetchFn }), /Faltan variables de entorno: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID/);
  await assert.rejects(() => enviar("hola", { env: { TELEGRAM_BOT_TOKEN: "t" }, fetchFn }), /TELEGRAM_CHAT_ID/);
  assert.equal(llamadas, 0);
});

test("enviar: ok:true publica con HTML y chat id", async () => {
  let visto;
  const fetchFn = async (url, init) => { visto = { url, body: JSON.parse(init.body) }; return { status: 200, json: async () => ({ ok: true }) }; };
  const r = await enviar("<b>x</b>", { env: { TELEGRAM_BOT_TOKEN: "SECRETO123", TELEGRAM_CHAT_ID: "@horaverde_canal" }, fetchFn });
  assert.equal(r.ok, true);
  assert.match(visto.url, /\/botSECRETO123\/sendMessage$/);
  assert.deepEqual([visto.body.chat_id, visto.body.parse_mode, visto.body.text], ["@horaverde_canal", "HTML", "<b>x</b>"]);
});

test("enviar: ok:false muestra la descripcion y nunca el token (sin reintentos)", async () => {
  let n = 0;
  const fetchFn = async () => { n++; return { status: 400, json: async () => ({ ok: false, description: "Bad Request: chat not found (SECRETO123)" }) }; };
  const env = { TELEGRAM_BOT_TOKEN: "SECRETO123", TELEGRAM_CHAT_ID: "@x" };
  await assert.rejects(() => enviar("hola", { env, fetchFn }), (e) => {
    assert.match(e.message, /chat not found/);
    assert.doesNotMatch(e.message, /SECRETO123/);
    return true;
  });
  assert.equal(n, 1);
});

test("enviar: errores de red se reintentan con backoff y no filtran el token", async () => {
  let n = 0; const esperas = [];
  const fetchFn = async (url) => { n++; if (n < 3) throw new Error("fallo " + url); return { status: 200, json: async () => ({ ok: true }) }; };
  const env = { TELEGRAM_BOT_TOKEN: "SECRETO123", TELEGRAM_CHAT_ID: "@x" };
  const r = await enviar("hola", { env, fetchFn, base: 10, dormirFn: async (ms) => { esperas.push(ms); } });
  assert.equal(r.ok, true);
  assert.deepEqual(esperas, [10, 20]);
  const siempre = async (url) => { throw new Error("caído " + url); };
  await assert.rejects(() => enviar("hola", { env, fetchFn: siempre, intentos: 2, dormirFn: async () => {} }), (e) => {
    assert.match(e.message, /Error de red/);
    assert.doesNotMatch(e.message, /SECRETO123/);
    return true;
  });
});
