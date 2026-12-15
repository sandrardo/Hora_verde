import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const E = require("../sostenibilidad.js");

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
// Precios (EUR/MWh): barato 3-4 (100), caro 19-20 (300), resto 200.
const P = Array.from({ length: 24 }, (_, h) => (h === 3 || h === 4 ? 100 : h === 19 || h === 20 ? 300 : 200));
// Renovables (%): muy verde 12-13 (90), sucio 21-22 (10), resto 50.
const R = Array.from({ length: 24 }, (_, h) => (h === 12 || h === 13 ? 90 : h === 21 || h === 22 ? 10 : 50));

test("intensidadCO2: formula y acotado a >= 0", () => {
  close(E.intensidadCO2(0), 370);
  close(E.intensidadCO2(50), 185);
  close(E.intensidadCO2(100), 0);
  assert.equal(E.intensidadCO2(150), 0);
  assert.equal(E.intensidadCO2(-20), 370);
  assert.equal(E.intensidadCO2("x"), null);
});

test("SUPUESTOS: valores pedidos y cada uno con etiqueta/unidad/nota", () => {
  assert.equal(E.SUPUESTOS.factor_ciclo_combinado.valor, 0.37);
  assert.match(E.SUPUESTOS.factor_ciclo_combinado.nota, /verificar con la fuente oficial de REE\/MITECO/);
  assert.equal(E.SUPUESTOS.kg_arbol_anio.valor, 21);
  assert.equal(E.SUPUESTOS.kg_km_coche.valor, 0.12);
  for (const s of Object.values(E.SUPUESTOS)) {
    assert.ok(s.etiqueta && s.nota && "valor" in s && "unidad" in s);
  }
  assert.equal(E.APARATOS.find((a) => a.id === "lavadora").kwh, 1.0);
  assert.equal(E.APARATOS.find((a) => a.id === "coche").duracionH, 4);
});

test("las 4 opciones: barata, cara, menos contamina, equilibrada", () => {
  const r = E.calcularOpciones({ kwh: 1, precios24: P, ren24: R, duracionH: 2 });
  assert.equal(r.opciones.length, 23); // inicios 0..22
  assert.equal(r.masBarata.inicio, 3);
  assert.equal(r.masCara.inicio, 19);
  assert.equal(r.menosContamina.inicio, 12);
  assert.equal(r.masBarata.fin, 5);
  // coste: 1 kWh * 100 EUR/MWh = 0,10 EUR ; cKwh = 10 c
  close(r.masBarata.costeEur, 0.1);
  close(r.masBarata.cKwh, 10);
  close(r.masCara.costeEur, 0.3);
  // CO2 en 12-13 (90%): 37 g/kWh -> 0,037 kg
  close(r.menosContamina.co2Kg, 0.037);
});

test("equilibrada minimiza coste normalizado + CO2 normalizado (50/50)", () => {
  // precios y renovables que se cruzan: coste mejor a las 0, CO2 mejor a las 2, la mitad (1) es la mejor suma
  const p = [100, 110, 200, ...Array(21).fill(200)];
  const rn = [10, 55, 100, ...Array(21).fill(10)];
  const r = E.calcularOpciones({ kwh: 1, precios24: p, ren24: rn, duracionH: 1, desdeHora: 0 });
  assert.equal(r.masBarata.inicio, 0);
  assert.equal(r.menosContamina.inicio, 2);
  assert.equal(r.equilibrada.inicio, 1);
  // El resultado coincide con el calculo manual de la suma normalizada
  const o = r.opciones, c = o.map((x) => x.costeEur), g = o.map((x) => x.co2Kg);
  const sc = (x, a) => (x - Math.min(...a)) / (Math.max(...a) - Math.min(...a));
  const sumas = o.map((x, i) => sc(c[i], c) + sc(g[i], g));
  assert.equal(r.equilibrada.inicio, sumas.indexOf(Math.min(...sumas)));
});

test("empates: gana la hora de inicio mas temprana (barata, cara, menos contamina, equilibrada)", () => {
  const plano = Array(24).fill(150);
  const r = E.calcularOpciones({ kwh: 2, precios24: plano, ren24: Array(24).fill(40), duracionH: 3 });
  assert.equal(r.masBarata.inicio, 0);
  assert.equal(r.masCara.inicio, 0);
  assert.equal(r.menosContamina.inicio, 0);
  assert.equal(r.equilibrada.inicio, 0);
  // empate parcial: dos minimos iguales -> el primero
  const p = P.slice(); p[10] = 100; p[11] = 100;
  const r2 = E.calcularOpciones({ kwh: 1, precios24: p, ren24: null, duracionH: 2 });
  assert.equal(r2.masBarata.inicio, 3);
});

test("ren24 null: CO2 null, menosContamina y equilibrada null, el resto sigue", () => {
  const r = E.calcularOpciones({ kwh: 1, precios24: P, ren24: null, duracionH: 2 });
  assert.equal(r.menosContamina, null);
  assert.equal(r.equilibrada, null);
  assert.equal(r.masBarata.inicio, 3);
  assert.ok(r.opciones.every((o) => o.co2Kg === null && o.gKwh === null));
  const c = E.comparativa(r);
  assert.equal(c.ahorroCo2KgVsCara, null);
  close(c.ahorroEurVsCara, 0.2);
});

test("tandas que cruzan medianoche se excluyen (inicio + duracion <= 24)", () => {
  const r = E.calcularOpciones({ kwh: 1, precios24: P, ren24: R, duracionH: 4 });
  assert.equal(r.opciones.length, 21);
  assert.equal(Math.max(...r.opciones.map((o) => o.inicio)), 20);
  assert.ok(r.opciones.every((o) => o.fin <= 24));
  // duracion fraccionaria se redondea hacia arriba
  assert.equal(E.calcularOpciones({ kwh: 1, precios24: P, duracionH: 1.2 }).opciones[0].fin, 2);
});

test("desdeHora limita inicios; horaInicio devuelve 'elegida'; sin opciones -> vacio", () => {
  const r = E.calcularOpciones({ kwh: 1, precios24: P, ren24: R, duracionH: 2, desdeHora: 10, horaInicio: 19 });
  assert.ok(r.opciones.every((o) => o.inicio >= 10));
  assert.notEqual(r.masBarata.inicio, 3);
  assert.equal(r.elegida.inicio, 19);
  close(r.elegida.costeEur, 0.3);
  const rr = E.calcularOpciones({ kwh: 1, precios24: P, duracionH: 2, desdeHora: 23 });
  assert.deepEqual(rr.opciones, []);
  assert.equal(rr.masBarata, null);
  assert.equal(E.calcularOpciones({ kwh: 1, precios24: [1, 2], duracionH: 2 }).masBarata, null);
  assert.equal(E.calcularOpciones({ kwh: 1, precios24: P, duracionH: 2, horaInicio: 99 }).elegida, null);
});

