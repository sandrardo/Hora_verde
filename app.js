// Hora Verde (Hora verde) - web de escritorio. Datos reales de REE (PVPC por hora, EUR/MWh).
// La logica de calculo vive en sostenibilidad.js (window.EcoSost); los datos de demostracion en data/demo.js (window.DEMO).
const API = "https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real";
const ES = window.EcoSost;
const DEMO = window.DEMO;

// Demo: porcentajes ya calculados de las tres componentes de la puntuacion de habito,
// mas potencia contratada (kW), personas y ahorro semanal (EUR) para los dos rankings (concepto).
const CASAS_DEMO = [
  { casa: "La batcueva", verdes: 90, mejora: 95, constancia: 92, potenciaKw: 5.75, personas: 1, ahorroEur: 14 },
  { casa: "Casa Julia", verdes: 88, mejora: 80, constancia: 96, potenciaKw: 3.45, personas: 2, ahorroEur: 12 },
  { casa: "Los Pinos", verdes: 75, mejora: 85, constancia: 80, potenciaKw: 4.6, personas: 4, ahorroEur: 11.5 },
  { casa: "El Nido", verdes: 70, mejora: 60, constancia: 75, potenciaKw: 2.3, personas: 2, ahorroEur: 8.5 },
  { casa: "Villa Sol", verdes: 55, mejora: 70, constancia: 60, potenciaKw: 3.45, personas: 5, ahorroEur: 9.5 },
];
const puntos = (c) => Math.round(c.verdes * 0.5 + c.mejora * 0.3 + c.constancia * 0.2);
// Propuesta (a calibrar): referencia = potenciaKw * (0.5 + 0.25 * personas); esfuerzo = ahorro / referencia.
const referencia = (c) => c.potenciaKw * (0.5 + 0.25 * c.personas);
const esfuerzo = (c) => c.ahorroEur / referencia(c);

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(2, "0");
const cent = (v) => (v / 10).toFixed(1).replace(".", ",") + " c€/kWh"; // EUR/MWh -> c€/kWh
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hhh = (h) => pad(((h % 24) + 24) % 24) + ":00";
const TAG_EST = '<span class="tag t-est">Estimado</span>';

let datos = { hoy: null, manana: null, renovS: undefined, mix: undefined };

// Estado de la recomendacion (compartido por Inicio y Mis aparatos).
const rec = { peso: 0.5, limite: 24, dia: "manana", diaElegido: false, demo: false, aparato: "lavadora" };
const AP_WEB = ["lavadora", "lavavajillas", "coche", "termo"]; // el calefactor sigue en la calculadora completa
const apDef = (id) => ES.APARATOS.find((a) => a.id === id);
const ajustes = {};
const ajusteDe = (id) => ajustes[id] || (ajustes[id] = { kwh: apDef(id).kwh, dur: apDef(id).duracionH });
const REF_HABITUAL = 19; // hora de uso de referencia cuando se compara un dia que no es hoy

// localStorage puede fallar (modo privado, file://): se cae a memoria.
const memoria = {};
const almacen = (() => {
  try { localStorage.setItem("ahorralux_test", "1"); localStorage.removeItem("ahorralux_test"); return localStorage; }
  catch (e) { return { getItem: (k) => (k in memoria ? memoria[k] : null), setItem: (k, v) => { memoria[k] = String(v); }, removeItem: (k) => { delete memoria[k]; } }; }
})();
const leerJSON = (k, def) => { try { const v = JSON.parse(almacen.getItem(k) || "null"); return v === null ? def : v; } catch (e) { return def; } };
const guardarJSON = (k, v) => { try { almacen.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } };

