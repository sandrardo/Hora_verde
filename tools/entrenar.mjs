// Entrena el modelo diario de % renovable (REE) a partir del tiempo (Open-Meteo archivo).
// Uso: node tools/entrenar.mjs   -> escribe data/modelo.js
import { writeFileSync, mkdirSync } from "node:fs";

const REDATA = "https://apidatos.ree.es/es/datos/generacion/evolucion-renovable-no-renovable";
const LAT = "40.4,37.4,41.65,43.4", LON = "-3.7,-6.0,-0.9,-8.4";
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const iso = (d) => d.toISOString().slice(0, 10);
const media = (a) => a.reduce((s, x) => s + x, 0) / a.length;

async function getJson(url) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url);
    if (r.ok) return r.json();
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
  throw new Error("fallo " + url);
}

async function renovableReal(desde, hasta) {
  const out = {};
  let ini = new Date(desde);
  const fin = new Date(hasta);
  while (ini <= fin) {
    const fin2 = new Date(Math.min(+ini + 350 * 864e5, +fin));
    const j = await getJson(`${REDATA}?start_date=${iso(ini)}T00:00&end_date=${iso(fin2)}T23:59&time_trunc=day`);
    j.included.find((x) => x.type === "Renovable").attributes.values.forEach((v) => (out[v.datetime.slice(0, 10)] = v.percentage * 100));
    ini = new Date(+fin2 + 864e5);
  }
  return out;
}

async function tiempoDiario(desde, hasta) {
  const j = await getJson(
    `https://archive-api.open-meteo.com/v1/archive?latitude=${LAT}&longitude=${LON}&start_date=${desde}&end_date=${hasta}` +
      `&hourly=wind_speed_100m,shortwave_radiation&timezone=Europe%2FMadrid`
  );
  const pts = Array.isArray(j) ? j : [j];
  const t = pts[0].hourly.time;
  const por = {};
  t.forEach((s, i) => {
    const w = media(pts.map((p) => clamp(p.hourly.wind_speed_100m[i] / 40, 0, 1) ** 3));
    const sol = media(pts.map((p) => clamp(p.hourly.shortwave_radiation[i] / 500, 0, 1)));
    (por[s.slice(0, 10)] ||= { w: [], s: [] });
    por[s.slice(0, 10)].w.push(w);
    por[s.slice(0, 10)].s.push(sol);
  });
  const out = {};
  for (const [d, v] of Object.entries(por)) if (v.w.length === 24) out[d] = { w: media(v.w), s: media(v.s) };
  return out;
}

// Variables del modelo: [1, viento, sol, finde, sin(estacion), cos(estacion)]
export function variables(fecha, w, s) {
  const d = new Date(fecha + "T12:00:00Z");
  const doy = (d - new Date(Date.UTC(d.getUTCFullYear(), 0, 0))) / 864e5;
  const dow = d.getUTCDay();
  return [1, w, s, dow === 0 || dow === 6 ? 1 : 0, Math.sin((2 * Math.PI * doy) / 365), Math.cos((2 * Math.PI * doy) / 365)];
}

function resolver(X, y, lambda = 1e-3) {
  const n = X[0].length;
  const A = Array.from({ length: n }, () => Array(n + 1).fill(0));
  X.forEach((r, k) => {
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += r[i] * r[j]; A[i][n] += r[i] * y[k]; }
  });
  for (let i = 1; i < n; i++) A[i][i] += lambda * X.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; }
  }
  return A.map((r, i) => r[n] / r[i]);
}

const predecir = (b, x) => clamp(b.reduce((s, c, i) => s + c * x[i], 0), 5, 90);
const mae = (p, r) => media(p.map((v, i) => Math.abs(v - r[i])));
const rmse = (p, r) => Math.sqrt(media(p.map((v, i) => (v - r[i]) ** 2)));

const hasta = iso(new Date(Date.now() - 3 * 864e5));
const desde = iso(new Date(Date.now() - 1100 * 864e5));
console.log("Descargando", desde, "->", hasta);
const [real, tiempo] = await Promise.all([renovableReal(desde, hasta), tiempoDiario(desde, hasta)]);
const dias = Object.keys(real).filter((d) => tiempo[d]).sort();
console.log("Dias con datos:", dias.length);

const X = dias.map((d) => variables(d, tiempo[d].w, tiempo[d].s));
const y = dias.map((d) => real[d]);
const corte = Math.floor(dias.length * 0.8);
const b1 = resolver(X.slice(0, corte), y.slice(0, corte));
const pTest = X.slice(corte).map((x) => predecir(b1, x)), rTest = y.slice(corte);
const mediaTrain = media(y.slice(0, corte));
const ayer = y.slice(corte - 1, -1); // baseline: "igual que el dia anterior"
const ssRes = rTest.reduce((s, v, i) => s + (v - pTest[i]) ** 2, 0);
const ssTot = rTest.reduce((s, v) => s + (v - media(rTest)) ** 2, 0);
const validacion = {
  dias_entrenamiento: corte,
  dias_prueba: dias.length - corte,
  periodo_prueba: [dias[corte], dias[dias.length - 1]],
  mae_modelo: +mae(pTest, rTest).toFixed(2),
  rmse_modelo: +rmse(pTest, rTest).toFixed(2),
  r2: +(1 - ssRes / ssTot).toFixed(3),
  mae_media_historica: +mae(rTest.map(() => mediaTrain), rTest).toFixed(2),
  mae_igual_que_ayer: +mae(ayer, rTest).toFixed(2),
};
console.log(validacion);

// Modelo final con todos los datos.
const b = resolver(X, y);
const serie = dias.slice(corte).slice(-60).map((d, i, arr) => {
  const k = dias.indexOf(d);
  return { d, real: +y[k].toFixed(1), pred: +predecir(b1, X[k]).toFixed(1) };
});
mkdirSync(new URL("../data/", import.meta.url), { recursive: true });
const modeloObj = {
  generado: new Date().toISOString(), variables: ["1", "viento", "sol", "finde", "sin_est", "cos_est"],
  coef: b, validacion, serie_prueba: serie,
  nota: "Entrenado con tiempo de reanalisis (Open-Meteo) y renovable diaria real (REE). Validacion cronologica: 80 % entrenar, 20 % probar.",
};
writeFileSync(new URL("../data/modelo.js", import.meta.url), "window.MODELO = " + JSON.stringify(modeloObj, null, 1) + ";\n");
console.log("Escrito data/modelo.js");
