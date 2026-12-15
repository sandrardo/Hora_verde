import test from "node:test";
import assert from "node:assert/strict";
import { niveles, ranking, mejorVentana, agruparDias, construir, construirSemana, construirDia, sumarDias, fetchConReintentos } from "./sincronizar.mjs";
import { intervaloMs } from "./vigilar.mjs";

const pad = (n) => String(n).padStart(2, "0");
const dia = (f, horas) => horas.map((value, h) => ({ value, datetime: `${f}T${pad(h)}:00:00.000+01:00` }));
// 24 valores: la hora h cuesta 100 + h*10 (la hora 0 es la mas barata)
const crec = Array.from({ length: 24 }, (_, h) => 100 + h * 10);

test("terciles: barata al principio, cara al final, ordenados", () => {
  const n = niveles(crec);
  assert.equal(n[0], "g");
  assert.equal(n[12], "m");
  assert.equal(n[23], "r");
  assert.equal(n.filter((x) => x === "g").length, 9); // v <= o[8]: incluye el limite (igual que la web)
  assert.equal(n.join("").replace(/^g+m+r+$/, ""), ""); // forma g...m...r
});

test("terciles: dia plano -> todo barato", () => {
  assert.deepEqual(niveles(Array(24).fill(50)), Array(24).fill("g"));
});

test("ranking: mas barata primero, empate por hora, c€/kWh = EUR/MWh / 10", () => {
  const horas = Array(24).fill(200); horas[5] = 50; horas[3] = 50; horas[20] = 10;
  const r = ranking(horas);
  assert.deepEqual(r.slice(0, 3), [{ hora: 20, cKwh: 1 }, { hora: 3, cKwh: 5 }, { hora: 5, cKwh: 5 }]);
  assert.equal(r.length, 24);
});

test("mejor ventana: la de menor suma consecutiva, primera en empate", () => {
  const h = Array(24).fill(100); h[13] = 10; h[14] = 10; h[15] = 10; h[2] = 10; h[3] = 10;
  assert.equal(mejorVentana(h, 2), 2);  // 2-3 empata con 13-14: gana la primera
  assert.equal(mejorVentana(h, 3), 13); // 13-15 suma 30
  assert.equal(mejorVentana(crec, 4), 0);
  assert.equal(mejorVentana([...crec].reverse(), 4), 20); // ultima ventana posible
});

test("dia incompleto (no 24 valores) se excluye; completo se conserva", () => {
  const values = [...dia("2026-12-13", crec), ...dia("2026-12-14", crec).slice(0, 23), ...dia("2026-12-15", crec.slice(0, 5))];
  assert.deepEqual(agruparDias(values).map((d) => d.fecha), ["2026-12-13"]);
});

test("construir: manana solo con 24 valores; su ausencia no es error", () => {
  const ahora = new Date("2026-12-14T12:00:00Z");
  const sin = construir([...dia("2026-12-13", crec), ...dia("2026-12-14", crec)], { hoy: "2026-12-14", actualizadoREE: "x", ahora });
  assert.equal(sin.manana, false); assert.equal(sin.dias.length, 2);
  const parcial = construir([...dia("2026-12-14", crec), ...dia("2026-12-15", crec.slice(0, 10))], { hoy: "2026-12-14", ahora });
  assert.equal(parcial.manana, false);
  const con = construir([...dia("2026-12-14", crec), ...dia("2026-12-15", crec)], { hoy: "2026-12-14", ahora });
  assert.equal(con.manana, true);
  assert.equal(con.sincronizado, ahora.toISOString());
  assert.equal(sumarDias("2026-12-31", 1), "2027-01-01");
});

test("construirDia y semana: campos derivados", () => {
  const d = construirDia({ fecha: "2026-12-14", horas: crec });
  assert.equal(d.cKwh[0], 10); assert.equal(d.min, 100); assert.equal(d.max, 330);
  assert.equal(d.media, 215); assert.deepEqual(d.mejoresVentanas, { 2: 0, 3: 0, 4: 0 });
  const barato = crec.map((x) => x - 50), caro = crec.map((x) => x + 50);
  const s = construirSemana([construirDia({ fecha: "2026-12-12", horas: barato }), construirDia({ fecha: "2026-12-13", horas: caro })]);
  assert.equal(s.diaMasBarato, "2026-12-12"); assert.equal(s.diaMasCaro, "2026-12-13");
  assert.equal(s.mediaSemana, 215); assert.equal(s.mediaPorHora.length, 24);
  assert.deepEqual(s.topHoras.map((t) => t.hora), [0, 1, 2]);
});

test("reintentos: reintenta tras un fallo y devuelve el JSON", async () => {
  let n = 0;
  const fetchFn = async () => (++n < 3 ? { ok: false, status: 503 } : { ok: true, json: async () => ({ ok: 1 }) });
  assert.deepEqual(await fetchConReintentos("u", { base: 1, fetchFn }), { ok: 1 });
  assert.equal(n, 3);
});

test("vigilante: intervalos 5 / 2 / 15 min", () => {
  assert.equal(intervaloMs(new Date("2026-12-14T11:00:00Z"), false), 5 * 60e3); // 12:00 Madrid
  assert.equal(intervaloMs(new Date("2026-12-14T19:30:00Z"), false), 2 * 60e3); // 20:30 Madrid
  assert.equal(intervaloMs(new Date("2026-12-14T22:45:00Z"), false), 5 * 60e3); // 23:45 Madrid
  assert.equal(intervaloMs(new Date("2026-12-14T19:30:00Z"), true), 15 * 60e3);
});