function fechaISO(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function cargarDia(offset) {
  const f = fechaISO(offset);
  const res = await fetch(`${API}?start_date=${f}T00:00&end_date=${f}T23:59&time_trunc=hour`);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const json = await res.json();
  const pvpc = json.included.find((x) => x.type === "PVPC") || json.included[0];
  (datos.upd = datos.upd || {})[offset] = pvpc.attributes["last-update"];
  const vals = pvpc.attributes.values.map((v) => v.value);
  return vals.length === 24 ? vals : null;
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const media = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const f2 = (x, d = 2) => x.toFixed(d).replace(".", ",");

function simulado() {
  return Array.from({ length: 24 }, (_, h) =>
    Math.round(90 + 80 * Math.cos(((h - 3) / 24) * 2 * Math.PI) ** 2 + (h >= 19 && h <= 22 ? 90 : 0))
  );
}

function niveles(vals) {
  const o = [...vals].sort((a, b) => a - b);
  const bajo = o[Math.floor(vals.length / 3)];
  const alto = o[Math.floor((vals.length * 2) / 3)];
  return vals.map((v) => (v <= bajo ? "g" : v >= alto ? "r" : "m"));
}
const NOMBRE_NIVEL = { g: "Barata", m: "Media", r: "Cara" };

function mejorVentana(vals, n, desde = 0) {
  let best = -1, bestSum = Infinity;
  for (let i = desde; i + n <= vals.length; i++) {
    const s = vals.slice(i, i + n).reduce((a, b) => a + b, 0);
    if (s < bestSum) { bestSum = s; best = i; }
  }
  return best === -1 ? mejorVentana(vals, n, 0) : best;
}

const horaAhora = () => new Date().getHours();

/* ---------------- Fuente de datos de la recomendacion ---------------- */
// Real (hoy / manana) o dia de ejemplo con contraste (DEMO.diaContraste).
function fuente() {
  if (rec.demo && DEMO) {
    const d = DEMO.diaContraste;
    return { id: "demo", precios24: d.precios24, ren24: d.ren24Prediccion, hoy: false, etiqueta: "Datos simulados", simulado: true };
  }
  if (!datos.hoy) return { id: "hoy", precios24: null, ren24: null, hoy: true, etiqueta: "Cargando…", simulado: false };
  const d = rec.dia === "manana" && datos.manana ? "manana" : "hoy";
  return {
    id: d, precios24: datos[d], ren24: (datos.renovS && datos.renovS[d]) || null, hoy: d === "hoy",
    etiqueta: datos.simulado ? "Datos de ejemplo (sin conexión)" : "Datos reales de REE", simulado: !!datos.simulado,
  };
}

function textoRec(R, base, eur, co2, f) {
  const F = ES.formato, h = F.hora(R.inicio);
  if (!base) return `Hora recomendada: ${h}`;
  if (R.inicio === base.inicio)
    return f.hoy ? `Hora recomendada: ${h}. Ya estás en la mejor hora` : `Hora recomendada: ${h}, tu hora habitual: no hay otra mejor dentro de tu límite`;
  const E = F.eur(Math.abs(eur));
  const ge = eur >= 0.005, pe = eur <= -0.005;
  if (co2 === null) return `Hora recomendada: ${h}, ${ge ? "ahorras " + E : pe ? "pagas " + E + " más" : "mismo coste"}. Sin estimación de renovables no se compara el CO₂`;
  const C = F.co2(Math.abs(co2));
  const gc = co2 >= 0.005, pc = co2 <= -0.005;
  if (ge && gc) return `Hora recomendada: ${h}, ahorras ${E} y ${C} de CO₂`;
  if (ge && pc) return `Hora recomendada: ${h}, ahorras ${E}, aunque emite ${C} más de CO₂`;
  if (pe && gc) return `Hora recomendada: ${h}, evitas ${C} de CO₂, aunque pagas ${E} más`;
  if (ge) return `Hora recomendada: ${h}, ahorras ${E} (el CO₂ es casi el mismo)`;
  if (gc) return `Hora recomendada: ${h}, evitas ${C} de CO₂ (el coste es casi el mismo)`;
  return `Hora recomendada: ${h}. Apenas cambia el coste ni el CO₂ frente a tu hora de referencia`;
}

// Recomendacion con el peso del deslizador y la hora limite sobre la fuente activa.
function recomendar(kwh, dur, f) {
  f = f || fuente();
  if (!f.precios24) return { f, R: null, texto: "Cargando precios…" };
  const d = Math.max(1, Math.ceil(dur) || 1);
  const desde = f.hoy ? horaAhora() : 0;
  const r = ES.recomendarConPeso({ precios24: f.precios24, ren24: f.ren24, kwh, duracionH: d, peso: rec.peso, horaLimite: rec.limite, desdeHora: desde });
  if (!r.recomendada) return { f, R: null, d, texto: r.texto + (f.hoy && datos.manana ? ". Prueba con mañana." : ".") };
  const R = r.recomendada;
  let base = r.ahora, refH = desde;
  if (!f.hoy) { // baseline: la hora de uso habitual de referencia (19:00), sin tener en cuenta el limite
    refH = Math.min(REF_HABITUAL, 24 - d);
    base = ES.calcularOpciones({ kwh, precios24: f.precios24, ren24: f.ren24, duracionH: d, desdeHora: 0 }).opciones.find((o) => o.inicio === refH) || null;
  }
  const ahorroEur = base ? base.costeEur - R.costeEur : null;
  const ahorroCo2 = base && base.co2Kg !== null && R.co2Kg !== null ? base.co2Kg - R.co2Kg : null;
  return { f, R, base, refH, d, ahorroEur, ahorroCo2, texto: textoRec(R, base, ahorroEur, ahorroCo2, f) };
}

const fEur = (x) => f2(x, Math.abs(x) < 0.1 ? 3 : 2) + " €";
const fKg = (x) => f2(x, Math.abs(x) < 1 ? 3 : 2) + " kg";

/* ---------------- Tendencia semanal ---------------- */
const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
async function cargarSemana() {
  try {
    const a = fechaISO(-6), b = fechaISO(1);
    const res = await fetch(`${API}?start_date=${a}T00:00&end_date=${b}T23:59&time_trunc=hour`);
    if (!res.ok) throw new Error(res.status);
    const j = await res.json();
    const vals = (j.included.find((x) => x.type === "PVPC") || j.included[0]).attributes.values;
    const por = {};
    vals.forEach((v) => { const d = v.datetime.slice(0, 10), h = Number(v.datetime.slice(11, 13)); (por[d] = por[d] || [])[h] = v.value; });
    const dias = Object.keys(por).sort().filter((d) => por[d].filter((x) => x !== undefined).length >= 20);
    if (dias.length < 3) throw new Error("pocos dias");
    dibujarSemana(dias, por);
  } catch (e) {
    $("sem-fuente").textContent = "No se pudieron cargar los datos de la semana.";
  }
}

function dibujarSemana(dias, por) {
  $("sem-fuente").textContent = "Datos reales de Red Eléctrica (PVPC) de " + dias.length + " días" + (dias.includes(fechaISO(1)) ? ", incluido mañana (ya publicado)." : ".");
  const medias = dias.map((d) => media(por[d].filter((x) => x !== undefined)));
  const mSem = media(medias);
  const iMin = medias.indexOf(Math.min(...medias)), iMax = medias.indexOf(Math.max(...medias));
  const nombre = (d) => (d === fechaISO(1) ? "mañana" : DIAS[new Date(d + "T12:00:00").getDay()] + " " + d.slice(8));
  const hoyMed = medias[dias.indexOf(fechaISO(0))] ?? medias[medias.length - 1];
  const difHoy = Math.round(((hoyMed - mSem) / mSem) * 100);
  const stat = (b, s) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`;
  $("sem-stats").innerHTML =
    stat(cent(mSem), "precio medio de la semana") + stat(nombre(dias[iMin]), "día más barato") + stat(nombre(dias[iMax]), "día más caro") +
    stat((difHoy > 0 ? "+" : "") + difHoy + " %", "hoy frente a la media");

  // media por hora del dia
  const porHora = Array.from({ length: 24 }, (_, h) => media(dias.map((d) => por[d][h]).filter((x) => x !== undefined)));
  const top = porHora.map((v, h) => ({ v, h })).sort((a, b) => a.v - b.v).slice(0, 3);
  const caras = porHora.map((v, h) => ({ v, h })).sort((a, b) => b.v - a.v).slice(0, 3).map((x) => pad(x.h) + ":00");
  $("sem-resumen").textContent =
    `Esta semana la luz ha sido más barata sobre las ${top.map((x) => pad(x.h) + ":00").join(", ")} y más cara hacia las ${caras.join(", ")}. Hoy está ${Math.abs(difHoy)} % ${difHoy > 0 ? "por encima" : "por debajo"} de la media.`;

  const maxM = Math.max(...medias), minM = Math.min(...medias);
  const [t1, t2] = [minM + (maxM - minM) / 3, minM + (2 * (maxM - minM)) / 3];
  $("sem-dias").innerHTML = medias.map((m, i) => `<div><i style="height:${(m / maxM) * 120}px;background:${m <= t1 ? "#1f9d55" : m <= t2 ? "#e8a317" : "#e0524d"}" title="${cent(m)}"></i><b>${(m / 10).toFixed(1).replace(".", ",")}</b><br>${nombre(dias[i])}</div>`).join("");

  const todos = dias.flatMap((d) => por[d]).filter((x) => x !== undefined).sort((a, b) => a - b);
  const q1 = todos[Math.floor(todos.length / 3)], q2 = todos[Math.floor((todos.length * 2) / 3)];
  const col = (v) => (v === undefined ? "#e2ece5" : v <= q1 ? "#1f9d55" : v <= q2 ? "#e8a317" : "#e0524d");
  $("sem-mapa").innerHTML = "<b></b>" + Array.from({ length: 24 }, (_, h) => `<span class="hh">${h % 3 === 0 ? pad(h) : ""}</span>`).join("") +
    dias.map((d) => `<b>${nombre(d)}</b>` + Array.from({ length: 24 }, (_, h) => `<span style="background:${col(por[d][h])}" title="${nombre(d)} ${pad(h)}:00 · ${por[d][h] === undefined ? "sin dato" : cent(por[d][h])}"></span>`).join("")).join("");

  const maxH = Math.max(...porHora);
  $("sem-horas").innerHTML = top.map(({ v, h }) => `<li><b>${pad(h)}:00</b><div class="bar"><i style="width:${(v / maxH) * 100}%;background:var(--g)"></i></div><span>${cent(v)}</span></li>`).join("");
}
/* ---------------- Comunidad ---------------- */
function casasGuardadas() {
  try { return JSON.parse(localStorage.getItem("eco-mi-casa") || "null"); } catch { return null; }
}

let rankTab = "abs";
function todasLasCasas() {
  const mia = casasGuardadas();
  const base = mia ? [{ potenciaKw: 3.45, personas: 3, ahorroEur: 10.5, ...mia, mia: true }] : [];
  return [...CASAS_DEMO, ...base].map((c) => ({ ...c, pts: puntos(c), ref: referencia(c), esf: esfuerzo(c) }));
}

function dibujarComunidad() {
  const esf = rankTab === "esf";
  const todas = todasLasCasas().sort((a, b) => (esf ? b.esf - a.esf : b.ahorroEur - a.ahorroEur));
  const val = (c) => (esf ? c.esf : c.ahorroEur);
  const txt = (c) => (esf ? f2(c.esf) + " de esfuerzo" : f2(c.ahorroEur, 1) + " € ahorrados");
  $("rk-abs").className = esf ? "" : "on"; $("rk-abs").setAttribute("aria-selected", String(!esf));
  $("rk-esf").className = esf ? "on" : ""; $("rk-esf").setAttribute("aria-selected", String(esf));
  $("rk-desc").textContent = esf
    ? "Concepto: premia el esfuerzo según la potencia contratada y las personas de la casa. Datos de demostración."
    : "Quién más ahorra en euros, sin ajustar por tamaño de casa. Datos de demostración.";
  const julia = CASAS_DEMO[1];
  $("rk-ejemplo").textContent = `Ejemplo (Casa Julia, demo): referencia = ${f2(julia.potenciaKw)} × (0,5 + 0,25 × ${julia.personas}) = ${f2(referencia(julia))}; esfuerzo = ${f2(julia.ahorroEur, 1)} / ${f2(referencia(julia))} = ${f2(esfuerzo(julia))}.`;

  const orden = [todas[1], todas[0], todas[2]]; // 2º, 1º, 3º
  const clase = ["p2", "p1", "p3"], medalla = ["🥈", "🥇", "🥉"];
  $("podium").innerHTML = orden
    .map((c, i) => `<div class="pod ${clase[i]}"><div class="name">${esc(c.casa)}</div><div class="sc">${txt(c)}</div><div class="block">${medalla[i]}</div></div>`)
    .join("");

  const maxV = val(todas[0]) || 1;
  const fila = (c, i) => `<li class="${c.mia ? "me" : ""}"><b>${i + 1}</b>
      <div>${esc(c.casa)}${c.mia ? " (tú)" : ""}<div class="sub">${f2(c.potenciaKw)} kW · ${c.personas} ${c.personas === 1 ? "persona" : "personas"} · ${txt(c)}</div><div class="bar"><i style="width:${(val(c) / maxV) * 100}%"></i></div></div><b>${f2(val(c), esf ? 2 : 1)}</b></li>`;
  const miPos = todas.findIndex((c) => c.mia);
  $("ranking").innerHTML = todas.slice(0, 3).map(fila).join("") +
    (miPos >= 3 ? `<li class="me"><b>${miPos + 1}</b><div>${esc(todas[miPos].casa)} (tú)<div class="sub">Fuera del top 3 esta semana</div></div><b>${f2(val(todas[miPos]), esf ? 2 : 1)}</b></li>` : "");

  const usos = 2;
  $("reto-bar").style.width = `${(usos / 3) * 100}%`;
  $("reto-txt").textContent = `${usos} de 3 usos movidos a horas verdes. ¡Te falta 1!`;
  $("badges").innerHTML = [
    ["🌱", "Primera hora verde", true],
    ["🔥", "3 días seguidos", true],
    ["🏆", "Top 3 semanal", miPos >= 0 && miPos < 3],
  ].map(([i, t, on]) => `<span class="badge ${on ? "" : "off"}">${i} ${t}</span>`).join("");
}

$("unirse").onsubmit = (e) => {
  e.preventDefault();
  const nombre = $("nombre-casa").value.trim();
  if (!nombre) { $("join-msg").textContent = "Escribe un nombre para tu casa."; return; }
  localStorage.setItem("eco-mi-casa", JSON.stringify({ casa: nombre, verdes: 82, mejora: 78, constancia: 85, potenciaKw: 3.45, personas: 3, ahorroEur: 10.5 }));
  $("join-msg").textContent = `¡Bienvenido a la comunidad, ${nombre}! (valores de ejemplo en la demo: 3,45 kW, 3 personas)`;
  dibujarComunidad();
};
$("rk-abs").onclick = () => { rankTab = "abs"; dibujarComunidad(); };
$("rk-esf").onclick = () => { rankTab = "esf"; dibujarComunidad(); };

/* ---------------- WhatsApp ---------------- */
function mensaje() {
  const vals = datos.hoy;
  if (!vals) return;
  const w = mejorVentana(vals, 2);
  const niv = niveles(vals);
  const caras = niv.map((n, h) => (n === "r" ? h : -1)).filter((h) => h >= 0);
  const evitar = caras.length ? `Evita, si puedes, ${caras.length} horas caras (sobre todo ${pad(caras[0])}:00).` : "";
  $("mensaje").textContent =
    `☀️ Buenos días. Hoy la luz es más barata de ${pad(w)}:00 a ${pad(w + 2)}:00.\n` +
    `Buen momento para la lavadora o el lavavajillas.\n${evitar}`;
}
async function cargarRenov() {
  try { datos.renovS = await EcoSost.cargarRenovables(); } catch (e) { datos.renovS = { hoy: null, manana: null }; }
  pintarInicioYAparatos(); dibujarCalc(); dibujarCO2(); dibujarImpacto();
}

function initCalc() {
  const ap = EcoSost.APARATOS;
  $("c-aparato").innerHTML = ap.map((a) => `<option value="${a.id}">${a.emoji} ${a.nombre}</option>`).join("");
  $("c-hora").innerHTML = Array.from({ length: 24 }, (_, h) => `<option value="${h}">${hhh(h)}</option>`).join("");
  const poner = () => {
    const a = ap.find((x) => x.id === $("c-aparato").value) || ap[0];
    $("c-kwh").value = a.kwh; $("c-dur").value = a.duracionH;
  };
  poner();
  $("c-hora").value = String(Math.min(23, horaAhora() + 1));
  $("c-aparato").onchange = () => { poner(); dibujarCalc(); };
  for (const id of ["c-kwh", "c-dur", "c-hora"]) $(id).oninput = dibujarCalc;
  $("c-dia").onchange = () => {
    $("c-hora").value = $("c-dia").value === "hoy" ? String(Math.min(23, horaAhora() + 1)) : "9";
    dibujarCalc();
  };
  $("supuestos").querySelector("tbody").innerHTML = Object.values(EcoSost.SUPUESTOS)
    .map((s) => `<tr><th scope="row">${s.etiqueta}</th><td>${typeof s.valor === "number" ? String(s.valor).replace(".", ",") : s.valor}</td><td>${s.unidad || "–"}</td><td>${s.nota}</td></tr>`).join("");
}

let calcListo = false;
function dibujarCalc() {
  const cont = $("c-cards");
  if (!cont || !datos.hoy) return;
  const manOk = !!datos.manana;
  if (!calcListo) { // primera vez con datos: si hoy ya no queda margen para la tanda, se propone mañana
    calcListo = true;
    if (manOk && horaAhora() + 1 + Math.ceil(parseFloat($("c-dur").value) || 1) > 24) { $("c-dia").value = "manana"; $("c-hora").value = "9"; }
  }
  $("c-dia").querySelector('option[value="manana"]').disabled = !manOk;
  const d = $("c-dia").value === "manana" && manOk ? "manana" : "hoy";
  if (d !== $("c-dia").value) $("c-dia").value = d;
  const kwh = parseFloat($("c-kwh").value), dur = parseFloat($("c-dur").value), hora = Number($("c-hora").value);
  const ren = datos.renovS && datos.renovS[d] ? datos.renovS[d] : null;
  const aviso = $("c-aviso");
  const msg = [];
  if (datos.simulado) msg.push("Sin conexión con Red Eléctrica: los precios son de ejemplo.");
  if (datos.renovS === undefined) msg.push("Cargando la estimación de CO₂…");
  else if (!ren) msg.push("CO₂ no disponible ahora: no se pudo calcular la estimación de renovables. Se muestran solo los costes.");
  const r = EcoSost.calcularOpciones({ kwh, precios24: datos[d], ren24: ren, horaInicio: hora, duracionH: dur, desdeHora: d === "hoy" ? horaAhora() : 0 });
  if (!r.opciones.length) {
    msg.push("No hay franjas posibles con estos datos (hoy ya no queda margen antes de medianoche o los valores no son válidos). Prueba con mañana u otra duración.");
    aviso.textContent = msg.join(" "); aviso.hidden = false; cont.innerHTML = ""; return;
  }
  if (!r.elegida) msg.push("Tu hora de inicio no cabe antes de medianoche con esa duración: elige una hora anterior.");
  aviso.textContent = msg.join(" "); aviso.hidden = !msg.length;
  const cmp = EcoSost.comparativa(r);
  const def = [
    ["elegida", "A tu hora", r.elegida, cmp && cmp.porOpcion.elegida],
    ["barata", "La más barata", r.masBarata, cmp && cmp.porOpcion.barata],
    ["cara", "La más cara", r.masCara, null],
    ["limpia", "La que menos contamina", r.menosContamina, cmp && cmp.porOpcion.menosContamina],
    ["medio", "El punto medio (precio + CO₂)", r.equilibrada, cmp && cmp.porOpcion.equilibrada],
  ];
  cont.innerHTML = def.map(([k, titulo, o, c]) => {
    if (!o) {
      const t = k === "elegida" ? "Sin cálculo: la hora elegida no cabe en el día." : "CO₂ no disponible: sin estimación de renovables no se puede calcular esta opción.";
      return `<article class="cardc ${k} vacia"><h3>${titulo}</h3><span class="est">Estimado</span><p class="muted">${t}</p></article>`;
    }
    let ahorro = "";
    if (k === "cara") ahorro = '<p class="ahorro">Es la referencia de las comparaciones.</p>';
    else if (c) {
      const eur = c.ahorroEurVsCara;
      ahorro = `<p class="ahorro">${eur >= 0.0005 ? `Ahorras ${fEur(eur)} (${f2(c.ahorroPctVsCara, 0)} %)` : eur <= -0.0005 ? `Pagas ${fEur(-eur)} más` : "Mismo coste"} frente a la más cara.</p>`;
      if (c.ahorroCo2KgVsCara !== null) {
        const q = c.ahorroCo2KgVsCara > 0.00005 ? EcoSost.equivalencias(c.ahorroCo2KgVsCara) : null;
        ahorro += `<p class="ahorro">${Math.abs(c.ahorroCo2KgVsCara) < 0.0005 ? "Misma emisión de CO₂" : c.ahorroCo2KgVsCara > 0 ? `Evitas ${fKg(c.ahorroCo2KgVsCara)} de CO₂` : `Emites ${fKg(-c.ahorroCo2KgVsCara)} más de CO₂`}.${q ? " " + q.texto + "." : ""}</p>`;
      }
    }
    if (k === "elegida" && cmp && cmp.sobrecosteElegidaVsBarata !== null)
      ahorro += `<p class="muted small">Frente a la más barata: ${cmp.sobrecosteElegidaVsBarata >= 0.0005 ? "pagas " + fEur(cmp.sobrecosteElegidaVsBarata) + " más" : "no pagas más"}.</p>`;
    return `<article class="cardc ${k}"><h3>${titulo}</h3><span class="est">Estimado</span>
      <p class="rango">${hhh(o.inicio)} – ${hhh(o.fin)}</p>
      <p class="coste">${fEur(o.costeEur)}</p>
      <p class="co2">${o.co2Kg === null ? "CO₂ no disponible" : fKg(o.co2Kg) + " de CO₂"}</p>${ahorro}</article>`;
  }).join("");
}

let co2Dia = "hoy";
function dibujarCO2() {
  const el = $("co2-chart");
  if (!el) return;
  $("btn-co2-hoy").className = co2Dia === "hoy" ? "on" : "";
  $("btn-co2-manana").className = co2Dia === "manana" ? "on" : "";
  const ren = datos.renovS && datos.renovS[co2Dia];
  $("co2-etiqueta").textContent = "Estimación propia, no dato oficial." + (datos.renovS && datos.renovS.fuente ? " Fuente: " + datos.renovS.fuente + "." : "");
  if (!ren) {
    el.innerHTML = "";
    $("co2-resumen").textContent = datos.renovS === undefined ? "Cargando la estimación…" : "CO₂ no disponible " + (co2Dia === "hoy" ? "para hoy" : "para mañana") + ": no se pudo calcular la estimación de renovables.";
    return;
  }
  const g = ren.map(EcoSost.intensidadCO2);
  const mx = Math.max(...g), mn = Math.min(...g);
  const lo = mn + (mx - mn) / 3, hi = mn + (2 * (mx - mn)) / 3;
  const ahora = co2Dia === "hoy" ? horaAhora() : -1;
  el.innerHTML = g.map((v, h) => `<div class="${v <= lo ? "" : v >= hi ? "r" : "m"} ${h === ahora ? "now" : ""}" style="height:${Math.max(6, (v / (mx || 1)) * 100)}%" title="${pad(h)}:00 · ${f2(v, 0)} g CO₂/kWh (estimado) · renovables ~${Math.round(ren[h])} %"></div>`).join("");
  $("co2-resumen").textContent = `Hora estimada más limpia: ${hhh(g.indexOf(mn))} (${f2(mn, 0)} g/kWh). Más contaminante: ${hhh(g.indexOf(mx))} (${f2(mx, 0)} g/kWh).`;
}

function dibujarImpacto() {
  if (!$("i-hogares")) return;
  const hog = Number($("i-hogares").value), usos = Number($("i-usos").value);
  $("i-hogares-v").textContent = hog.toLocaleString("es-ES");
  const ren = datos.renovS && (datos.renovS.hoy || datos.renovS.manana);
  if (!ren || !datos.hoy) {
    $("i-texto").textContent = datos.renovS === undefined ? "Cargando la estimación…" : "Impacto no disponible: falta la estimación de renovables.";
    $("i-formula").textContent = "";
    return;
  }
  const lav = EcoSost.APARATOS[0];
  const r = EcoSost.calcularOpciones({ kwh: lav.kwh, precios24: datos.hoy, ren24: ren, duracionH: lav.duracionH });
  const cmp = EcoSost.comparativa(r);
  const ahorro = cmp && cmp.ahorroCo2KgVsCara;
  const e = ahorro === null || ahorro === undefined ? null : EcoSost.escalarComunidad(Math.max(0, ahorro), hog, usos);
  if (!e) { $("i-texto").textContent = "Impacto no disponible."; $("i-formula").textContent = ""; return; }
  $("i-texto").textContent = e.texto + ".";
  $("i-formula").textContent = "Cálculo: " + e.formula + ". Ahorro por uso = CO₂ de una lavadora en la hora estimada más contaminante menos la más limpia.";
}

function dibujarTipos() {
  const card = (t) => `<article class="tipo"><h4><span aria-hidden="true">${t.emoji}</span> ${t.nombre}</h4><p>${t.queEs}</p>
    <p><b>Ventajas:</b> ${t.pros.join("; ")}.</p><p><b>Inconvenientes:</b> ${t.contras.join("; ")}.</p>
    <p class="muted small">Emisiones orientativas: ${t.emisionesOrientativas}. ${t.nota}</p></article>`;
  $("tipos-ren").innerHTML = EcoSost.TIPOS_ENERGIA.filter((t) => t.renovable).map(card).join("");
  $("tipos-nor").innerHTML = EcoSost.TIPOS_ENERGIA.filter((t) => !t.renovable).map(card).join("");
}
$("btn-co2-hoy").onclick = () => { co2Dia = "hoy"; dibujarCO2(); };
$("btn-co2-manana").onclick = () => { if (datos.renovS && datos.renovS.manana) { co2Dia = "manana"; dibujarCO2(); } };
$("i-hogares").oninput = dibujarImpacto;
$("i-usos").oninput = dibujarImpacto;

/* ---------------- Inicio: estado de la red ahora ---------------- */
// Puntuacion combinada por hora (mitad precio, mitad CO2 estimado si lo hay), normalizada dentro del dia.
function puntuacionHoras(d) {
  const p = datos[d], r = datos.renovS && datos.renovS[d];
  if (!p) return null;
  const n = (a) => { const mn = Math.min(...a), mx = Math.max(...a); return a.map((v) => (v - mn) / (mx - mn || 1)); };
  if (!r) return p;
  const np = n(p), nc = n(r.map((x) => ES.intensidadCO2(x)));
  return np.map((v, h) => 0.5 * v + 0.5 * nc[h]);
}

// Misma regla que la app (pestana Verde): la franja de 2 h con menos CO2 de las proximas 12 h.
function proximaLimpia() {
  const h = horaAhora(), R = datos.renovS;
  if (!R || !R.hoy || !ES.referenciasVentana) return null;
  const precios = [], ren = [], hs = [];
  for (let k = 0; k < 12; k++) {
    const t = h + k, d = t < 24 ? "hoy" : "manana", hh = t % 24;
    const p = datos[d] && datos[d][hh], r = R[d] && R[d][hh];
    if (!Number.isFinite(p) || !Number.isFinite(r)) break;
    precios.push(p); ren.push(r); hs.push({ hh, man: d === "manana" });
  }
  if (precios.length < 3) return null;
  const res = ES.referenciasVentana({ precios, ren, duracionH: 2 });
  const b = res && res.menosContamina;
  if (!b || !Number.isFinite(b.gKwh)) return null;
  const g = `≈ ${Math.round(b.gKwh)} g CO₂/kWh`, n = precios.length;
  const a = hs[b.inicio], fin = (hs[b.fin - 1].hh + 1) % 24;
  if (b.inicio === 0) return `ahora mismo, de ${hhh(a.hh)} a ${hhh(fin)}: es la franja más limpia de las próximas ${n} h (${g})`;
  return `${a.man ? "mañana" : "hoy"} de ${hhh(a.hh)} a ${hhh(fin)}, la franja más limpia de las próximas ${n} h (${g})`;
}

function proximaVerde() {
  const limpia = proximaLimpia();
  if (limpia) return limpia;
  const h = horaAhora(), conCo2 = !!(datos.renovS && datos.renovS.hoy);
  const sufijo = conCo2 ? " (precio + CO₂ estimado)" : " (solo precio)";
  const niv = niveles(puntuacionHoras("hoy"));
  if (niv[h] === "g") return "ahora mismo ya es hora verde" + sufijo;
  for (let i = h + 1; i < 24; i++) if (niv[i] === "g") return `hoy a las ${hhh(i)}` + sufijo;
  if (datos.manana) {
    const nm = niveles(puntuacionHoras("manana"));
    return `mañana a las ${hhh(nm.indexOf("g"))}` + sufijo;
  }
  return "hoy ya no quedan; los precios de mañana se publican hacia las 20:15";
}

function pintarEstadisticas() {
  const vals = datos.hoy;
  if (!vals) return;
  const max = Math.max(...vals), min = Math.min(...vals);
  $("st-min").textContent = cent(min);
  $("st-max").textContent = cent(max);
  $("st-dif").textContent = `×${(max / min).toFixed(1).replace(".", ",")}`;
  $("prob-dato").textContent = `Hoy la hora más cara cuesta ×${(max / min).toFixed(1).replace(".", ",")} lo que la más barata: ${cent(max)} frente a ${cent(min)}${datos.simulado ? " (datos de ejemplo)" : ""}.`;
}

function pintarRed() {
  if (!datos.hoy) return;
  const h = horaAhora(), niv = niveles(datos.hoy)[h];
  const txt = { g: "Verde · luz barata", m: "Ámbar · precio medio", r: "Rojo · luz cara" }[niv];
  $("luz").className = "luz " + niv;
  $("red-nivel").textContent = txt;
  $("red-precio").textContent = `${cent(datos.hoy[h])} a las ${hhh(h)}${datos.simulado ? " (dato de ejemplo)" : ""}`;
  const ren = datos.renovS && datos.renovS.hoy;
  $("red-co2").textContent = ren ? `${f2(ES.intensidadCO2(ren[h]), 0)} g/kWh (renovables ~${Math.round(ren[h])} %)` : datos.renovS === undefined ? "cargando…" : "no disponible ahora";
  $("proxima").textContent = proximaVerde();
  const av = ren ? ES.avisoExplicativo({ renPct: ren[h], horaTxt: hhh(h) }) : null;
  $("aviso-exp").innerHTML = av ? `💡 ${esc(av)} ${TAG_EST}` : (datos.renovS === undefined ? "" : "💡 El aviso explicativo no está disponible: no se pudo estimar el % de renovables ahora.");
}

/* ---------------- Inicio: grafica del dia (precio real + renovables y CO2 estimados) ---------------- */
function pintarGrafica() {
  const f = fuente(), cont = $("graf-cont");
  const demo = f.id === "demo";
  $("btn-hoy").className = !demo && f.id === "hoy" ? "on" : "";
  $("btn-manana").className = !demo && f.id === "manana" ? "on" : "";
  $("btn-manana").disabled = !datos.manana || demo;
  $("btn-hoy").disabled = demo;
  $("graf-titulo").textContent = demo ? "📈 Día de ejemplo (contraste): precio, renovables y CO₂" : f.id === "manana" ? "📈 Mañana: precio, renovables y CO₂" : "📈 Hoy: precio, renovables y CO₂";
  if (!f.precios24) { cont.innerHTML = '<p class="muted">Cargando precios…</p>'; return; }
  $("graf-sub").innerHTML = demo
    ? '<span class="tag t-demo">Datos simulados</span> Día inventado: la hora más barata (03:00–05:00) y la más limpia (13:00–15:00) no coinciden.'
    : (f.id === "manana" ? "Precios de mañana ya publicados por REE." : datos.manana ? "Precios de hoy." : "Precios de hoy. Los de mañana se publican hacia las 20:15.");
  const p = f.precios24, ren = f.ren24, g = ren ? ren.map((x) => ES.intensidadCO2(x)) : null;
  const W = 720, H = 250, L = 44, R = 44, T = 14, B = 30, pw = W - L - R, ph = H - T - B, bw = pw / 24;
  const pmax = Math.max(...p), niv = niveles(p), gmax = g ? Math.max(...g) : 1;
  const col = { g: "#1f9d55", m: "#e8a317", r: "#e0524d" };
  const x = (h) => L + h * bw + bw / 2;
  const yP = (v) => T + ph - (v / pmax) * ph, yR = (v) => T + ph - (v / 100) * ph, yG = (v) => T + ph - (v / (gmax || 1)) * ph;
  const ahora = f.hoy && f.id === "hoy" ? horaAhora() : -1;
  const x0 = recomendar(ajusteDe(rec.aparato).kwh, ajusteDe(rec.aparato).dur, f);
  const banda = x0.R ? `<rect x="${L + x0.R.inicio * bw}" y="${T}" width="${(x0.R.fin - x0.R.inicio) * bw}" height="${ph}" fill="#14783f" fill-opacity=".12" stroke="#14783f" stroke-width="2" stroke-dasharray="5 3"><title>Hora recomendada ${hhh(x0.R.inicio)}–${hhh(x0.R.fin)}</title></rect>` : "";
  const barras = p.map((v, h) => `<rect x="${L + h * bw + 2}" y="${yP(v)}" width="${bw - 4}" height="${T + ph - yP(v)}" rx="2" fill="${col[niv[h]]}" ${h === ahora ? 'stroke="#10281a" stroke-width="2.5"' : ""}><title>${hhh(h)} · ${cent(v)} (${NOMBRE_NIVEL[niv[h]]})${ren ? ` · renovables ~${Math.round(ren[h])} % (estimado) · ${f2(g[h], 0)} g CO₂/kWh (estimado)` : ""}</title></rect>`).join("");
  const linea = (arr, y, color, dash) => `<polyline fill="none" stroke="${color}" stroke-width="3" ${dash ? 'stroke-dasharray="7 4"' : ""} stroke-linejoin="round" points="${arr.map((v, h) => `${x(h)},${y(v)}`).join(" ")}"/>`;
  const ejes = [0, 0.5, 1].map((k) => `<line x1="${L}" x2="${W - R}" y1="${T + ph - k * ph}" y2="${T + ph - k * ph}" stroke="#d6e6db"/><text x="${L - 6}" y="${T + ph - k * ph + 4}" font-size="11" text-anchor="end" fill="#587061">${f2((pmax / 10) * k, 0)}</text>${ren ? `<text x="${W - R + 6}" y="${T + ph - k * ph + 4}" font-size="11" fill="#587061">${Math.round(100 * k)} %</text>` : ""}`).join("");
  const horas = [0, 3, 6, 9, 12, 15, 18, 21, 23].map((h) => `<text x="${x(h)}" y="${H - 10}" font-size="11" text-anchor="middle" fill="#587061">${pad(h)}</text>`).join("");
  const resumen = `Precio por hora ${demo ? "de un día de ejemplo" : f.id === "manana" ? "de mañana" : "de hoy"}: de ${cent(Math.min(...p))} a ${cent(pmax)}.${x0.R ? ` Hora recomendada ${hhh(x0.R.inicio)}.` : ""}`;
  cont.innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="svg graf" role="img" aria-label="${esc(resumen)}">${ejes}${banda}${barras}${ren ? linea(ren, yR, "#0b3d91") + linea(g, yG, "#6a1b9a", true) : ""}${horas}
    <text x="${L - 6}" y="10" font-size="10" text-anchor="end" fill="#587061">c€/kWh</text></svg>`;
  $("graf-leyenda").innerHTML = `<i style="background:#1f9d55"></i>Precio barato <i style="background:#e8a317"></i>Medio <i style="background:#e0524d"></i>Caro
    ${ren ? ' <i class="ln" style="background:#0b3d91"></i>Renovables (IA, estimado) <i class="ln dash" style="border-top-color:#6a1b9a"></i>CO₂ (estimado)' : " · Sin estimación de renovables ahora"}
    <i class="ln dash" style="border-top-color:#14783f"></i>Hora recomendada`;
}

/* ---------------- Inicio: recomendador con deslizador ---------------- */
function textoPeso(p) {
  const d = Math.round((1 - p) * 100), c = Math.round(p * 100);
  return p === 0.5 ? "Equilibrado: 50 % dinero, 50 % CO₂" : `${p < 0.5 ? "Más dinero" : "Más CO₂"}: ${d} % dinero, ${c} % CO₂`;
}

function syncCtl() {
  document.querySelectorAll(".ctl-peso").forEach((e) => { e.value = String(rec.peso); });
  document.querySelectorAll(".ctl-limite").forEach((e) => { e.value = String(rec.limite); });
  document.querySelectorAll(".ctl-demo").forEach((e) => { e.checked = rec.demo; });
  document.querySelectorAll(".ctl-peso-txt").forEach((e) => { e.textContent = textoPeso(rec.peso); });
  $("peso-txt").textContent = textoPeso(rec.peso);
  $("rec-aparato").value = rec.aparato;
  const dia = $("rec-dia");
  dia.querySelector('option[value="manana"]').disabled = !datos.manana;
  dia.value = rec.dia === "manana" && datos.manana ? "manana" : "hoy";
  dia.disabled = rec.demo;
  $("demo-nota").hidden = !rec.demo;
}

function pintarRec() {
  const aj = ajusteDe(rec.aparato), ap = apDef(rec.aparato);
  const x = recomendar(aj.kwh, aj.dur);
  const f = x.f;
  const et = $("rec-etiqueta");
  et.textContent = f.etiqueta;
  et.className = "tag " + (f.simulado ? "t-demo" : "t-real");
  $("rec-txt").textContent = x.texto;
  const det = $("rec-det");
  if (x.R) {
    const caja = (tit, o, extra) => `<div class="cmp-col ${extra || ""}"><span class="cmp-et">${tit}</span><b>${fEur(o.costeEur)}</b><span>${o.co2Kg === null ? "CO₂ no disponible" : fKg(o.co2Kg) + " de CO₂ " + TAG_EST}</span></div>`;
    det.innerHTML = (x.base ? caja(`${f.hoy ? "Ahora" : "Tu hora de referencia"} (${hhh(x.base.inicio)}–${hhh(x.base.fin)})`, x.base) : "") +
      caja(`En tu hora verde (${hhh(x.R.inicio)}–${hhh(x.R.fin)})`, x.R, "verde");
  } else det.innerHTML = "";
  const notas = [`${ap.emoji} ${ap.nombre}: ${f2(aj.kwh, 1)} kWh en ${x.d || aj.dur} h (valores de ejemplo, editables en Mis aparatos).`];
  if (x.R && !f.ren24) notas.push("Sin estimación de renovables no hay CO₂, así que el deslizador no cambia el resultado.");
  if (f.simulado && f.id === "demo") notas.push("Datos simulados: no son datos reales de REE.");
  $("rec-nota").textContent = notas.join(" ");
}

/* ---------------- Inicio: la IA a prueba (validacion honesta del modelo) ---------------- */
function lineasHorarias(a, b) {
  const X = (h) => 10 + (h / 23) * 540, Y = (v) => 140 - (v / 100) * 130;
  const ln = (arr, c, dash) => `<polyline fill="none" stroke="${c}" stroke-width="2.5" ${dash ? 'stroke-dasharray="6 4"' : ""} points="${arr.map((v, h) => `${X(h)},${Y(v)}`).join(" ")}"/>`;
  return `<svg viewBox="0 0 560 160" class="svg" role="img" aria-label="Renovables por hora en el día de ejemplo: predicción frente a valor real simulado">${ln(a, "#e8a317")}${ln(b, "#1f9d55", true)}
    <text x="10" y="156" font-size="11" fill="#587061">00h</text><text x="270" y="156" font-size="11" fill="#587061">12h</text><text x="520" y="156" font-size="11" fill="#587061">23h</text></svg>`;
}

function pintarPred() {
  const el = $("pred-cont"), M = window.MODELO;
  if (!M || !M.validacion || !Array.isArray(M.serie_prueba) || !M.serie_prueba.length) {
    el.innerHTML = '<p class="aviso">La validación del modelo no está disponible en este momento (falta data/modelo.js).</p>';
    return;
  }
  const v = M.validacion, s = M.serie_prueba, f = (n) => String(n).replace(".", ",");
  const yMin = 30, yMax = 70, W = 560, H = 190, L = 34, Rr = 8, T = 8, Bm = 24;
  const X = (i) => L + (i / (s.length - 1)) * (W - L - Rr), Y = (val) => T + (1 - (clamp(val, yMin, yMax) - yMin) / (yMax - yMin)) * (H - T - Bm);
  const ln = (k, c, dash) => `<polyline fill="none" stroke="${c}" stroke-width="2.5" ${dash ? 'stroke-dasharray="6 3"' : ""} stroke-linejoin="round" points="${s.map((p, i) => `${X(i)},${Y(p[k])}`).join(" ")}"/>`;
  const rejilla = [30, 40, 50, 60, 70].map((t) => `<line x1="${L}" x2="${W - Rr}" y1="${Y(t)}" y2="${Y(t)}" stroke="#d6e6db"/><text x="${L - 5}" y="${Y(t) + 4}" font-size="11" text-anchor="end" fill="#587061">${t} %</text>`).join("");
  const puntos = s.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.real)}" r="6" fill="transparent"><title>${p.d}: real ${f(p.real)} %, predicción ${f(p.pred)} %</title></circle>`).join("");
  const frente = (1 - v.mae_modelo / v.mae_media_historica) * 100, frenteAyer = (1 - v.mae_modelo / v.mae_igual_que_ayer) * 100;
  const ganaAyer = v.mae_modelo < v.mae_igual_que_ayer;
  const demo = rec.demo && DEMO ? `<h3>Ejemplo por hora <span class="tag t-demo">Datos simulados</span></h3>${lineasHorarias(DEMO.diaContraste.ren24Prediccion, DEMO.diaContraste.ren24Real)}
    <p class="legend2"><i style="background:#e8a317"></i>Predicción del modelo <i class="ln dash" style="border-top-color:#1f9d55"></i>Real (simulado)</p>` : "";
  el.innerHTML = `
    <p class="muted">Modelo entrenado con <b>${v.dias_entrenamiento}</b> días de histórico de REE y probado con <b>${v.dias_prueba}</b> días que no había visto (${v.periodo_prueba[0]} → ${v.periodo_prueba[1]}). Predice el % de renovables de cada día con el viento y el sol previstos, la estación y si es fin de semana.</p>
    <div class="stats">
      <div class="stat"><b>${f(v.mae_modelo)} pts</b><span>error medio del modelo</span></div>
      <div class="stat"><b>${f(v.mae_media_historica)} pts</b><span>error si usáramos la media</span></div>
      <div class="stat"><b>${f(v.mae_igual_que_ayer)} pts</b><span>error si dijéramos «igual que ayer»</span></div>
      <div class="stat"><b>R² ${f(v.r2)}</b><span>ajuste en los días de prueba</span></div>
    </div>
    <h3>Últimos ${s.length} días de prueba: real (REE) frente a predicción</h3>
    <svg viewBox="0 0 ${W} ${H}" class="svg" role="img" aria-label="Porcentaje diario de renovables: valor real y predicción en los últimos ${s.length} días de prueba">${rejilla}${ln("real", "#1f9d55")}${ln("pred", "#e8a317", true)}${puntos}
      <text x="${L}" y="${H - 6}" font-size="11" fill="#587061">${s[0].d}</text><text x="${W - Rr}" y="${H - 6}" font-size="11" text-anchor="end" fill="#587061">${s[s.length - 1].d}</text></svg>
    <p class="legend2"><i style="background:#1f9d55"></i>Real (REE) <i class="ln dash" style="border-top-color:#e8a317"></i>Predicción del modelo</p>
    <p class="aviso"><b>Lectura honesta:</b> el modelo comete un ${Math.round(frente)} % menos de error que la media histórica. Frente a «igual que ayer» ${ganaAyer ? `solo gana por ${f((v.mae_igual_que_ayer - v.mae_modelo).toFixed(2))} puntos (${Math.round(frenteAyer)} % menos de error)` : "no gana"}, así que la ventaja es muy pequeña. Es el porcentaje <b>diario</b>; el reparto por hora es una estimación a partir del viento y el sol, porque REE solo publica el mix horario con un token de ESIOS que aún no tenemos.</p>
    ${demo}`;
}

/* ---------------- Inicio: de donde viene tu luz (mix oficial diario de REE) ---------------- */
function pintarMix() {
  const el = $("mix-cont"), m = datos.mix;
  if (m === undefined) { el.innerHTML = '<p class="muted">Cargando el mix de generación…</p>'; return; }
  if (!m) {
    el.innerHTML = '<p class="aviso">No se pudo cargar el mix de generación de Red Eléctrica ahora (sin conexión o servicio no disponible). Es un dato oficial que se actualiza una vez al día.</p><p><button class="cta" id="mix-reintentar">Reintentar</button></p>';
    return;
  }
  const tec = [...m.tecnologias].sort((a, b) => b.porcentaje - a.porcentaje);
  let acc = 0;
  const trozos = tec.map((t) => { const a = acc; acc += t.porcentaje; return `${t.color} ${a.toFixed(2)}% ${acc.toFixed(2)}%`; });
  const fecha = m.fecha ? new Date(m.fecha + "T12:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "long" }) : "";
  el.innerHTML = `<div class="mix-grid">
    <div class="donut" style="background:conic-gradient(${trozos.join(",")})" role="img" aria-label="Mix de generación: ${f2(m.renovablePct, 0)} % renovable"><span><b>${f2(m.renovablePct, 0)} %</b>renovable</span></div>
    <ul class="mix-lista">${tec.map((t) => `<li><i style="background:${t.color}"></i><span>${esc(t.nombre)}</span><b>${f2(t.porcentaje, 1)} %</b><em>${t.renovable ? "renovable" : "no renovable"}</em></li>`).join("")}</ul></div>
    <p class="muted small">Dato oficial de REE (diario, no por hora): media del ${fecha}, el último día disponible. Fuente: ${esc(m.fuente || "Red Eléctrica")}. No es el mix de esta hora.</p>`;
}

async function cargarMix() {
  try { datos.mix = await ES.cargarMixReal(); } catch (e) { datos.mix = null; }
  pintarMix();
}

/* ---------------- Inicio: horas mas baratas ---------------- */
function pintarBaratas() {
  if (!datos.hoy) return;
  const d = rec.dia === "manana" && datos.manana ? "manana" : "hoy";
  const vals = datos[d], ahora = d === "hoy" ? horaAhora() : -1, max = Math.max(...vals);
  const top = vals.map((v, h) => ({ v, h })).sort((a, b) => a.v - b.v).slice(0, 6);
  $("baratas-sub").textContent = "Las 6 horas con la luz más barata " + (d === "hoy" ? "de hoy" : "de mañana") + ", de menor a mayor precio (sigue el día elegido arriba).";
  $("baratas").innerHTML = top.map(({ v, h }) => `<li class="${h === ahora ? "now" : ""}"><b>${pad(h)}:00</b>
    <div class="bar"><i style="width:${(v / max) * 100}%;background:var(--g)"></i></div><span>${cent(v)}${h === ahora ? " · ahora" : ""}</span></li>`).join("");
}

/* ---------------- Mis aparatos ---------------- */
function iniciarAparatos() {
  $("ap-lista").innerHTML = AP_WEB.map((id) => {
    const a = apDef(id), aj = ajusteDe(id);
    return `<article class="ap-card" data-ap="${id}" aria-label="${a.nombre}">
      <header><span class="ico" aria-hidden="true">${a.emoji}</span><h3>${a.nombre}</h3></header>
      <div class="row-2 ap-in">
        <label>Consumo (kWh)<input data-f="kwh" type="number" min="0.1" step="0.1" inputmode="decimal" value="${aj.kwh}"></label>
        <label>Duración (h)<input data-f="dur" type="number" min="1" max="12" step="1" inputmode="numeric" value="${aj.dur}"></label>
      </div>
      <div class="ap-cmp" data-out="cmp"></div>
      <h4>Cómo quieres usarlo</h4>
      <div class="niveles" data-out="niv"></div>
      <h4>Aprende tu rutina</h4>
      <div class="habito">
        <label>¿A qué hora la has puesto?<select data-f="hora-hab">${Array.from({ length: 24 }, (_, h) => `<option value="${h}"${h === REF_HABITUAL ? " selected" : ""}>${hhh(h)}</option>`).join("")}</select></label>
        <button class="cta" data-act="uso">Ya la he puesto a las ${hhh(REF_HABITUAL)}</button>
        <button class="link-b" data-act="borrar-rutina">Borrar mi rutina</button>
      </div>
      <p class="hab-out" data-out="hab" aria-live="polite"></p>
    </article>`;
  }).join("");
}

const TXT_AVISO = "En 30 minutos empieza tu hora verde";
function textoAvisoGuardado(id) {
  const a = (leerJSON("ahorralux_avisos", {}) || {})[id];
  if (!a) return "";
  return `Recordatorio guardado: a las ${hhh(a.inicio - 1).slice(0, 2)}:30 «${TXT_AVISO}» (hora verde ${hhh(a.inicio)}, ${a.dia}).`;
}

function pintarAparatos() {
  const f = fuente(), demo = f.id === "demo";
  const et = $("ap-etiqueta");
  et.textContent = f.etiqueta;
  et.className = "tag " + (f.simulado ? "t-demo" : "t-real");
  const av = $("ap-aviso"), m = [];
  if (!f.precios24) m.push("Cargando precios…");
  else if (!f.ren24) m.push("Sin estimación de renovables ahora: se compara solo el coste y el deslizador no cambia el resultado.");
  if (demo) m.push("Mostrando un día de ejemplo con datos simulados.");
  else if (f.id === "manana") m.push("Mostrando mañana (hora de referencia habitual: 19:00). Cambia el día en Inicio.");
  av.textContent = m.join(" "); av.hidden = !m.length;
  document.querySelectorAll(".ap-card").forEach((card) => {
    const id = card.dataset.ap, a = apDef(id), aj = ajusteDe(id);
    const x = recomendar(aj.kwh, aj.dur, f);
    const cmp = card.querySelector('[data-out="cmp"]');
    const caja = (tit, o, extra) => `<div class="cmp-col ${extra || ""}"><span class="cmp-et">${tit}</span><b>${fEur(o.costeEur)}</b><span>${o.co2Kg === null ? "CO₂ no disponible" : fKg(o.co2Kg) + " de CO₂ " + TAG_EST}</span></div>`;
    cmp.innerHTML = x.R
      ? `<div class="cmp-par">${x.base ? caja(`${f.hoy ? "Ahora" : "A tu hora habitual"} (${hhh(x.base.inicio)})`, x.base) : ""}${caja(`En tu hora verde (${hhh(x.R.inicio)})`, x.R, "verde")}</div><p class="rec-mini"><b>${esc(x.texto)}</b></p>`
      : `<p class="rec-mini">${esc(x.texto)}</p>`;
    // niveles de funcionamiento
    const niv = ES.nivelesFuncionamiento(id), byId = Object.fromEntries(niv.map((n) => [n.id, n]));
    const retraso = x.R && x.base ? ES.textoRetraso(x.base.inicio, x.R.inicio) : null;
    const aviso = textoAvisoGuardado(id);
    const prog = (leerJSON("ahorralux_programas", {}) || {})[id];
    card.querySelector('[data-out="niv"]').innerHTML = `
      <div class="nivel"><div><b>1 · ${byId.aviso.nombre}</b><p>${byId.aviso.descripcion}.</p>${aviso ? `<p class="ok-txt">${esc(aviso)}</p>` : ""}</div>
        <button class="cta" data-act="avisar" ${x.R ? "" : "disabled"}>Avisarme</button></div>
      <div class="nivel"><div><b>2 · Retrasar el arranque</b><p>${retraso ? `<b class="retraso">${esc(retraso)}</b> hasta tu hora verde (${hhh(x.R.inicio)}).` : x.R ? "No hay hora de referencia para calcular el retraso." : "Sin hora recomendada."} Para aparatos con inicio diferido (casi todas las lavadoras y lavavajillas actuales).</p></div></div>
      <div class="nivel"><div><b>3 · ${byId.automatico.nombre}</b><p>${byId.automatico.disponible ? byId.automatico.descripcion + "." : esc(byId.automatico.motivo || "No disponible para este aparato") + ". Solo disponible para el coche eléctrico y el termo."}</p>${prog ? `<p class="ok-txt">Programación guardada (demostración): empieza a las ${hhh(prog.inicio)}.</p>` : ""}</div>
        <button class="cta" data-act="programar" ${byId.automatico.disponible && x.R ? "" : "disabled"} ${byId.automatico.disponible ? "" : `title="${esc(byId.automatico.motivo || "")}"`}>Programar automáticamente</button></div>`;
    // habito
    const h = ES.habitoDe(almacen, id), out = card.querySelector('[data-out="hab"]');
    if (h.n < 3) out.textContent = `Aprendiendo tu rutina: llevas ${h.n} ${h.n === 1 ? "uso registrado" : "usos registrados"}; faltan ${3 - h.n} para proponerte la hora verde más cercana a tu costumbre.`;
    else {
      const s = ES.sugerirPorHabito({ habito: h, precios24: f.precios24, ren24: f.ren24, peso: rec.peso, duracionH: x.d || aj.dur, kwh: aj.kwh, desdeHora: f.hoy ? horaAhora() : 0, horaLimite: rec.limite });
      out.textContent = `Tu hora habitual es ${hhh(h.horaTipica)} (${h.n} usos). ` + (s && s.texto ? s.texto + "." : "Sin sugerencia ahora.");
    }
  });
}

function accionAparato(card, act) {
  const id = card.dataset.ap, a = apDef(id), aj = ajusteDe(id), x = recomendar(aj.kwh, aj.dur);
  if (act === "uso") {
    const hora = Number(card.querySelector('[data-f="hora-hab"]').value);
    ES.registrarUso(almacen, id, hora);
  } else if (act === "borrar-rutina") {
    const todos = leerJSON("ecosost_usos", []);
    guardarJSON("ecosost_usos", Array.isArray(todos) ? todos.filter((u) => u && u.aparatoId !== id) : []);
  } else if (act === "avisar" && x.R) {
    const m = leerJSON("ahorralux_avisos", {}) || {};
    m[id] = { inicio: x.R.inicio, dia: x.f.id === "manana" ? "mañana" : x.f.id === "demo" ? "día de ejemplo" : "hoy", creado: new Date().toISOString() };
    guardarJSON("ahorralux_avisos", m);
  } else if (act === "programar" && x.R) {
    const m = leerJSON("ahorralux_programas", {}) || {};
    m[id] = { inicio: x.R.inicio, creado: new Date().toISOString() };
    guardarJSON("ahorralux_programas", m);
  }
  pintarAparatos();
}

/* ---------------- Mi ahorro ---------------- */
let resumenMes = null;
function calcularResumen() {
  if (!DEMO || !ES.resumenMensual) return null;
  const mes = DEMO.usosMes.map((u) => u.fecha).sort().pop().slice(0, 7);
  const r = ES.resumenMensual(DEMO.usosMes, { mes });
  return { r, mes, tarjeta: ES.tarjetaCompartir(r) };
}

function pintarAhorro() {
  resumenMes = calcularResumen();
  if (!resumenMes) { $("mes-texto").textContent = "Los datos de demostración no están disponibles."; return; }
  const { r, mes, tarjeta } = resumenMes;
  const nombreMes = new Date(mes + "-01T12:00:00").toLocaleDateString("es-ES", { month: "long", year: "numeric" });
  $("mes-sub").textContent = `${nombreMes[0].toUpperCase() + nombreMes.slice(1)}. Ahorro frente a tu hora habitual, calculado con estimaciones sobre usos de ejemplo.`;
  const st = (b, s) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`;
  $("mes-stats").innerHTML = st(r.usosEnHoraVerde, "usos movidos a la hora verde") + st(fEur(r.ahorroEur), "ahorrados en la factura") + st(fKg(r.ahorroCo2Kg), "de CO₂ evitados (estimado)");
  $("mes-texto").textContent = r.texto + ".";
  const q = r.equivalencias;
  if (q) {
    $("mes-equiv").innerHTML = st(`≈ ${f2(q.km, 0)} km`, "en un coche medio") + st(`≈ ${f2(q.arbolDias, 0)} días`, "de absorción de un árbol");
    $("mes-equiv-nota").textContent = `Cifras orientativas, no mediciones: un coche medio emite ~${f2(ES.SUPUESTOS.kg_km_coche.valor)} kg de CO₂ por km y un árbol absorbe ~${ES.SUPUESTOS.kg_arbol_anio.valor} kg al año. Son equivalencias para hacerse una idea.`;
  }
  // grafica de la ultima semana (dia a dia)
  const fechas = DEMO.usosMes.map((u) => u.fecha).sort(), fin = new Date(fechas[fechas.length - 1] + "T12:00:00");
  const dias = Array.from({ length: 7 }, (_, i) => { const d = new Date(fin); d.setDate(d.getDate() - (6 - i)); return d.toISOString().slice(0, 10); });
  const por = dias.map((d) => { const us = DEMO.usosMes.filter((u) => u.fecha === d); return { d, n: us.length, co2: us.reduce((s, u) => s + u.ahorroCo2Kg, 0), eur: us.reduce((s, u) => s + u.ahorroEur, 0) }; });
  const mx = Math.max(...por.map((p) => p.co2), 0.001);
  $("sem-ahorro").innerHTML = por.map((p) => `<div><span class="val">${p.co2 ? f2(p.co2, 2) : "–"}</span><i style="height:${Math.max(3, (p.co2 / mx) * 110)}px;background:#1f9d55" title="${p.d}: ${p.n} usos · ${fEur(p.eur)} · ${fKg(p.co2)} de CO₂"></i><br>${["dom", "lun", "mar", "mié", "jue", "vie", "sáb"][new Date(p.d + "T12:00:00").getDay()]} ${p.d.slice(8)}</div>`).join("");
  $("sem-ahorro-nota").textContent = `kg de CO₂ evitados por día (estimado) del ${por[0].d.slice(8)}/${por[0].d.slice(5, 7)} al ${por[6].d.slice(8)}/${por[6].d.slice(5, 7)}. Datos de demostración.`;
  // tarjeta tipo Wrapped
  if (tarjeta) {
    $("wr-titulo").textContent = tarjeta.titulo;
    $("wr-lineas").innerHTML = tarjeta.lineas.map((l, i) => `<li class="${i === 0 ? "gr" : ""}">${esc(l)}</li>`).join("");
  }
}

function envolver(ctx, texto, x, y, ancho, alto) {
  const pal = texto.split(" ");
  let linea = "";
  for (const p of pal) {
    const prueba = linea ? linea + " " + p : p;
    if (ctx.measureText(prueba).width > ancho && linea) { ctx.fillText(linea, x, y); linea = p; y += alto; } else linea = prueba;
  }
  if (linea) { ctx.fillText(linea, x, y); y += alto; }
  return y;
}

// Dibuja la tarjeta en un <canvas> y devuelve un data URL PNG.
function generarPNG() {
  const rs = resumenMes || calcularResumen();
  if (!rs || !rs.tarjeta) return null;
  const c = document.createElement("canvas");
  c.width = 1080; c.height = 1350;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 1080, 1350);
  g.addColorStop(0, "#0b2a1a"); g.addColorStop(1, "#1f9d55");
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = "rgba(255,210,63,.18)"; ctx.beginPath(); ctx.arc(900, 220, 260, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#ffd23f"; ctx.font = "700 40px system-ui, Arial, sans-serif"; ctx.textBaseline = "alphabetic";
  ctx.fillText("Hora Verde · Hora verde", 80, 120);
  ctx.fillStyle = "#fff"; ctx.font = "800 84px system-ui, Arial, sans-serif";
  let y = envolver(ctx, rs.tarjeta.titulo, 80, 280, 920, 96);
  const grande = [[String(rs.r.usosEnHoraVerde), "usos en hora verde"], [fEur(rs.r.ahorroEur), "ahorrados"], [fKg(rs.r.ahorroCo2Kg), "de CO₂ evitados (estimado)"]];
  y += 20;
  grande.forEach(([n, t]) => {
    ctx.fillStyle = "#ffd23f"; ctx.font = "800 100px system-ui, Arial, sans-serif"; ctx.fillText(n, 80, y + 80);
    ctx.fillStyle = "#e9fbef"; ctx.font = "500 40px system-ui, Arial, sans-serif"; ctx.fillText(t, 80, y + 135);
    y += 200;
  });
  ctx.fillStyle = "#fff"; ctx.font = "500 36px system-ui, Arial, sans-serif";
  envolver(ctx, rs.tarjeta.lineas[0], 80, y + 20, 920, 46);
  ctx.fillStyle = "#cfe9d8"; ctx.font = "600 32px system-ui, Arial, sans-serif";
  ctx.fillText("#HoraVerde · datos de demostración", 80, 1270);
  return c.toDataURL("image/png");
}

function msgWrapped(t) { $("wr-msg").textContent = t; }
function descargarPNG() {
  const url = generarPNG();
  if (!url) { msgWrapped("No se pudo generar la imagen."); return; }
  datos.ultimoPNG = url;
  const a = document.createElement("a");
  a.href = url; a.download = "hora-verde-mi-mes.png";
  document.body.appendChild(a); a.click(); a.remove();
  msgWrapped("Imagen PNG generada y descargada (hora-verde-mi-mes.png).");
}
async function copiarTexto() {
  const t = resumenMes && resumenMes.tarjeta && resumenMes.tarjeta.textoCompartir;
  if (!t) return;
  try { await navigator.clipboard.writeText(t); msgWrapped("Texto copiado al portapapeles."); } catch (e) { msgWrapped("No se pudo copiar automáticamente. Selecciona el texto de la tarjeta y cópialo."); }
}
async function compartirTexto() {
  const t = resumenMes && resumenMes.tarjeta;
  if (!t) return;
  if (navigator.share) {
    try { await navigator.share({ title: t.titulo, text: t.textoCompartir }); msgWrapped("Compartido."); } catch (e) { msgWrapped("Se canceló el envío."); }
  } else { await copiarTexto(); }
}

/* ---------------- Mi comunidad: portales del barrio y modo cole ---------------- */
function pintarBarrio() {
  if (!DEMO) return;
  const crit = $("barrio-crit").value || "usos";
  const p = ES.panelBarrio(DEMO.portales, crit);
  if (!p) { $("barrio-texto").textContent = "Panel no disponible."; return; }
  $("barrio-texto").textContent = p.texto + ".";
  const st = (b, s) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`;
  $("barrio-stats").innerHTML = st(fEur(p.ahorroConjuntoEur), "ahorro conjunto") + st(fKg(p.ahorroConjuntoCo2Kg), "de CO₂ evitados (estimado)") + st(p.usosConjunto, "usos en hora verde");
  const clave = { usos: "usos", co2: "ahorroCo2Kg", eur: "ahorroEur" }[crit] || "usos";
  const mx = Math.max(...p.ranking.map((x) => x[clave])) || 1;
  const val = (x) => (crit === "co2" ? fKg(x.ahorroCo2Kg) : crit === "eur" ? fEur(x.ahorroEur) : x.usos + " usos");
  $("barrio-rank").innerHTML = p.ranking.map((x) => `<li><b>${x.posicion}</b><div>${esc(x.portal)}<div class="sub">${x.usos} usos · ${fEur(x.ahorroEur)} · ${fKg(x.ahorroCo2Kg)} de CO₂</div><div class="bar"><i style="width:${(x[clave] / mx) * 100}%"></i></div></div><b class="vr">${val(x)}</b></li>`).join("");
  $("barrio-equiv").textContent = (p.equivalencias ? "Entre todos: " + p.equivalencias.texto + ". " : "") + "Datos de demostración; no se publican datos de ninguna vivienda.";
}

function pintarCole() {
  if (!DEMO) return;
  const c = ES.modoCole(DEMO.clases);
  if (!c) return;
  const mx = Math.max(...c.ranking.map((x) => x.usosDesplazados)) || 1;
  $("cole-rank").innerHTML = c.ranking.map((x) => `<li><b>${x.posicion}</b><div>${esc(x.clase)}<div class="bar"><i style="width:${(x.usosDesplazados / mx) * 100}%"></i></div></div><b class="vr">${x.usosDesplazados} usos</b></li>`).join("");
  $("cole-fichas").innerHTML = c.fichas.map((f) => `<article class="ficha"><h4>${esc(f.titulo)}</h4><p>${esc(f.texto)}</p></article>`).join("");
}

/* ---------------- Controles compartidos y repintado ---------------- */
function pintarInicioYAparatos() {
  syncCtl();
  pintarRed();
  pintarGrafica();
  pintarRec();
  pintarPred();
  pintarBaratas();
  pintarAparatos();
  pintarMix();
}

function initControles() {
  const sel = (id, opts) => { $(id).innerHTML = opts; };
  const limites = Array.from({ length: 22 }, (_, i) => i + 3).map((h) => `<option value="${h}">${h === 24 ? "Sin límite (hasta medianoche)" : "Antes de las " + hhh(h)}</option>`).join("");
  sel("limite", limites); sel("limite2", limites);
  sel("rec-aparato", AP_WEB.map((id) => `<option value="${id}">${apDef(id).emoji} ${apDef(id).nombre}</option>`).join(""));
  iniciarAparatos();
  const cambia = () => { pintarInicioYAparatos(); };
  const manejar = (e) => {
    const t = e.target;
    if (t.classList.contains("ctl-peso")) { rec.peso = Number(t.value); cambia(); }
    else if (t.classList.contains("ctl-limite")) { rec.limite = Number(t.value); cambia(); }
    else if (t.classList.contains("ctl-demo")) { rec.demo = t.checked; cambia(); }
    else if (t.id === "rec-dia") { rec.dia = t.value; rec.diaElegido = true; cambia(); }
    else if (t.id === "rec-aparato") { rec.aparato = t.value; cambia(); }
    else if (t.dataset && t.dataset.f && (t.dataset.f === "kwh" || t.dataset.f === "dur")) {
      const card = t.closest(".ap-card"), aj = ajusteDe(card.dataset.ap), v = parseFloat(t.value);
      if (v > 0) { aj[t.dataset.f] = v; pintarAparatos(); pintarRec(); pintarGrafica(); }
    } else if (t.dataset && t.dataset.f === "hora-hab") {
      t.closest(".ap-card").querySelector('[data-act="uso"]').textContent = `Ya la he puesto a las ${hhh(Number(t.value))}`;
    } else if (t.id === "barrio-crit") pintarBarrio();
  };
  document.addEventListener("input", manejar);
  document.addEventListener("change", manejar);
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.act) { const card = b.closest(".ap-card"); if (card) accionAparato(card, b.dataset.act); }
    else if (b.id === "mix-reintentar") { datos.mix = undefined; pintarMix(); cargarMix(); }
    else if (b.id === "wr-descargar") descargarPNG();
    else if (b.id === "wr-copiar") copiarTexto();
    else if (b.id === "wr-compartir") compartirTexto();
  });
  $("btn-hoy").onclick = () => { rec.dia = "hoy"; rec.diaElegido = true; cambia(); };
  $("btn-manana").onclick = () => { if (datos.manana) { rec.dia = "manana"; rec.diaElegido = true; cambia(); } };
}
function estadoPublicacion() {
  const hh = (iso) => (iso ? iso.slice(11, 16) : "");
  const ahora = new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const el = $("estado");
  if (datos.simulado) { el.textContent = "Sin conexión con Red Eléctrica: datos de ejemplo."; el.className = "estado off"; return; }
  if (datos.manana) {
    el.textContent = "✅ Precios de mañana publicados" + (datos.upd?.[1] ? " (REE actualizó a las " + hh(datos.upd[1]) + ")" : "") + " · comprobado a las " + ahora;
    el.className = "estado ok";
  } else {
    el.textContent = "⏳ Los precios de mañana aún no están publicados (REE los publica sobre las 20:15). Comprobando cada 5 minutos · última vez a las " + ahora;
    el.className = "estado wait";
  }
}