test("comparativa: ahorro EUR, %, CO2 y sobrecoste de la elegida", () => {
  const r = E.calcularOpciones({ kwh: 1, precios24: P, ren24: R, duracionH: 2, horaInicio: 12 });
  const c = E.comparativa(r);
  close(c.ahorroEurVsCara, 0.2);
  close(c.ahorroPctVsCara, (0.2 / 0.3) * 100);
  // CO2 cara (19-20: 50% -> 185 g) 0,185 vs menos contamina 0,037
  close(c.ahorroCo2KgVsCara, r.masCara.co2Kg - 0.037);
  close(c.sobrecosteElegidaVsBarata, r.elegida.costeEur - r.masBarata.costeEur);
  assert.equal(c.porOpcion.barata.inicio, 3);
  assert.equal(E.comparativa({}), null);
});

test("equivalencias: valores pequenos se muestran pequenos y sin inflar", () => {
  const e = E.equivalencias(0.037);
  close(e.km, 0.037 / 0.12);
  close(e.arbolDias, (0.037 / 21) * 365);
  assert.match(e.texto, /0,3 km en un coche medio/);
  assert.match(e.texto, /0,6 días de absorción de un árbol/);
  assert.match(e.texto, /orientativas/);
  const e0 = E.equivalencias(0);
  assert.match(e0.texto, /menos de 100 m/);
  assert.match(e0.texto, /menos de 0,1 días/);
  const e2 = E.equivalencias(1.2);
  assert.match(e2.texto, /10 km/);
  assert.equal(E.equivalencias(-1), null);
  assert.equal(E.equivalencias(NaN), null);
});

test("escalarComunidad: formula kg = ahorro * hogares * usos; arboles-ano = kg / 21", () => {
  const c = E.escalarComunidad(0.1, 100, 100);
  close(c.kg, 1000);
  close(c.arbolesAnio, 1000 / 21);
  close(c.km, 1000 / 0.12);
  assert.match(c.formula, /ahorro por uso/);
  assert.match(c.formula, /1000,0 kg/);
  assert.match(c.formula, /21 kg por árbol/);
  assert.match(c.texto, /estimación, no medición/);
  const pequeno = E.escalarComunidad(0.01, 2, 3);
  assert.match(pequeno.texto, /menos de 0,1 árboles-año/);
  assert.equal(E.escalarComunidad(-1, 2, 3), null);
});

test("renovablesDesdeMeteo: puro, 24 valores en 5..90, dias incompletos -> null", () => {
  const modelo = { coef: [45, 38, 12, 0.7, 4, -2] };
  const time = [];
  for (const d of ["2026-12-14", "2026-12-15"]) for (let h = 0; h < 24; h++) time.push(`${d}T${String(h).padStart(2, "0")}:00`);
  const pt = (v) => ({ hourly: { time, wind_speed_100m: time.map((_, i) => v * (1 + (i % 24) / 24)), shortwave_radiation: time.map((_, i) => (i % 24 >= 8 && i % 24 <= 17 ? 400 : 0)) } });
  const r = E.renovablesDesdeMeteo([pt(15), pt(20)], modelo, "2026-12-14", "2026-12-15");
  assert.equal(r.hoy.length, 24);
  assert.equal(r.manana.length, 24);
  assert.ok(r.hoy.every((x) => x >= 5 && x <= 90));
  assert.ok(r.hoy[12] > r.hoy[2]); // mas sol al mediodia
  assert.equal(r.fuente, "estimación propia (Open-Meteo + modelo entrenado con datos de REE)");
  const r3 = E.renovablesDesdeMeteo([pt(15)], modelo, "2026-12-14", "2030-01-01");
  assert.equal(r3.manana, null);
  assert.equal(E.renovablesDesdeMeteo([pt(15)], null, "2026-12-14", "2026-12-15").hoy, null);
});

test("cargarRenovables: nulls sin MODELO, con fetch roto o respuesta mala; nunca lanza", async () => {
  const nul = (r) => { assert.equal(r.hoy, null); assert.equal(r.manana, null); assert.ok(r.fuente); };
  nul(await E.cargarRenovables({}));
  nul(await E.cargarRenovables({ modelo: null, fetch: async () => { throw new Error("x"); } }));
  const modelo = { coef: [45, 38, 12, 0.7, 4, -2] };
  nul(await E.cargarRenovables({ modelo, fetch: async () => { throw new Error("sin red"); } }));
  nul(await E.cargarRenovables({ modelo, fetch: async () => ({ ok: false }) }));
  nul(await E.cargarRenovables({ modelo, fetch: async () => ({ ok: true, json: async () => ({ basura: 1 }) }) }));
});

test("cargarRenovables: con fetch simulado devuelve hoy y manana", async () => {
  const modelo = { coef: [45, 38, 12, 0.7, 4, -2] };
  const ahora = new Date(2026, 11, 14, 10);
  const time = [];
  for (const d of ["2026-12-13", "2026-12-14", "2026-12-15"]) for (let h = 0; h < 24; h++) time.push(`${d}T${String(h).padStart(2, "0")}:00`);
  const pts = [0, 1].map(() => ({ hourly: { time, wind_speed_100m: time.map(() => 20), shortwave_radiation: time.map((_, i) => ((i % 24) > 8 && (i % 24) < 17 ? 300 : 0)) } }));
  const r = await E.cargarRenovables({ modelo, ahora, fetch: async () => ({ ok: true, json: async () => pts }) });
  assert.equal(r.hoy.length, 24);
  assert.equal(r.manana.length, 24);
});

test("TIPOS_ENERGIA: campos completos; nuclear baja en carbono pero no renovable; carbon marginal", () => {
  const ids = E.TIPOS_ENERGIA.map((t) => t.id);
  for (const id of ["eolica", "solar_fv", "hidraulica", "nuclear", "ciclo_combinado", "carbon", "cogeneracion", "solar_termica", "biomasa"]) {
    assert.ok(ids.includes(id), id);
  }
  for (const t of E.TIPOS_ENERGIA) {
    assert.equal(typeof t.renovable, "boolean");
    assert.ok(t.nombre && t.emoji && t.queEs && t.emisionesOrientativas && t.nota);
    assert.ok(Array.isArray(t.pros) && Array.isArray(t.contras));
  }
  const nuc = E.TIPOS_ENERGIA.find((t) => t.id === "nuclear");
  assert.equal(nuc.renovable, false);
  assert.match(nuc.nota, /NO renovable/);
  assert.match(E.TIPOS_ENERGIA.find((t) => t.id === "carbon").nota, /marginal/);
});

