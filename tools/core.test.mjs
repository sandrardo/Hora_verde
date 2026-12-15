import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const C = require("../core.js");

// Dia de prueba (EUR/MWh): valle de 10 a 15 h, pico de 18 a 21 h.
const HOY = [200,190,180,170,165,170,190,230,260,240,150,140,135,145,150,175,220,250,300,330,340,320,260,230];
const MAN = HOY.map((v, h) => (h >= 14 && h <= 15 ? 90 : v + 50));

test("formatCent: EUR/MWh -> c€/kWh con coma", () => {
  assert.equal(C.formatCent(179), "17,9 c€/kWh");
  assert.equal(C.formatCent(187), "18,7 c€/kWh");
  assert.equal(C.formatCent(100), "10,0 c€/kWh");
  assert.equal(C.numCent(179), "17,9");
});

test("niveles: terciles", () => {
  const n = C.niveles(HOY);
  assert.equal(n.length, 24);
  assert.equal(n[12], "g");
  assert.equal(n[20], "r");
  assert.deepEqual(C.niveles([1, 2, 3, 4, 5, 6]), ["g", "g", "g", "m", "r", "r"]);
});

test("mejorVentana: respeta n y 'desde'", () => {
  assert.equal(C.mejorVentana(HOY, 2, 0), 11);
  assert.equal(C.mejorVentana(HOY, 2, 14), 14);
  assert.equal(C.mejorVentana(HOY, 4, 0), 10);
  assert.equal(C.mejorVentana(HOY, 2, 23), 11); // no cabe desde ahi: busca en todo el dia
});

test("mejorFranjaDesdeAhora: solo hoy y con manana", () => {
  const a = C.mejorFranjaDesdeAhora(HOY, null, 16, 2);
  assert.equal(a.dia, "hoy");
  assert.ok(a.inicio >= 17);
  const b = C.mejorFranjaDesdeAhora(HOY, MAN, 16, 2);
  assert.deepEqual([b.dia, b.inicio, b.fin], ["mañana", 14, 16]);
  assert.equal(b.precio, 90);
  assert.equal(b.ahorroPct, Math.round((1 - 90 / 220) * 100));
});

test("mejorFranjaDesdeAhora: sin franjas -> null; incluirAhora", () => {
  assert.equal(C.mejorFranjaDesdeAhora(HOY, null, 23, 2), null);
  assert.equal(C.mejorFranjaDesdeAhora(HOY, null, 22, 2), null);
  assert.equal(C.mejorFranjaDesdeAhora(HOY, null, 11, 2, true).inicio, 11);
});

test("textoMejorFranja: mismo texto que escritorio", () => {
  assert.equal(C.textoMejorFranja(HOY, MAN, 16), "Lo mejor: mañana 14:00 – 16:00\n9,0 c€/kWh · 59 % menos");
  assert.equal(C.textoMejorFranja(HOY, null, 12), "✅ Ahora es hora barata\nBuen momento para usarla");
  assert.equal(C.textoMejorFranja(HOY, null, 23), "Hoy ya no quedan franjas baratas.");
  assert.equal(C.textoMejorFranja(MAN, null, -1), "Mejor franja de mañana\n14:00 – 16:00 · 9,0 c€/kWh");
  assert.ok(!C.textoMejorFranja(Array(24).fill(100), null, 5).includes("menos"));
});

test("textoMejorFranja: ejemplo '18,7 c€/kWh · 50 % menos'", () => {
  const hoy = Array.from({ length: 24 }, (_, h) => (h < 12 ? 100 + h : 374));
  const man = Array(24).fill(400); man[14] = 187; man[15] = 187;
  assert.equal(C.textoMejorFranja(hoy, man, 20), "Lo mejor: mañana 14:00 – 16:00\n18,7 c€/kWh · 50 % menos");
});

test("vistaSemana: medias, hoy vs media, dias barato/caro", () => {
  const dias = ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"].map((f, i) => ({ fecha: f, horas: Array(24).fill(100 + i * 100) }));
  const v = C.vistaSemana(dias, "2026-12-10", "2026-12-11");
  assert.equal(v.mediaSemana, 250);
  assert.equal(v.diaMasBarato, "2026-12-08");
  assert.equal(v.diaMasCaro, "2026-12-11");
  assert.equal(v.nombreMasCaro, "mañana");
  assert.equal(v.hoyMedia, 300);
  assert.equal(v.hoyVsMediaPct, 20);
  assert.equal(v.dias[2].esHoy, true);
  assert.equal(v.dias[0].nivel, "g");
  assert.equal(v.dias[3].nivel, "r");
  assert.equal(v.mediaPorHora.length, 24);
  assert.match(v.resumen, /Hoy está 20 % por encima de la media\.$/);
  assert.equal(C.vistaSemana(dias.slice(0, 2), "2026-12-08"), null);
});

test("mensajeDiario y puntos (50/30/20)", () => {
  const t = C.mensajeDiario(HOY);
  assert.match(t, /^☀️ Buenos días\. Hoy la luz es más barata de 11:00 a 13:00\.\nBuen momento para la lavadora o el lavavajillas\.\nEvita, si puedes, \d+ horas caras \(sobre todo /);
  assert.equal(C.puntos({ verdes: 90, mejora: 95, constancia: 92 }), 92);
  assert.equal(C.puntos({ verdes: 55, mejora: 70, constancia: 60 }), 61);
});

test("desdePrecios: tolera datos ausentes y malformados", () => {
  const ahora = new Date(2026, 11, 14, 10, 0, 0);
  assert.equal(C.desdePrecios(undefined, ahora), null);
  assert.equal(C.desdePrecios({}, ahora), null);
  assert.equal(C.desdePrecios({ dias: [{ fecha: "2026-12-14", horas: [1, 2] }] }, ahora), null);
  const p = C.desdePrecios({ dias: [{ fecha: "2026-12-14", horas: HOY }, { fecha: "2026-12-15", horas: MAN }], sincronizado: new Date(2026, 11, 14, 9, 0).toISOString() }, ahora);
  assert.equal(p.hoy.length, 24);
  assert.equal(p.manana.length, 24);
  assert.equal(p.edad, 3600e3);
});

test("fechaISO local", () => {
  const a = new Date(2026, 11, 31, 12);
  assert.equal(C.fechaISO(0, a), "2026-12-31");
  assert.equal(C.fechaISO(1, a), "2027-01-01");
});