/* ---------- Datos sincronizados (data/precios.js, generado por tools/sincronizar.mjs) ---------- */
const MAX_EDAD_PRECIOS = 3 * 3600e3; // con mas de 3 h se considera viejo si hay conexion
function preciosLocales() {
  try {
    const P = window.PRECIOS;
    if (!P || !Array.isArray(P.dias)) return null;
    const h = P.dias.find((d) => d.fecha === fechaISO(0));
    if (!h || !Array.isArray(h.horas) || h.horas.length !== 24) return null;
    const m = P.dias.find((d) => d.fecha === fechaISO(1));
    const t = Date.parse(P.sincronizado);
    return { P, hoy: h.horas, manana: m && m.horas.length === 24 ? m.horas : null, edad: isNaN(t) ? Infinity : Date.now() - t };
  } catch (e) { return null; }
}

function hhmm(iso, madrid) {
  if (!iso) return "--:--";
  if (!madrid) return String(iso).slice(11, 16); // las fechas de REE ya vienen en hora de Madrid
  const d = new Date(iso);
  return isNaN(d) ? "--:--" : d.toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" });
}

function lineaSync(origen, p, updREE) {
  const el = $("sync-estado");
  if (!el) return;
  el.textContent = origen === "precios"
    ? `Sincronizado ${hhmm(p.P.sincronizado, true)} · REE ${hhmm(updREE)} (datos de la web sincronizada)`
    : `En directo desde REE · REE ${hhmm(updREE)}`;
}