// ======================= T15a: Hora verde (recomendarConPeso, habitos, mix, comunidad) =======================
import { readFileSync } from "node:fs";
const DEMO = require("../data/demo.js");
const DIA = DEMO.diaContraste;
const rec = (peso, extra = {}) => E.recomendarConPeso({ precios24: DIA.precios24, ren24: DIA.ren24, kwh: 1, duracionH: 2, peso, ...extra });
const memStorage = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

test("formato: euros, kg/g y hora con coma decimal", () => {
  assert.equal(E.formato.eur(0.12), "0,12 €");
  assert.equal(E.formato.co2(0.28), "0,28 kg");
  assert.equal(E.formato.co2(1.256), "1,26 kg");
  assert.equal(E.formato.co2(0.005), "5 g");
  assert.equal(E.formato.co2(0.0001), "menos de 1 g");
  assert.equal(E.formato.hora(9), "09:00");
});

test("recomendarConPeso: peso 0 = mas barata, peso 1 = menos contamina", () => {
  const r0 = E.recomendarConPeso({ precios24: P, ren24: R, kwh: 1, duracionH: 2, peso: 0 });
  const r1 = E.recomendarConPeso({ precios24: P, ren24: R, kwh: 1, duracionH: 2, peso: 1 });
  assert.equal(r0.recomendada.inicio, 3);
  assert.equal(r1.recomendada.inicio, 12);
  close(r0.recomendada.puntuacion, 0);
  close(r1.recomendada.puntuacion, 0);
  assert.equal(r0.opciones.length, 23);
  assert.ok(r0.opciones.every((o) => o.puntuacion >= 0 && o.puntuacion <= 1));
});

test("recomendarConPeso: puntuacion = (1-peso)*nCoste + peso*nCO2; peso por defecto 0.5", () => {
  const r = E.recomendarConPeso({ precios24: P, ren24: R, kwh: 1, duracionH: 2 });
  const c = r.opciones.map((o) => o.costeEur), g = r.opciones.map((o) => o.co2Kg);
  const n = (x, a) => (x - Math.min(...a)) / (Math.max(...a) - Math.min(...a));
  r.opciones.forEach((o, i) => close(o.puntuacion, 0.5 * n(c[i], c) + 0.5 * n(g[i], g)));
  close(r.recomendada.puntuacion, Math.min(...r.opciones.map((o) => o.puntuacion)));
});

test("recomendarConPeso: horaLimite y desdeHora (fin <= horaLimite, inicio >= desdeHora)", () => {
  const r = rec(1, { horaLimite: 12 }); // la hora mas limpia (13-15) ya no cabe
  assert.ok(r.recomendada.fin <= 12);
  assert.ok(r.opciones.every((o) => o.fin <= 12));
  assert.equal(r.opciones.length, 11); // inicios 0..10
  const r2 = rec(0, { desdeHora: 8 }); // ya no se puede volver a la madrugada
  assert.ok(r2.opciones.every((o) => o.inicio >= 8));
  assert.equal(r2.ahora.inicio, 8);
  assert.ok(r2.recomendada.inicio >= 8);
  const r3 = rec(0, { horaLimite: 20, desdeHora: 19 }); // 19+2 > 20: nada cabe
  assert.equal(r3.recomendada, null);
  assert.equal(r3.ahora, null);
  assert.equal(r3.ahorroEur, null);
  assert.deepEqual(r3.opciones, []);
  assert.match(r3.texto, /Ninguna hora termina antes de las 20:00/);
});

test("recomendarConPeso: empates -> la hora mas temprana", () => {
  const r = E.recomendarConPeso({ precios24: Array(24).fill(200), ren24: Array(24).fill(50), kwh: 1, duracionH: 2, peso: 0.5, desdeHora: 5 });
  assert.equal(r.recomendada.inicio, 5);
  assert.equal(r.ahorroEur, 0);
  assert.equal(r.texto, "Ya estás en la mejor hora");
});