function semanaDesdePrecios(p) {
  const desde = fechaISO(-6);
  const dias = p.P.dias.filter((d) => d.fecha >= desde && d.horas.length === 24).map((d) => d.fecha);
  if (dias.length < 3) return false;
  const por = {};
  p.P.dias.forEach((d) => { por[d.fecha] = d.horas; });
  dibujarSemana(dias, por);
  return true;
}


function pintar() {
  if (!rec.diaElegido) rec.dia = datos.manana ? "manana" : "hoy";
  if (rec.dia === "manana" && !datos.manana) rec.dia = "hoy";
  estadoPublicacion();
  pintarEstadisticas();
  pintarInicioYAparatos();
  mensaje();
  dibujarCalc();
  dibujarCO2();
  dibujarImpacto();
}
function usarPrecios(p) {
  datos.hoy = p.hoy;
  datos.manana = p.manana;
  datos.upd = { 0: p.P.actualizadoREE, 1: p.P.actualizadoREE };
  datos.simulado = false;
  datos.origen = "precios";
  $("fuente").textContent = "Datos reales de Red Eléctrica (PVPC), sincronizados.";
  lineaSync("precios", p, p.P.actualizadoREE);
  pintar();
  if (!semanaDesdePrecios(p)) cargarSemana();
}

async function actualizar() {
  const p = preciosLocales();
  const fresco = !!p && p.edad < MAX_EDAD_PRECIOS;
  // Primera pintura inmediata con lo sincronizado (funciona desde file://), si aun no hay nada en pantalla.
  if (p && !datos.hoy) usarPrecios(p);

  let live = null;
  const updAnterior = datos.upd;
  datos.upd = {};
  try {
    const hoy = await cargarDia(0);
    if (!hoy) throw new Error("sin datos");
    const manana = await cargarDia(1).catch(() => null);
    live = { hoy, manana, upd: datos.upd };
  } catch (e) { live = null; }
  datos.upd = updAnterior;

  if (live) {
    // Elegir: mas dias gana; a igualdad, el last-update mas reciente (empate: lo sincronizado).
    let usarP = false;
    if (fresco) {
      const dp = p.manana ? 2 : 1, dl = live.manana ? 2 : 1;
      const tp = Date.parse(p.P.actualizadoREE) || 0, tl = Date.parse(live.upd[0]) || 0;
      usarP = dp > dl || (dp === dl && tp >= tl);
    }
    if (usarP) {
      usarPrecios(p);
    } else {
      datos.hoy = live.hoy;
      datos.manana = live.manana;
      datos.upd = live.upd;
      datos.simulado = false;
      datos.origen = "live";
      $("fuente").textContent = "Datos reales de Red Eléctrica (PVPC).";
      lineaSync("live", null, live.upd[0]);
      pintar();
      cargarSemana();
    }
  } else if (p && datos.origen !== "live") {
    // Sin conexion con REE: se queda lo sincronizado aunque tenga mas de 3 h.
    usarPrecios(p);
    $("fuente").textContent = "Sin conexión con REE ahora: se muestran los últimos datos sincronizados.";
  } else {
    if (!datos.hoy) { datos.hoy = simulado(); datos.simulado = true; }
    $("fuente").textContent = datos.simulado ? "No se pudo contactar con Red Eléctrica: mostrando datos de ejemplo." : "Sin conexión ahora: se muestran los últimos datos obtenidos.";
    pintar();
    cargarSemana();
  }
}