test("recomendarConPeso: sin ren24 el peso se ignora y el texto avisa de que no hay CO2", () => {
  const a = E.recomendarConPeso({ precios24: P, ren24: null, kwh: 1, duracionH: 2, peso: 1 });
  const b = E.recomendarConPeso({ precios24: P, ren24: null, kwh: 1, duracionH: 2, peso: 0 });
  assert.equal(a.recomendada.inicio, 3);
  assert.equal(b.recomendada.inicio, 3);
  assert.equal(a.recomendada.co2Kg, null);
  assert.equal(a.ahorroCo2Kg, null);
  assert.match(a.texto, /^Hora recomendada: 03:00, ahorras 0,10 € \(CO₂ no disponible/);
  const c = E.recomendarConPeso({ precios24: P, ren24: null, kwh: 1, duracionH: 2, desdeHora: 10 });
  assert.match(c.texto, /^Ya estás en la mejor hora \(CO₂ no disponible/);
});

test("recomendarConPeso: texto como el PDF; ahorro negativo nunca se escribe como ahorro", () => {
  // precios que bajan y renovables que suben a lo largo del dia: esperar mejora las dos cosas
  const t = E.recomendarConPeso({ precios24: Array.from({ length: 24 }, (_, h) => 300 - 10 * h), ren24: Array.from({ length: 24 }, (_, h) => 10 + 3 * h), kwh: 1, duracionH: 2 }).texto;
  assert.equal(t, "Hora recomendada: 22:00, ahorras 0,22 € y 0,24 kg de CO₂");
  const caro = rec(1, { desdeHora: 3 }); // ahora = 03:00 (la mas barata): moverse a 13:00 cuesta mas pero contamina menos
  assert.ok(caro.ahorroEur < 0);
  assert.ok(caro.ahorroCo2Kg > 0);
  assert.match(caro.texto, /^Hora recomendada: 13:00, ahorras .* de CO₂, aunque cuesta \d+,\d\d € más$/);
  assert.ok(!/-\d/.test(caro.texto));
});

test("DEMO.diaContraste: barata y limpia distintas; peso 0 vs 1 distintos y peso 0.5 intermedio", () => {
  assert.equal(DIA.simulado, true);
  assert.match(DIA.nota, /ilustrativo/);
  assert.equal(DIA.precios24.length, 24);
  assert.equal(DIA.ren24Prediccion.length, 24);
  assert.equal(DIA.ren24Real.length, 24);
  assert.notDeepEqual(DIA.ren24Prediccion, DIA.ren24Real);
  assert.ok(DIA.ren24Real.every((v, i) => Math.abs(v - DIA.ren24Prediccion[i]) <= 5));
  const r0 = rec(0), r1 = rec(1), rm = rec(0.5);
  assert.equal(r0.recomendada.inicio, 3); // madrugada: barata, poca renovable
  assert.equal(r1.recomendada.inicio, 13); // mediodia: limpia, mas cara
  assert.ok(r0.recomendada.costeEur < r1.recomendada.costeEur);
  assert.ok(r0.recomendada.co2Kg > r1.recomendada.co2Kg);
  // Observado: al subir el peso de 0 a 1 la recomendacion avanza 3 -> 10 -> 11 -> 12 -> 13 (no salta de golpe);
  // 0.5 cae en 11:00, intermedia entre las dos.
  assert.equal(rm.recomendada.inicio, 11);
  assert.ok(rm.recomendada.costeEur > r0.recomendada.costeEur && rm.recomendada.costeEur < r1.recomendada.costeEur);
  assert.ok(rm.recomendada.co2Kg < r0.recomendada.co2Kg && rm.recomendada.co2Kg > r1.recomendada.co2Kg);
  // Monotonia: mas peso => el coste de lo recomendado no baja y su CO2 no sube
  let prev = null;
  const horas = [];
  for (let i = 0; i <= 10; i++) {
    const x = rec(i / 10).recomendada;
    horas.push(x.inicio);
    if (prev) { assert.ok(x.costeEur >= prev.costeEur - 1e-12); assert.ok(x.co2Kg <= prev.co2Kg + 1e-12); }
    prev = x;
  }
  assert.deepEqual([...new Set(horas)], [3, 10, 11, 12, 13]);
});

test("habitos: registrarUso/habitoDe con almacenamiento inyectable (moda, <3 usos, ultimos 20)", () => {
  const st = memStorage();
  assert.deepEqual(E.habitoDe(st, "lavadora"), { horaTipica: null, n: 0 });
  E.registrarUso(st, "lavadora", 20, "2026-12-01");
  E.registrarUso(st, "lavadora", 19, "2026-12-02");
  assert.equal(E.habitoDe(st, "lavadora").horaTipica, null); // 2 usos
  const lista = E.registrarUso(st, "lavadora", 19, "2026-12-03");
  assert.equal(lista.length, 3);
  assert.deepEqual(lista[2], { aparatoId: "lavadora", hora: 19, fecha: "2026-12-03" });
  assert.deepEqual(E.habitoDe(st, "lavadora"), { horaTipica: 19, n: 3 }); // moda
  assert.deepEqual(E.habitoDe(st, "coche"), { horaTipica: null, n: 0 }); // otro aparato
  // empate de moda -> media redondeada
  assert.equal(E.habitoDe([{ aparatoId: "x", hora: 8 }, { aparatoId: "x", hora: 10 }, { aparatoId: "x", hora: 9 }], "x").horaTipica, 9);
  // solo cuentan los ultimos 20
  const viejos = Array.from({ length: 30 }, (_, i) => ({ aparatoId: "x", hora: i < 10 ? 7 : 21 }));
  assert.deepEqual(E.habitoDe(viejos, "x"), { horaTipica: 21, n: 20 });
  // entradas invalidas no tocan lo guardado
  const antes = st.getItem("ecosost_usos");
  assert.equal(E.registrarUso(st, "lavadora", 25), null);
  assert.equal(E.registrarUso(st, "", 5), null);
  assert.equal(E.registrarUso(null, "lavadora", 5), null);
  assert.equal(st.getItem("ecosost_usos"), antes);
});

test("sugerirPorHabito: mejor hora a +-3 h de la rutina, con texto", () => {
  const s = E.sugerirPorHabito({ habito: { horaTipica: 19, n: 5 }, precios24: DIA.precios24, ren24: DIA.ren24, peso: 0.5, duracionH: 2, kwh: 1 });
  assert.equal(s.horaHabitual, 19);
  assert.ok(s.opciones.every((o) => Math.abs(o.inicio - 19) <= 3));
  assert.equal(s.opciones.length, 7); // inicios 16..22
  assert.ok(Math.abs(s.recomendada.inicio - 19) <= 3);
  assert.match(s.texto, /^Tu hora verde más cercana a tu rutina \(19:00\): \d\d:00, ahorras /);
  assert.ok(s.ahorroEur > 0 && s.ahorroCo2Kg > 0);
  const n = E.sugerirPorHabito({ habito: { horaTipica: null, n: 1 }, precios24: DIA.precios24, ren24: DIA.ren24, duracionH: 2 });
  assert.equal(n.recomendada, null);
  assert.match(n.texto, /Aún no conocemos tu rutina/);
  const ya = E.sugerirPorHabito({ habito: 3, precios24: DIA.precios24, ren24: null, duracionH: 2 });
  assert.equal(ya.recomendada.inicio, 3);
  assert.match(ya.texto, /ya es tu hora verde más cercana/);
});

test("nivelesFuncionamiento: aviso, diferido y automatico solo coche/termo", () => {
  for (const id of ["lavadora", "lavavajillas", "calefactor"]) {
    const [a, d, au] = E.nivelesFuncionamiento(id);
    assert.deepEqual([a.id, d.id, au.id], ["aviso", "diferido", "automatico"]);
    assert.equal(a.disponible, true);
    assert.match(a.descripcion, /En 30 minutos empieza tu hora verde/);
    assert.equal(d.disponible, true);
    assert.equal(au.disponible, false);
    assert.equal(au.motivo, "Muchas lavadoras no arrancan solas al recibir corriente");
  }
  for (const id of ["coche", "termo"]) {
    const au = E.nivelesFuncionamiento(id)[2];
    assert.equal(au.disponible, true);
    assert.equal(au.motivo, null);
  }
});

test("APARATOS incluye el termo (orientativo) sin alterar los existentes", () => {
  const t = E.APARATOS.find((a) => a.id === "termo");
  assert.ok(t && t.kwh === 3 && t.duracionH === 2);
  assert.match(E.SUPUESTOS.termo_kwh.nota, /orientativo/);
  assert.deepEqual(E.APARATOS.slice(0, 4).map((a) => a.id), ["lavadora", "lavavajillas", "coche", "calefactor"]);
});

test("textoRetraso: singular, plural y vuelta a medianoche", () => {
  assert.equal(E.textoRetraso(19, 20), "Retrasa el arranque 1 hora");
  assert.equal(E.textoRetraso(10, 15), "Retrasa el arranque 5 horas");
  assert.equal(E.textoRetraso(22, 3), "Retrasa el arranque 5 horas"); // cruza medianoche
  assert.equal(E.textoRetraso(23, 0), "Retrasa el arranque 1 hora");
  assert.equal(E.textoRetraso(15, 15), "No hace falta retrasar el arranque");
  assert.equal(E.textoRetraso("a", 3), null);
});

// Muestra con la forma real de la respuesta de REE (percentage = fraccion 0..1; type "No-Renovable"; incluye "total")
const itemREE = (title, type, color, pct) => ({ type: title, attributes: { title, type, color, values: [{ value: 5, percentage: pct, datetime: "2026-12-13T00:00:00.000+01:00" }] } });
const MUESTRA_REE = { data: { type: "Generación por tecnología" }, included: [
  itemREE("Hidráulica", "Renovable", "#0090d1", 0.08),
  itemREE("Nuclear", "No-Renovable", "#464394", 0.2),
  itemREE("Eólica", "Renovable", "#6fb114", 0.3),
  itemREE("Ciclo combinado", "No-Renovable", "#ffcc66", 0.32),
  itemREE("Solar fotovoltaica", "Renovable", "#e48500", 0.1),
  itemREE("Generación total", "total", "#2b2e34", 1),
] };

test("parsearMixREE: muestra fija -> tecnologias ordenadas, renovable y suma", () => {
  const m = E.parsearMixREE(MUESTRA_REE);
  assert.equal(m.fecha, "2026-12-13");
  assert.equal(m.fuente, "dato oficial de REE (diario, no por hora)");
  assert.deepEqual(m.tecnologias.map((t) => t.id), ["ciclo_combinado", "eolica", "nuclear", "solar_fotovoltaica", "hidraulica"]);
  assert.deepEqual(m.tecnologias[1], { id: "eolica", nombre: "Eólica", porcentaje: 30, renovable: true, color: "#6fb114" });
  assert.equal(m.tecnologias[2].renovable, false); // "No-Renovable"
  assert.equal(m.renovablePct, 48);
  assert.equal(E.parsearMixREE({}), null);
  assert.equal(E.parsearMixREE(null), null);
  assert.equal(E.parsearMixREE({ included: [] }), null);
});

test("cargarMixReal: ayer primero, anteayer si falla, null sin lanzar (fetch inyectado)", async () => {
  const urls = [];
  const ahora = new Date("2026-12-14T10:00:00Z");
  const f1 = async (u) => { urls.push(u); return { ok: true, json: async () => MUESTRA_REE }; };
  const m = await E.cargarMixReal({ fetch: f1, ahora });
  assert.equal(m.renovablePct, 48);
  assert.equal(urls.length, 1);
  assert.equal(urls[0], "https://apidatos.ree.es/es/datos/generacion/estructura-generacion?start_date=2026-12-13T00:00&end_date=2026-12-13T23:59&time_trunc=day");
  const urls2 = [];
  const f2 = async (u) => { urls2.push(u); return { ok: true, json: async () => (urls2.length === 1 ? { included: [] } : MUESTRA_REE) }; };
  assert.ok(await E.cargarMixReal({ fetch: f2, ahora }));
  assert.match(urls2[1], /start_date=2026-12-12T00:00/);
  assert.equal(await E.cargarMixReal({ fetch: async () => { throw new Error("red"); }, ahora }), null);
  assert.equal(await E.cargarMixReal({ fetch: async () => ({ ok: false }), ahora }), null);
  assert.equal(await E.cargarMixReal({ fetch: async () => ({ ok: true, json: async () => { throw new Error("x"); } }), ahora }), null);
  // 00:30 del 15 en Madrid = 23:30 UTC del 14: "ayer" es el 14 en Europe/Madrid
  const urls3 = [];
  await E.cargarMixReal({ fetch: async (u) => { urls3.push(u); return { ok: false }; }, ahora: new Date("2026-12-14T23:30:00Z") });
  assert.match(urls3[0], /start_date=2026-12-14T00:00/);
});

test("avisoExplicativo: umbrales y nunca inventa viento o sol", () => {
  assert.equal(E.nivelRenovable(20), "bajo");
  assert.equal(E.nivelRenovable(45), "medio");
  assert.equal(E.nivelRenovable(70), "alto");
  assert.equal(E.nivelRenovable(null), null);
  assert.equal(E.avisoExplicativo({ renPct: 70, causa: "viento" }), "Ahora sopla mucho viento: el 70 % de tu luz es renovable: buen momento para tus aparatos");
  for (const r of [10, 45, 80]) {
    const t = E.avisoExplicativo({ renPct: r });
    assert.ok(!/viento|sol/i.test(t), t);
    assert.match(t, new RegExp("el " + r + " % de tu luz"));
  }
  assert.match(E.avisoExplicativo({ renPct: 82, causa: "sol", horaTxt: "A las 14:00" }), /^A las 14:00 hay mucho sol: el 82 %/);
  assert.match(E.avisoExplicativo({ renPct: 15 }), /espera a una hora más verde/);
  assert.equal(E.avisoExplicativo({ renPct: "x" }), null);
  assert.ok(!E.avisoExplicativo({ renPct: 70, causa: "lluvia" }).includes("lluvia"));
});

test("resumenMensual: cuenta, suma, texto y equivalencias; tarjetaCompartir", () => {
  const usos = Array.from({ length: 12 }, (_, i) => ({ aparatoId: "lavadora", fecha: "2026-12-" + String(i + 1).padStart(2, "0"), ahorroEur: 0.1, ahorroCo2Kg: 0.2 }));
  const r = E.resumenMensual(usos);
  assert.equal(r.usosEnHoraVerde, 12);
  close(r.ahorroEur, 1.2);
  close(r.ahorroCo2Kg, 2.4);
  assert.equal(r.texto, "Este mes moviste 12 lavadoras a la hora verde");
  assert.deepEqual(r.equivalencias, E.equivalencias(r.ahorroCo2Kg));
  const m = E.resumenMensual([
    { aparatoId: "lavadora", fecha: "2026-12-01", ahorroEur: 0.1, ahorroCo2Kg: 0.1 },
    { aparatoId: "lavadora", fecha: "2026-12-02", ahorroEur: 0.1, ahorroCo2Kg: 0.1 },
    { aparatoId: "coche", fecha: "2026-12-03", ahorroEur: 0.5, ahorroCo2Kg: 1 },
    { aparatoId: "coche", fecha: "2026-11-30", ahorroEur: 9, ahorroCo2Kg: 9 },
  ], { mes: "2026-12" });
  assert.equal(m.usosEnHoraVerde, 3);
  assert.equal(m.texto, "Este mes moviste 2 lavadoras y 1 carga del coche a la hora verde");
  close(m.ahorroEur, 0.7);
  const v = E.resumenMensual([]);
  assert.equal(v.usosEnHoraVerde, 0);
  assert.equal(v.ahorroEur, 0);
  assert.match(v.texto, /aún no has movido/);
  assert.equal(E.resumenMensual(null).usosEnHoraVerde, 0);
  const t = E.tarjetaCompartir(r);
  assert.equal(t.titulo, "Mi mes en hora verde");
  assert.equal(t.lineas[0], r.texto);
  assert.equal(t.lineas[1], "Ahorré 1,20 € en la factura");
  assert.equal(t.lineas[2], "Evité 2,40 kg de CO₂ (como 20 km en coche)");
  assert.ok(t.textoCompartir.startsWith(r.texto) && t.textoCompartir.includes("#HoraVerde"));
  assert.equal(E.tarjetaCompartir(null), null);
});

test("DEMO.usosMes: ahorros coherentes con recomendarConPeso en el dia demo (peso 0.5)", () => {
  assert.ok(DEMO.usosMes.length >= 18 && DEMO.usosMes.length <= 25);
  for (const u of DEMO.usosMes) {
    const ap = E.APARATOS.find((a) => a.id === u.aparatoId);
    const r = rec(0.5, { kwh: ap.kwh, duracionH: ap.duracionH });
    const hab = r.opciones.find((o) => o.inicio === u.hora);
    assert.ok(Math.abs(u.ahorroEur - (hab.costeEur - r.recomendada.costeEur)) < 0.001, JSON.stringify(u));
    assert.ok(Math.abs(u.ahorroCo2Kg - (hab.co2Kg - r.recomendada.co2Kg)) < 0.001, JSON.stringify(u));
    assert.ok(u.ahorroEur > 0 && u.ahorroCo2Kg > 0);
  }
  const res = E.resumenMensual(DEMO.usosMes, { mes: "2026-12" });
  assert.equal(res.usosEnHoraVerde, DEMO.usosMes.length);
  assert.match(res.texto, /^Este mes moviste 10 lavadoras, 6 lavavajillas/);
  assert.equal(E.habitoDe(DEMO.usosMes, "lavadora").horaTipica, 19);
});

test("panelBarrio: suma, ranking por usos con desempates y posiciones", () => {
  const b = E.panelBarrio([
    { portal: "A", ahorroEur: 1, ahorroCo2Kg: 2, usos: 10 },
    { portal: "B", ahorroEur: 3, ahorroCo2Kg: 1, usos: 20 },
    { portal: "C", ahorroEur: 2, ahorroCo2Kg: 3, usos: 10 },
  ]);
  close(b.ahorroConjuntoEur, 6);
  close(b.ahorroConjuntoCo2Kg, 6);
  assert.equal(b.usosConjunto, 40);
  assert.deepEqual(b.ranking.map((p) => [p.portal, p.posicion]), [["B", 1], ["C", 2], ["A", 3]]); // empate a 10 usos: gana mas CO2
  assert.deepEqual(b.ranking[0], { portal: "B", ahorroEur: 3, ahorroCo2Kg: 1, usos: 20, posicion: 1 });
  assert.equal(E.panelBarrio([{ portal: "A", ahorroEur: 1, ahorroCo2Kg: 2, usos: 1 }, { portal: "B", ahorroEur: 5, ahorroCo2Kg: 1, usos: 1 }], "eur").ranking[0].portal, "B");
  const vacio = E.panelBarrio(null);
  assert.deepEqual(vacio.ranking, []);
  assert.equal(vacio.ahorroConjuntoEur, 0);
  assert.equal(E.panelBarrio(DEMO.portales).ranking.length, 5);
});

test("modoCole: ranking por usos desplazados y 3 fichas sin cifras inventadas", () => {
  const c = E.modoCole([{ clase: "1º A", usosDesplazados: 5 }, { clase: "2º B", usosDesplazados: 9 }, { clase: "3º A", usosDesplazados: 5 }, { nombre: "4º C", usos: 7 }]);
  assert.deepEqual(c.ranking.map((x) => [x.clase, x.usosDesplazados, x.posicion]), [["2º B", 9, 1], ["4º C", 7, 2], ["1º A", 5, 3], ["3º A", 5, 4]]);
  assert.equal(c.fichas.length, 3);
  for (const f of c.fichas) {
    assert.ok(f.titulo && f.texto);
    assert.ok(!/\d/.test(f.titulo + f.texto), "las fichas no llevan cifras");
  }
  assert.deepEqual(E.modoCole(undefined).ranking, []);
  assert.equal(E.modoCole(DEMO.clases).ranking.length, 4);
});

test("S20: ni el modulo ni el demo mencionan enchufes", () => {
  const raiz = new URL("..", import.meta.url);
  for (const f of ["sostenibilidad.js", "data/demo.js"]) {
    assert.ok(!/enchuf|smart\s*plug/i.test(readFileSync(new URL(f, raiz), "utf8")), f);
  }
});

test("data/demo.js como script de navegador: window.DEMO", () => {
  const w = {};
  new Function("window", readFileSync(new URL("../data/demo.js", import.meta.url), "utf8"))(w);
  assert.equal(w.DEMO.simulado, true);
  assert.equal(w.DEMO.portales.length, 5);
  assert.equal(w.DEMO.clases.length, 4);
});

// ============================ T16 (S21): comparador, ventana, equivalencias, impacto, mensajes ============================
// Datos fijos: 5 horas, duracion 1. cKwh = [10,20,30,20,10]; g = intensidad de ren [10,50,90,50,30] = [333,185,37,185,259].
const P5 = [100, 200, 300, 200, 100];
const R5 = [10, 50, 90, 50, 30];

test("referenciasVentana: tres referencias distintas, empates -> la primera, equilibrada normalizada 50/50", () => {
  const r = E.referenciasVentana({ precios: P5, ren: R5, duracionH: 1 });
  assert.equal(r.n, 1);
  assert.equal(r.hayCo2, true);
  assert.equal(r.masBarata.inicio, 0); // empate 0 y 4 -> la primera
  assert.equal(r.masCara.inicio, 2);
  assert.equal(r.menosContamina.inicio, 2);
  assert.equal(r.masContaminante.inicio, 0);
  assert.equal(r.equilibrada.inicio, 4); // sumas normalizadas [1,1,1,1,0.75]
  close(r.masBarata.cKwh, 10);
  close(r.menosContamina.gKwh, 37);
  assert.equal(new Set([r.masBarata.inicio, r.menosContamina.inicio, r.equilibrada.inicio]).size, 3);
});

test("referenciasVentana: duracion 2 y redondeo hacia arriba (2,2 -> 3 h), cKwh = media/10", () => {
  const r = E.referenciasVentana({ precios: [300, 100, 100, 200, 200, 200], ren: null, duracionH: 2 });
  assert.deepEqual(r.franjas.map((f) => f.cKwh), [20, 10, 15, 20, 20]);
  assert.equal(r.masBarata.inicio, 1);
  assert.equal(r.masCara.inicio, 0); // empate 0,3,4 -> la primera
  assert.equal(E.referenciasVentana({ precios: [300, 100, 100, 200, 200, 200], ren: null, duracionH: 2.2 }).n, 3);
});

test("referenciasVentana: ren null -> sin CO2 (menosContamina/equilibrada null, hayCo2 false)", () => {
  const r = E.referenciasVentana({ precios: P5, ren: null, duracionH: 1 });
  assert.equal(r.hayCo2, false);
  assert.equal(r.menosContamina, null);
  assert.equal(r.masContaminante, null);
  assert.equal(r.equilibrada, null);
  assert.equal(r.franjas[0].gKwh, null);
  assert.equal(r.masBarata.inicio, 0);
});

test("referenciasVentana: bordes (ventana = duracion, duracion > ventana, entradas invalidas) y huecos de CO2", () => {
  const una = E.referenciasVentana({ precios: [100, 300], ren: [10, 90], duracionH: 2 });
  assert.equal(una.franjas.length, 1);
  assert.equal(una.masBarata.inicio, 0);
  assert.equal(una.menosContamina.inicio, 0);
  assert.equal(una.equilibrada.inicio, 0);
  assert.equal(E.referenciasVentana({ precios: [100, 300], ren: null, duracionH: 3 }), null);
  assert.equal(E.referenciasVentana({ precios: [], duracionH: 1 }), null);
  assert.equal(E.referenciasVentana({ precios: [100, "x"], duracionH: 1 }), null);
  assert.equal(E.referenciasVentana({ precios: [100, 200], duracionH: 0 }), null);
  // una hora sin CO2: sus franjas no cuentan para las referencias de CO2
  const h = E.referenciasVentana({ precios: [100, 100, 100], ren: [90, null, 10], duracionH: 1 });
  assert.equal(h.franjas[1].gKwh, null);
  assert.equal(h.menosContamina.inicio, 0);
  assert.equal(h.masContaminante.inicio, 2);
  // ren con otra longitud = no disponible
  assert.equal(E.referenciasVentana({ precios: P5, ren: [10, 20], duracionH: 1 }).hayCo2, false);
});

test("compararFranja: signo y texto (pasado y futuro), nunca 'ahorras'", () => {
  const refs = E.referenciasVentana({ precios: P5, ren: R5, duracionH: 1 });
  const c = E.compararFranja(refs, 2, "pasado"); // 30 c€ y 37 g
  close(c.vs.barata.dCent, 20);
  close(c.vs.barata.dPct, 200);
  close(c.vs.barata.dG, 37 - 333.0, 1e-6);
  assert.equal(c.vs.barata.texto, "Si hubieras usado esta franja habrías gastado 20,0 c€ más y emitido 296 g menos de CO₂ por cada kWh.");
  assert.equal(c.vs.menosContamina.misma, true);
  assert.equal(c.vs.menosContamina.texto, "Es justo esta franja.");
  assert.equal(c.seleccionada.inicio, 2);
  const f = E.compararFranja(refs, 2, "futuro");
  assert.equal(f.vs.barata.texto, "Si usas esta franja gastarás 20,0 c€ más y emitirás 296 g menos de CO₂ por cada kWh.");
  const inv = E.compararFranja(refs, 0, "pasado"); // la mas barata pero la mas sucia
  assert.equal(inv.vs.menosContamina.texto, "Si hubieras usado esta franja habrías gastado 20,0 c€ menos y emitido 296 g más de CO₂ por cada kWh.");
  assert.ok(inv.vs.menosContamina.dCent < 0 && inv.vs.menosContamina.dG > 0);
  for (const x of [c, f, inv]) for (const v of Object.values(x.vs)) assert.doesNotMatch(v.texto, /ahorra/i);
});

test("compararFranja: 'lo mismo' con diferencias minimas, titular y casos sin CO2", () => {
  const refs = E.referenciasVentana({ precios: P5, ren: R5, duracionH: 1 });
  const c = E.compararFranja(refs, 4, "pasado"); // mismo precio que la barata (empate), 74 g menos
  assert.equal(c.vs.barata.texto, "Si hubieras usado esta franja habrías gastado lo mismo y emitido 74 g menos de CO₂ por cada kWh.");
  assert.equal(c.titular, "Esta franja habría sido de las más baratas y habría emitido 222 g/kWh más de CO₂ que la menos contaminante.");
  assert.equal(E.compararFranja(refs, 2, "futuro").titular, "Esta franja te costará 20,0 c€/kWh más que la más barata y emite lo mismo de CO₂ que la menos contaminante.");
  const sin = E.compararFranja(E.referenciasVentana({ precios: P5, ren: null, duracionH: 1 }), 2, "pasado");
  assert.equal(sin.vs.menosContamina, null);
  assert.equal(sin.vs.equilibrada, null);
  assert.equal(sin.vs.barata.dG, null);
  assert.match(sin.vs.barata.texto, /CO₂ no disponible/);
  assert.match(sin.titular, /CO₂ no disponible/);
  assert.equal(E.compararFranja(refs, 9, "pasado"), null);
  assert.equal(E.compararFranja(null, 0), null);
  assert.match(E.textoDiferencia("pasado", 0.01, 0.1), /lo mismo por cada kWh/);
});

test("construirVentana: ultimas 24 h (cruza a ayer), recorte por falta de precios y borde de medianoche", () => {
  const dia = (b) => Array.from({ length: 24 }, (_, h) => b + h);
  const precios = { "2026-12-13": dia(100), "2026-12-14": dia(200), "2026-12-15": dia(300) };
  const ren = { "2026-12-13": dia(10), "2026-12-14": null };
  const v = E.construirVentana({ precios, ren, fecha: "2026-12-14", hora: 10, desde: -23, hasta: 0 });
  assert.equal(v.entradas.length, 24);
  assert.equal(v.completa, true);
  assert.deepEqual([v.entradas[0].fecha, v.entradas[0].h, v.entradas[0].off], ["2026-12-13", 11, -23]);
  assert.deepEqual([v.entradas[23].fecha, v.entradas[23].h, v.entradas[23].precio], ["2026-12-14", 10, 210]);
  assert.equal(v.entradas[0].ren, 21); // ren de ayer
  assert.equal(v.entradas[23].ren, null); // sin ren de hoy
  const sinAyer = E.construirVentana({ precios: { "2026-12-14": dia(200) }, fecha: "2026-12-14", hora: 10 });
  assert.equal(sinAyer.entradas.length, 11);
  assert.equal(sinAyer.corta, true);
  const f = E.construirVentana({ precios, fecha: "2026-12-14", hora: 22, desde: 0, hasta: 11 });
  assert.equal(f.entradas.length, 12);
  assert.deepEqual([f.entradas[2].fecha, f.entradas[2].h], ["2026-12-15", 0]);
  const fc = E.construirVentana({ precios: { "2026-12-14": dia(200) }, fecha: "2026-12-14", hora: 22, desde: 0, hasta: 11 });
  assert.equal(fc.entradas.length, 2);
  assert.equal(fc.corta, true);
  assert.equal(E.construirVentana({ precios: {}, fecha: "2026-12-14", hora: 5, desde: 0, hasta: 11 }).entradas.length, 0);
  assert.equal(E.construirVentana({ precios, fecha: "2026-12-14", hora: 23, desde: 0, hasta: 0 }).entradas[0].h, 23);
});

test("renovables: ayer se estima y se devuelve sin cambiar hoy/manana", async () => {
  const modelo = { coef: [45, 38, 12, 0.7, 4, -2] };
  const time = [];
  for (const d of ["2026-12-13", "2026-12-14", "2026-12-15"]) for (let h = 0; h < 24; h++) time.push(`${d}T${String(h).padStart(2, "0")}:00`);
  const pts = [0, 1].map(() => ({ hourly: { time, wind_speed_100m: time.map(() => 20), shortwave_radiation: time.map((_, i) => ((i % 24) > 8 && (i % 24) < 17 ? 300 : 0)) } }));
  const r = await E.cargarRenovables({ modelo, ahora: new Date(2026, 11, 14, 10), fetch: async () => ({ ok: true, json: async () => pts }) });
  assert.equal(r.ayer.length, 24);
  assert.equal(r.hoy.length, 24);
  assert.equal(r.manana.length, 24);
  const sin = E.renovablesDesdeMeteo(pts, modelo, "2026-12-14", "2026-12-15");
  assert.equal(sin.ayer, null);
  assert.equal(sin.hoy.length, 24);
  assert.equal((await E.cargarRenovables({ modelo: null })).ayer, null);
});

test("EQUIVALENCIAS_REALES: documentadas como orientativas y registradas en SUPUESTOS", () => {
  assert.deepEqual(E.EQUIVALENCIAS_REALES.map((e) => e.id).slice(0, 2), ["madrid_murcia", "madrid_barcelona"]);
  assert.equal(E.EQUIVALENCIAS_REALES.find((e) => e.id === "madrid_murcia").valor, 400);
  for (const e of E.EQUIVALENCIAS_REALES) {
    assert.ok(e.etiqueta && e.unidad && typeof e.valor === "number");
    assert.match(e.nota, /orientativo, a verificar con la fuente oficial antes de publicar/);
    assert.equal(E.SUPUESTOS["eq_" + e.id].valor, e.valor);
  }
  close(E.EQUIVALENCIAS_REALES.find((e) => e.id === "arbol_dia").valor, 21 / 365, 1e-4);
});

test("equivalenciasReales: coche, % de Madrid-Murcia, arbol; pequeno se muestra pequeno", () => {
  const e = E.equivalenciasReales(0.06); // 0,5 km
  close(e.km, 0.5);
  assert.equal(e.items[0].texto, "unos 500 m en un coche medio");
  assert.equal(e.items[1].texto, "el 0,1 % de un Madrid–Murcia (≈ 400 km, ≈ 48 kg de CO₂)");
  assert.equal(e.frase, "equivale a unos 500 m en coche (el 0,1 % de un Madrid–Murcia)");
  assert.equal(E.equivalenciasReales(0.001).items[1].texto.startsWith("menos del 0,1 % de un Madrid–Murcia"), true);
  assert.match(E.equivalenciasReales(0.001).frase, / \(menos del 0,1 % de un Madrid–Murcia\)$/);
  const g = E.equivalenciasReales(0.14);
  assert.equal(g.items[0].texto, "1,2 km en un coche medio");
  assert.equal(g.items[3].texto, "lo que absorbe un árbol en 2,4 días");
  assert.equal(E.equivalenciasReales(21).items[3].texto, "lo que absorbe un árbol en 1,0 años");
  assert.equal(E.equivalenciasReales(48).items[1].texto.startsWith("el 100 % de un Madrid–Murcia"), true);
  assert.equal(E.equivalenciasReales(-1), null);
  assert.equal(E.equivalenciasReales("x"), null);
});

test("impactoPotencial: automatico (1.000 hogares, 1 uso al dia, 1 kWh) con formula y suposiciones", () => {
  const im = E.impactoPotencial({ precios: P, ren: R });
  assert.equal(im.hogares, 1000);
  assert.equal(im.usosAlAnio, 365);
  close(im.ahorroEurUso, 0.2);
  close(im.ahorroCo2KgUso, (333 - 37) / 1000);
  close(im.anual.co2Kg, im.ahorroCo2KgUso * 365000, 1e-6);
  close(im.anual.eur, 0.2 * 365000, 1e-6);
  assert.match(im.supuestos, /1\.000 hogares · 1 uso al día · 1 kWh por uso/);
  assert.match(im.formula, /× 1\.000 hogares × 365 días = [\d.]+ kg de CO₂ al año/);
  const sin = E.impactoPotencial({ precios: P, ren: null });
  assert.equal(sin.ahorroCo2KgUso, null);
  assert.equal(sin.anual.co2Kg, null);
  assert.match(sin.formula, /€ al año/);
  assert.equal(E.impactoPotencial({ precios: [1] }), null);
  assert.equal(E.impactoPotencial({ precios: P, hogares: -1 }), null);
});

test("mensajeContextual: ahora bueno, mejor en N horas, dato del dia, sin falsa urgencia", () => {
  const horas = Array.from({ length: 12 }, (_, i) => 10 + i);
  const caro = Array.from({ length: 12 }, (_, i) => 300 - i * 10); // ahora es lo mas caro
  const sucio = Array.from({ length: 12 }, (_, i) => (i === 3 ? 90 : 10)); // limpio a las 13:00
  const m1 = E.mensajeContextual({ precios: caro.slice().reverse(), ren: null, horas });
  assert.equal(m1.id, "ahora");
  assert.equal(m1.estimado, false);
  assert.match(m1.texto, /^Ahora es buen momento: está entre las 3 horas más baratas de las próximas 12 h \(19,0 c€\/kWh\)\.$/);
  const m2 = E.mensajeContextual({ precios: caro, ren: sucio, horas });
  assert.equal(m2.id, "mejor-co2");
  assert.equal(m2.estimado, true);
  assert.equal(m2.texto, "En 3 horas (a las 13:00) la luz será un 89 % más limpia que ahora (≈ 37 frente a ≈ 333 g de CO₂/kWh).");
  const m3 = E.mensajeContextual({ precios: caro, ren: null, horas });
  assert.equal(m3.id, "mejor-precio");
  assert.match(m3.texto, /^En 11 horas \(a las 21:00\) la luz será un 37 % más barata que ahora \(19,0 frente a 30,0 c€\/kWh\)\.$/);
  const plano = E.mensajeContextual({ precios: Array(12).fill(200), ren: null, horas });
  assert.equal(plano, null); // sin diferencia real no se inventa nada
  const impacto = E.impactoPotencial({ precios: P, ren: R });
  const d = E.mensajeContextual({ precios: [200, 200, 200], ren: null, horas: [10, 11, 12], impacto });
  assert.equal(d.id, "dato");
  assert.equal(d.estimado, true);
  assert.match(d.texto, /^Dato de hoy: mover 1 kWh de la hora más sucia a la más limpia evita ≈ 296 g de CO₂, que equivale a /);
  assert.equal(E.mensajeContextual({ precios: "x", horas: [] }), null);
  for (const m of [m1, m2, m3, d]) assert.doesNotMatch(m.texto, /ya|última|no pierdas|corre|solo hoy/i);
});