/* ---------------- Navegacion ---------------- */
const VISTAS = ["inicio", "aparatos", "ahorro", "comunidad", "proyecto"];
const ALIAS = { calculadora: "aparatos", sostenibilidad: "ahorro" }; // enlaces antiguos
function mostrarVista(v) {
  if (!VISTAS.includes(v)) v = "inicio";
  document.querySelectorAll("nav a[data-view]").forEach((x) => {
    const on = x.dataset.view === v;
    x.classList.toggle("on", on);
    if (on) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current");
  });
  document.querySelectorAll(".view").forEach((x) => x.classList.toggle("on", x.id === "v-" + v));
}
function irAHash() {
  const h = location.hash.replace("#", "");
  if (ALIAS[h]) { history.replaceState(null, "", "#" + ALIAS[h]); mostrarVista(ALIAS[h]); window.scrollTo(0, 0); return; }
  if (VISTAS.includes(h) || !h) { mostrarVista(h); window.scrollTo(0, 0); return; }
  const el = document.getElementById(h), vista = el && el.closest(".view");
  if (vista) { mostrarVista(vista.id.slice(2)); el.scrollIntoView(); } else { mostrarVista("inicio"); window.scrollTo(0, 0); }
}
window.addEventListener("hashchange", irAHash);
irAHash();
$("copiar").onclick = () => navigator.clipboard.writeText($("mensaje").textContent).catch(() => {});
$("btn-co2-hoy").onclick = () => { co2Dia = "hoy"; dibujarCO2(); };
$("btn-co2-manana").onclick = () => { if (datos.renovS && datos.renovS.manana) { co2Dia = "manana"; dibujarCO2(); } };
$("i-hogares").oninput = dibujarImpacto;
$("i-usos").oninput = dibujarImpacto;

async function init() {
  dibujarComunidad();
  initCalc();
  dibujarTipos();
  initControles();
  pintarAhorro();
  pintarBarrio();
  pintarCole();
  syncCtl();
  pintarPred();
  pintarMix();
  cargarMix();
  await actualizar();
  cargarRenov();
  setInterval(cargarRenov, 30 * 60 * 1000);
  // Refresco automatico: cada 5 minutos (y al volver a la pestana).
  setInterval(actualizar, 5 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) actualizar(); });
}
init();
