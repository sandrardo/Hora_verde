// Hora Verde - sostenibilidad: calculadora de coste/CO2, equivalencias, tipos de energia.
// Navegador: window.EcoSost. Node: module.exports. Sin dependencias ni DOM.
//
// ============================== API (estable) ==============================
// SUPUESTOS                      objeto {clave:{etiqueta,valor,unidad,nota}} -> mostrar tal cual en la UI.
// APARATOS                       [{id,nombre,emoji,kwh,duracionH,nota}] derivado de SUPUESTOS.
// TIPOS_ENERGIA                  [{id,nombre,renovable,emoji,queEs,pros,contras,emisionesOrientativas,nota}]
// FUENTE_RENOVABLES              texto de la fuente de la estimacion.
// intensidadCO2(renPct)          -> g CO2/kWh (>=0) o null si renPct no es numero. renPct se acota a 0..100.
// renovablesDesdeMeteo(pts, modelo, fechaHoy, fechaManana)
//                                -> {hoy:[24]|null, manana:[24]|null, fuente}. PURA (sin red).
//                                pts = array de puntos Open-Meteo ya parseados:
//                                {hourly:{time, wind_speed_100m, shortwave_radiation}}. fechas "YYYY-MM-DD".
// async cargarRenovables(opts)   -> {hoy:[24]|null, manana:[24]|null, fuente}. NUNCA lanza; nulls si falta
//                                MODELO o falla la red. opts: {modelo, fetch, url, ahora(Date)}.
// calcularOpciones({kwh, precios24, ren24|null, horaInicio?, duracionH, desdeHora?})
//                                -> {opciones, masBarata, masCara, menosContamina|null, equilibrada|null, elegida|null}
//                                opcion = {inicio, fin, costeEur, co2Kg|null, cKwh, gKwh|null}. precios24 en EUR/MWh.
//                                Si ren24 es null: co2Kg=null y la UI debe decir "CO2 no disponible".
// comparativa(resultado)         -> {ahorroEurVsCara, ahorroPctVsCara, ahorroCo2KgVsCara|null, ahorroPctCo2VsCara|null,
//                                    sobrecosteElegidaVsBarata|null, porOpcion:{barata,menosContamina,equilibrada,elegida}}
//                                    o null. Acepta el objeto de calcularOpciones.
// equivalencias(co2Kg)           -> {km, arbolDias, texto} (null si el valor no es valido)
// escalarComunidad(ahorroPorUsoKg, hogares, usosAlAnio) -> {kg, arbolesAnio, km, formula, texto} (null si no valido)
//
// ---- T15a: producto "Hora verde" (todo puro y estable; textos en espanol, decimales con coma) ----
// formato.eur(x) -> "0,12 €" | formato.co2(kg) -> "0,28 kg" o "5 g" | formato.hora(h) -> "15:00" | formato.num(x,d)
// recomendarConPeso({precios24, ren24|null, kwh, duracionH, peso=0.5 (0 dinero..1 CO2), horaLimite=24, desdeHora=0})
//     -> {recomendada:{inicio,fin,costeEur,co2Kg|null,puntuacion}|null, ahora:{...}|null, ahorroEur|null, ahorroCo2Kg|null,
//         texto, opciones:[opcion+puntuacion]}. Factibles: inicio>=desdeHora y fin<=horaLimite. Ahorros vs "ahora"
//         (tanda que empieza en desdeHora). Sin ren24 el peso se ignora y texto avisa de que no hay CO2. Empates: la mas temprana.
//         Si no hay hora factible: recomendada=null, opciones=[] y texto explica el motivo. Un ahorro negativo es un
//         intercambio real (p. ej. mas CO2 limpio a mayor coste); el texto nunca escribe "ahorras" con cifras negativas.
// registrarUso(storage, aparatoId, hora, fechaISO?) -> lista guardada | null.  storage = {getItem,setItem} (p. ej. localStorage).
// habitoDe(storage|usos[], aparatoId) -> {horaTipica|null, n}   (ultimos 20 usos; null con <3)
// sugerirPorHabito({habito, precios24, ren24, peso, duracionH, kwh=1, desdeHora, horaLimite})
//     -> {horaHabitual, recomendada, habitual, ahorroEur, ahorroCo2Kg, texto, opciones} (ventana +-3 h)
// nivelesFuncionamiento(aparatoId) -> [{id:"aviso"|"diferido"|"automatico", nombre, descripcion, disponible, motivo?}]
//     automatico solo para "coche" y "termo"; en el resto disponible:false + motivo.
// textoRetraso(horasActuales, horaRecomendada) -> "Retrasa el arranque X horas" (con vuelta a medianoche) | null
// parsearMixREE(json) -> {fecha, tecnologias:[{id,nombre,porcentaje(0..100),renovable,color}], renovablePct, fuente} | null (pura)
// async cargarMixReal({fetch?, ahora?}) -> igual que parsearMixREE (ayer, si no anteayer, Europe/Madrid) | null. Nunca lanza.
// nivelRenovable(renPct) -> "bajo"|"medio"|"alto" | null
// avisoExplicativo({renPct, horaTxt?, causa?:'viento'|'sol'}) -> frase | null. Sin causa no nombra viento ni sol.
// resumenMensual(usos, {mes?:"YYYY-MM"}) -> {usosEnHoraVerde, ahorroEur, ahorroCo2Kg, porAparato, texto, equivalencias}
// tarjetaCompartir(resumen) -> {titulo, lineas[], textoCompartir} | null
// panelBarrio(portales, criterio?="usos"|"co2"|"eur") -> {ahorroConjuntoEur, ahorroConjuntoCo2Kg, usosConjunto, ranking[], equivalencias, texto}
// modoCole(clases) -> {ranking:[{clase,usosDesplazados,posicion}], fichas:[{titulo,texto}] (3, sin cifras)}
// ---- T16 (S21): comparador de 3 referencias, ventana movil, equivalencias reales, impacto y mensaje ----
// (cargarRenovables/renovablesDesdeMeteo devuelven ademas ayer:[24]|null; el resto de la forma no cambia.)
// EQUIVALENCIAS_REALES           [{id,etiqueta,valor,unidad,nota}] tambien registradas en SUPUESTOS como eq_<id> (todas orientativas).
// construirVentana({precios:{fecha:[24]}, ren:{fecha:[24]|null}, fecha, hora, desde=-23, hasta=0})
//     -> {entradas:[{fecha,h,off,precio,ren|null}], corta, completa}. Offsets en horas desde "ahora" (fecha+hora real).
//     desde<=0 y hasta=0: ultimas horas hasta la actual (se recorta por el principio si faltan precios).
//     hasta>0: desde ahora hacia delante (se corta en la primera hora sin precio).
// referenciasVentana({precios:[EUR/MWh], ren:[%|null]|null, duracionH})
//     -> {n, duracionH, hayCo2, franjas:[{inicio,fin,cKwh,gKwh|null}], masBarata, masCara, menosContamina|null,
//         masContaminante|null, equilibrada|null} | null. inicio/fin = indices en la ventana (fin exclusivo). Empates: la primera.
//         La franja con alguna hora sin CO2 no cuenta para las referencias de CO2.
// compararFranja(refs, inicio, modo="pasado"|"futuro")
//     -> {seleccionada, vs:{barata,menosContamina,equilibrada}, titular}. Cada vs = {franja, dCent, dPct, dG|null, dGPct|null, misma, texto}
//         con dCent/dG = seleccionada - referencia (positivo = mas caro / mas CO2).
// equivalenciasReales(co2Kg) -> {km, items:[{id,etiqueta,texto}], frase} | null
// impactoPotencial({precios:[24], ren:[24]|null, hogares=1000, usosDia=1, kwh=1, duracionH=2}) -> {...} | null
// mensajeContextual({precios, ren|null, horas, impacto|null}) -> {id,tipo,texto,estimado} | null
// Datos de demostracion: data/demo.js (window.DEMO).
// ===========================================================================
(function (root) {
  "use strict";

  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const esNum = (x) => typeof x === "number" && isFinite(x);
  const media = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const pad = (n) => String(n).padStart(2, "0");
  // Numero con coma decimal: fmt(0.4, 1) -> "0,4"
  const fmt = (x, d) => x.toFixed(d).replace(".", ",");

  const EST = "aproximado, a verificar con la fuente oficial de REE/MITECO antes de publicar";
  const SUPUESTOS = {
    factor_ciclo_combinado: { etiqueta: "Emisión del ciclo combinado (gas)", valor: 0.37, unidad: "kg CO2/kWh", nota: EST },
    kg_arbol_anio: { etiqueta: "CO2 que absorbe un árbol al año", valor: 21, unidad: "kg CO2/año", nota: "valor orientativo ampliamente citado, verificar" },
    kg_km_coche: { etiqueta: "CO2 de un coche medio", valor: 0.12, unidad: "kg CO2/km", nota: "orientativo" },
    lavadora_kwh: { etiqueta: "Consumo de un ciclo de lavadora", valor: 1.0, unidad: "kWh/ciclo", nota: "ejemplo orientativo; depende del aparato y programa" },
    lavadora_h: { etiqueta: "Duración de un ciclo de lavadora", valor: 2, unidad: "h", nota: "ejemplo orientativo" },
    lavavajillas_kwh: { etiqueta: "Consumo de un ciclo de lavavajillas", valor: 1.2, unidad: "kWh/ciclo", nota: "ejemplo orientativo; depende del aparato y programa" },
    lavavajillas_h: { etiqueta: "Duración de un ciclo de lavavajillas", valor: 2, unidad: "h", nota: "ejemplo orientativo" },
    coche_electrico_kwh: { etiqueta: "Carga de coche eléctrico", valor: 7, unidad: "kWh por carga", nota: "ejemplo orientativo (7 kWh en 4 h); depende del coche y del cargador" },
    coche_electrico_h: { etiqueta: "Duración de la carga del coche eléctrico", valor: 4, unidad: "h", nota: "ejemplo orientativo" },
    calefactor_kwh: { etiqueta: "Calefactor eléctrico", valor: 2, unidad: "kWh por uso", nota: "ejemplo orientativo (2 kWh en 2 h)" },
    calefactor_h: { etiqueta: "Duración de uso del calefactor", valor: 2, unidad: "h", nota: "ejemplo orientativo" },
    termo_kwh: { etiqueta: "Calentado de un termo eléctrico", valor: 3, unidad: "kWh por calentado", nota: "ejemplo orientativo (1,5 kWh/h durante 2 h); depende del termo" },
    termo_h: { etiqueta: "Duración del calentado del termo", valor: 2, unidad: "h", nota: "ejemplo orientativo" },
    mezcla_ren: { etiqueta: "Qué es la parte no renovable", valor: "100 % ciclo combinado", unidad: "", nota: "simplificación: lo que no es renovable se trata como gas de ciclo combinado; es una estimación, no un dato oficial" },
  };
  const S = (k) => SUPUESTOS[k].valor;

  const APARATOS = [
    { id: "lavadora", nombre: "Lavadora", emoji: "🧺", base: "lavadora" },
    { id: "lavavajillas", nombre: "Lavavajillas", emoji: "🍽️", base: "lavavajillas" },
    { id: "coche", nombre: "Coche eléctrico", emoji: "🚗", base: "coche_electrico" },
    { id: "calefactor", nombre: "Calefactor", emoji: "🔥", base: "calefactor" },
    { id: "termo", nombre: "Termo eléctrico", emoji: "🚿", base: "termo" },
  ].map((a) => ({ id: a.id, nombre: a.nombre, emoji: a.emoji, kwh: S(a.base + "_kwh"), duracionH: S(a.base + "_h"), nota: "ejemplo orientativo" }));

  const TIPOS_ENERGIA = [
    { id: "eolica", nombre: "Eólica", renovable: true, emoji: "🌬️",
      queEs: "Aprovecha el viento con aerogeneradores para mover un generador eléctrico.",
      pros: ["No emite CO2 al generar", "Usa un recurso que no se agota"],
      contras: ["Depende del viento", "Tiene impacto visual y sobre aves y paisaje"],
      emisionesOrientativas: "muy bajas", nota: "En España es una de las fuentes renovables con más peso." },
    { id: "solar_fv", nombre: "Solar fotovoltaica", renovable: true, emoji: "☀️",
      queEs: "Paneles que convierten la luz del sol directamente en electricidad.",
      pros: ["No emite CO2 al generar", "Se puede instalar en tejados de casas"],
      contras: ["Solo produce con luz", "Para la noche necesita almacenamiento u otras fuentes"],
      emisionesOrientativas: "muy bajas", nota: "Por eso las horas centrales soleadas suelen ser más verdes." },
    { id: "hidraulica", nombre: "Hidráulica", renovable: true, emoji: "💧",
      queEs: "Usa la caída del agua de embalses y ríos para mover turbinas.",
      pros: ["Muy baja en emisiones al generar", "Se puede regular según la demanda"],
      contras: ["Depende de la lluvia y de las reservas", "Los embalses alteran el entorno"],
      emisionesOrientativas: "muy bajas", nota: "Su producción varía mucho entre años secos y húmedos." },
    { id: "nuclear", nombre: "Nuclear", renovable: false, emoji: "⚛️",
      queEs: "Obtiene calor de la fisión del uranio para generar electricidad.",
      pros: ["Baja en emisiones de CO2 al generar", "Produce de forma constante"],
      contras: ["No es renovable (usa uranio)", "Genera residuos radiactivos que hay que gestionar"],
      emisionesOrientativas: "muy bajas", nota: "Es baja en carbono pero NO renovable. Su uso es un debate abierto." },
    { id: "ciclo_combinado", nombre: "Ciclo combinado (gas)", renovable: false, emoji: "🏭",
      queEs: "Centrales que queman gas natural y aprovechan dos veces el calor para generar electricidad.",
      pros: ["Se enciende y apaga rápido para cubrir la demanda", "Emite menos CO2 que el carbón"],
      contras: ["Emite CO2", "Depende del gas importado y de su precio"],
      emisionesOrientativas: "medias (las más altas del mix actual de España)",
      nota: "En esta app se usa como referencia el supuesto de " + fmt(0.37, 2) + " kg CO2/kWh, a verificar." },
    { id: "carbon", nombre: "Carbón", renovable: false, emoji: "⚫",
      queEs: "Centrales que queman carbón para producir vapor y mover turbinas.",
      pros: ["Producción estable cuando está disponible"],
      contras: ["Es el combustible fósil que más CO2 emite", "Contamina el aire"],
      emisionesOrientativas: "altas", nota: "Hoy es marginal en España (pesa muy poco en el mix). Verificar su cuota actual en REE." },
    { id: "cogeneracion", nombre: "Cogeneración", renovable: false, emoji: "♨️",
      queEs: "Produce a la vez electricidad y calor útil para una industria, normalmente quemando gas.",
      pros: ["Aprovecha el calor que de otro modo se perdería", "Es más eficiente que producir cada cosa por separado"],
      contras: ["Suele usar combustibles fósiles", "Emite CO2"],
      emisionesOrientativas: "medias", nota: "Depende del combustible usado en cada instalación." },
    { id: "solar_termica", nombre: "Solar térmica", renovable: true, emoji: "🌞",
      queEs: "Usa el calor del sol para calentar agua o un fluido; en grandes plantas, para mover una turbina.",
      pros: ["No emite CO2 al generar", "Puede almacenar calor para usarlo después"],
      contras: ["Necesita mucho sol directo", "Las plantas grandes ocupan bastante terreno"],
      emisionesOrientativas: "muy bajas", nota: "En casa se usa sobre todo para agua caliente." },
    { id: "biomasa", nombre: "Biomasa y otras", renovable: true, emoji: "🌱",
      queEs: "Quema o transforma restos orgánicos (madera, residuos agrícolas) para obtener energía; incluye otras fuentes menores.",
      pros: ["Reaprovecha residuos", "Puede producir de forma continua"],
      contras: ["Al quemarse emite CO2 (se compensa solo si la biomasa se repone)", "Puede contaminar el aire localmente"],
      emisionesOrientativas: "bajas a medias, según el caso",
      nota: "Se considera renovable solo si la biomasa se gestiona de forma sostenible; las 'otras' varían." },
  ];

  const FUENTE_RENOVABLES = "estimación propia (Open-Meteo + modelo entrenado con datos de REE)";
  const METEO_URL = "https://api.open-meteo.com/v1/forecast?latitude=40.4,37.4,41.65,43.4&longitude=-3.7,-6.0,-0.9,-8.4" +
    "&hourly=wind_speed_100m,shortwave_radiation&past_days=1&forecast_days=2&timezone=Europe%2FMadrid";

  // ---- Intensidad: g CO2/kWh = (1 - ren/100) * factor ciclo combinado * 1000, >= 0 ----
  function intensidadCO2(renPct) {
    if (!esNum(renPct)) return null;
    return Math.max(0, (1 - clamp(renPct, 0, 100) / 100) * S("factor_ciclo_combinado") * 1000);
  }

  // ---- Renovables estimadas (port de cargarMeteo/variablesDia/estimarDia de app.js) ----
  function variablesDia(fecha, w, s) {
    const d = new Date(fecha + "T12:00:00Z");
    const doy = (d - new Date(Date.UTC(d.getUTCFullYear(), 0, 0))) / 864e5;
    const dow = d.getUTCDay();
    return [1, w, s, dow === 0 || dow === 6 ? 1 : 0, Math.sin((2 * Math.PI * doy) / 365), Math.cos((2 * Math.PI * doy) / 365)];
  }

  // Indice horario 0..1 por dia (0.6 viento^3 + 0.4 sol), media de las zonas. Solo dias con 24 horas validas.
  function indicesDesdeMeteo(pts) {
    if (!Array.isArray(pts)) pts = [pts];
    const t = pts[0].hourly.time;
    const porDia = {}, ws = {}, ss = {};
    t.forEach((iso, i) => {
      const w = pts.reduce((s, pt) => s + clamp(pt.hourly.wind_speed_100m[i] / 40, 0, 1) ** 3, 0) / pts.length;
      const sol = pts.reduce((s, pt) => s + clamp(pt.hourly.shortwave_radiation[i] / 500, 0, 1), 0) / pts.length;
      const [d, h] = iso.split("T");
      (porDia[d] = porDia[d] || [])[Number(h.slice(0, 2))] = 0.6 * w + 0.4 * sol;
      (ws[d] = ws[d] || []).push(w);
      (ss[d] = ss[d] || []).push(sol);
    });
    for (const d of Object.keys(porDia)) {
      const a = porDia[d];
      let ok = a.length === 24;
      for (let i = 0; ok && i < 24; i++) if (!esNum(a[i])) ok = false;
      if (!ok) { delete porDia[d]; continue; }
      a.wm = media(ws[d]); a.sm = media(ss[d]);
    }
    return porDia;
  }

  function estimarDia(modelo, indice, fecha) {
    const m = media(indice);
    const v = variablesDia(fecha, indice.wm, indice.sm);
    const diario = clamp(modelo.coef.reduce((s, c, i) => s + c * v[i], 0), 5, 90);
    return indice.map((p) => clamp(diario * (m > 0 ? p / m : 1), 5, 90));
  }

  function renovablesDesdeMeteo(pts, modelo, fechaHoy, fechaManana, fechaAyer) {
    const out = { hoy: null, manana: null, ayer: null, fuente: FUENTE_RENOVABLES };
    try {
      if (!modelo || !Array.isArray(modelo.coef) || modelo.coef.length !== 6 || !pts) return out;
      const idx = indicesDesdeMeteo(pts);
      const r = (f) => (idx[f] ? estimarDia(modelo, idx[f], f).map((x) => Math.round(x * 10) / 10) : null);
      out.hoy = r(fechaHoy);
      out.manana = r(fechaManana);
      out.ayer = fechaAyer ? r(fechaAyer) : null;
    } catch (e) { out.hoy = null; out.manana = null; out.ayer = null; }
    return out;
  }

  const fechaLocal = (d, off) => {
    const x = new Date(d.getTime());
    x.setDate(x.getDate() + off);
    return x.getFullYear() + "-" + pad(x.getMonth() + 1) + "-" + pad(x.getDate());
  };

  async function cargarRenovables(opts) {
    opts = opts || {};
    const nulo = { hoy: null, manana: null, ayer: null, fuente: FUENTE_RENOVABLES };
    try {
      const modelo = opts.modelo || (root && root.MODELO) || null;
      if (!modelo) return nulo;
      const f = opts.fetch || (typeof fetch === "function" ? fetch : null);
      if (!f) return nulo;
      const res = await f(opts.url || METEO_URL);
      if (!res || !res.ok) return nulo;
      const pts = await res.json();
      const ahora = opts.ahora || new Date();
      return renovablesDesdeMeteo(pts, modelo, fechaLocal(ahora, 0), fechaLocal(ahora, 1), fechaLocal(ahora, -1));
    } catch (e) { return nulo; }
  }

  // ---- Calculadora ----
  // La tanda ocupa duracionH horas consecutivas (redondeo hacia arriba, minimo 1) DENTRO del mismo dia:
  // no se consideran tandas que cruzan la medianoche (inicio + duracionH <= 24).
  // coste = kwh * media(precio de las horas)/1000 (EUR); CO2 = kwh * media(intensidad de las horas)/1000 (kg).
  // Empates: gana siempre la hora de inicio mas temprana.
  // equilibrada: minimiza nCoste + nCO2 (50/50), normalizacion min-max sobre las opciones; si una magnitud
  // vale lo mismo en todas, su normalizada es 0. Sin ren24 -> equilibrada = null.
  // desdeHora: primera hora de inicio permitida (defecto 0). horaInicio: hora elegida por el usuario
  // (se calcula aunque sea anterior a desdeHora); si no existe -> elegida = null.
  function calcularOpciones(p) {
    const vacio = { opciones: [], masBarata: null, masCara: null, menosContamina: null, equilibrada: null, elegida: null };
    try {
      p = p || {};
      const kwh = p.kwh, precios24 = p.precios24;
      if (!esNum(kwh) || kwh < 0 || !Array.isArray(precios24) || precios24.length !== 24 || !precios24.every(esNum)) return vacio;
      const n = Math.ceil(p.duracionH);
      if (!esNum(n) || n < 1 || n > 24) return vacio;
      const ren = Array.isArray(p.ren24) && p.ren24.length === 24 && p.ren24.every(esNum) ? p.ren24 : null;
      const gh = ren ? ren.map(intensidadCO2) : null;
      const desde = esNum(p.desdeHora) ? Math.max(0, Math.floor(p.desdeHora)) : 0;

      const crear = (i) => {
        const cK = media(precios24.slice(i, i + n)) / 10; // c EUR/kWh
        const g = gh ? media(gh.slice(i, i + n)) : null;
        return { inicio: i, fin: i + n, costeEur: (kwh * cK) / 100, co2Kg: g === null ? null : (kwh * g) / 1000, cKwh: cK, gKwh: g };
      };
      const todas = [];
      for (let i = 0; i + n <= 24; i++) todas.push(crear(i));
      const opciones = todas.filter((o) => o.inicio >= desde);
      if (!opciones.length) return vacio;

      // signo 1 = minimo, -1 = maximo; solo reemplaza si es estrictamente mejor (gana el mas temprano)
      const mejor = (arr, key, signo) => arr.reduce((b, o) => (signo * (o[key] - b[key]) < -1e-12 ? o : b));
      const res = { opciones, masBarata: mejor(opciones, "costeEur", 1), masCara: mejor(opciones, "costeEur", -1),
        menosContamina: null, equilibrada: null, elegida: null };
      if (ren) {
        res.menosContamina = mejor(opciones, "co2Kg", 1);
        const cs = opciones.map((o) => o.costeEur), gs = opciones.map((o) => o.co2Kg);
        const c0 = Math.min(...cs), c1 = Math.max(...cs), g0 = Math.min(...gs), g1 = Math.max(...gs);
        const nrm = (x, a, b) => (b - a > 1e-12 ? (x - a) / (b - a) : 0);
        let best = null, bs = Infinity;
        for (const o of opciones) {
          const s = nrm(o.costeEur, c0, c1) + nrm(o.co2Kg, g0, g1);
          if (s < bs - 1e-12) { bs = s; best = o; }
        }
        res.equilibrada = best;
      }
      if (esNum(p.horaInicio)) res.elegida = todas.find((o) => o.inicio === p.horaInicio) || null;
      return res;
    } catch (e) { return vacio; }
  }

  // ---- Comparativa frente a la opcion mas cara ----
  // ahorroEurVsCara = coste(masCara) - coste(masBarata). ahorroCo2KgVsCara = CO2(masCara) - CO2(menosContamina).
  function comparativa(r) {
    if (!r || !r.masBarata || !r.masCara) return null;
    const cara = r.masCara;
    const vs = (o) => {
      if (!o) return null;
      const eur = cara.costeEur - o.costeEur;
      const co2 = esNum(o.co2Kg) && esNum(cara.co2Kg) ? cara.co2Kg - o.co2Kg : null;
      return { inicio: o.inicio, fin: o.fin, costeEur: o.costeEur, co2Kg: o.co2Kg,
        ahorroEurVsCara: eur, ahorroPctVsCara: cara.costeEur > 0 ? (eur / cara.costeEur) * 100 : 0,
        ahorroCo2KgVsCara: co2, ahorroPctCo2VsCara: co2 !== null && cara.co2Kg > 0 ? (co2 / cara.co2Kg) * 100 : null };
    };
    const b = vs(r.masBarata), mc = vs(r.menosContamina);
    return {
      ahorroEurVsCara: b.ahorroEurVsCara,
      ahorroPctVsCara: b.ahorroPctVsCara,
      ahorroCo2KgVsCara: mc ? mc.ahorroCo2KgVsCara : null,
      ahorroPctCo2VsCara: mc ? mc.ahorroPctCo2VsCara : null,
      sobrecosteElegidaVsBarata: r.elegida ? r.elegida.costeEur - r.masBarata.costeEur : null,
      porOpcion: { barata: b, menosContamina: mc, equilibrada: vs(r.equilibrada), elegida: vs(r.elegida) },
    };
  }

  // ---- Equivalencias (todo orientativo; ver SUPUESTOS) ----
  function equivalencias(co2Kg) {
    if (!esNum(co2Kg) || co2Kg < 0) return null;
    const km = co2Kg / S("kg_km_coche");
    const arbolDias = (co2Kg / S("kg_arbol_anio")) * 365;
    const tk = km < 0.1 ? "menos de 100 m en coche"
      : (km < 10 ? fmt(km, 1) : fmt(Math.round(km), 0)) + " km en un coche medio";
    const ta = arbolDias < 0.1 ? "menos de 0,1 días de absorción de un árbol"
      : arbolDias < 60 ? fmt(arbolDias, 1) + " días de absorción de un árbol"
      : fmt(arbolDias / 365, 2) + " años de absorción de un árbol";
    return { km, arbolDias, texto: "Aprox. " + tk + " · " + ta + " (cifras orientativas)" };
  }

  // kg = ahorro por uso * hogares * usos al año; arboles-año = kg / kg que absorbe un arbol al año.
  function escalarComunidad(ahorroPorUsoKg, hogares, usosAlAnio) {
    if (![ahorroPorUsoKg, hogares, usosAlAnio].every(esNum) || ahorroPorUsoKg < 0 || hogares < 0 || usosAlAnio < 0) return null;
    const kg = ahorroPorUsoKg * hogares * usosAlAnio;
    const arbolesAnio = kg / S("kg_arbol_anio");
    const km = kg / S("kg_km_coche");
    const formula = "kg = ahorro por uso (" + fmt(ahorroPorUsoKg, 3) + " kg) × hogares (" + hogares + ") × usos al año (" + usosAlAnio +
      ") = " + fmt(kg, 1) + " kg; árboles-año = kg / " + fmt(S("kg_arbol_anio"), 0) + " kg por árbol = " + fmt(arbolesAnio, 2);
    const ta = arbolesAnio < 0.1 ? "menos de 0,1 árboles-año" : fmt(arbolesAnio, 1) + " árboles-año";
    return { kg, arbolesAnio, km, formula,
      texto: "Si " + hogares + " hogares lo hicieran " + usosAlAnio + " veces al año: unos " + fmt(kg, 1) +
        " kg de CO2, aprox. " + ta + " (estimación, no medición)" };
  }

  // ======================================================================
  // T15a - Logica del producto "Hora verde" (PDF del equipo). Todo puro salvo cargarMixReal y el
  // almacenamiento inyectado de habitos.
  // ======================================================================
  const horaTxt = (h) => pad(h) + ":00";
  const eurTxt = (x) => fmt(x, 2) + " €";
  // kg >= 0.01 -> "0,28 kg"; menos -> gramos redondeados ("5 g"); menos de 0,5 g -> "menos de 1 g".
  const co2Txt = (kg) => {
    const a = Math.abs(kg);
    if (a >= 0.01) return fmt(kg, 2) + " kg";
    const g = Math.round(a * 1000);
    return g < 1 ? "menos de 1 g" : (kg < 0 ? "-" : "") + g + " g";
  };
  const formato = { eur: eurTxt, co2: co2Txt, hora: horaTxt, num: fmt };
  const EPS = 1e-12;
  const MIN_EUR = 0.005, MIN_KG = 0.0005; // por debajo de esto el ahorro se muestra como 0

  // Puntua `opciones` (min-max sobre ESE conjunto): (1-peso)*nCoste + peso*nCO2. Sin CO2 el peso se ignora.
  function puntuar(opciones, peso, hayCo2) {
    const cs = opciones.map((o) => o.costeEur), gs = opciones.map((o) => o.co2Kg);
    const c0 = Math.min(...cs), c1 = Math.max(...cs);
    const g0 = hayCo2 ? Math.min(...gs) : 0, g1 = hayCo2 ? Math.max(...gs) : 0;
    const nrm = (x, a, b) => (b - a > EPS ? (x - a) / (b - a) : 0);
    const w = hayCo2 ? peso : 0;
    return opciones.map((o) => Object.assign({}, o, {
      puntuacion: (1 - w) * nrm(o.costeEur, c0, c1) + (hayCo2 ? w * nrm(o.co2Kg, g0, g1) : 0),
    }));
  }
  // Mejor puntuacion; empate -> el primero segun `orden` (por defecto hora de inicio mas temprana).
  function mejorPuntuada(puntuadas, orden) {
    const lista = orden ? puntuadas.slice().sort(orden) : puntuadas;
    return lista.reduce((b, o) => (o.puntuacion < b.puntuacion - EPS ? o : b));
  }
  const norm01 = (x, def) => (esNum(x) ? clamp(x, 0, 1) : def);
  const resumenOpcion = (o) => (o ? { inicio: o.inicio, fin: o.fin, costeEur: o.costeEur, co2Kg: o.co2Kg, puntuacion: o.puntuacion } : null);

  function textoRecomendacion(rec, ref, hayCo2, prefijo) {
    const sufijo = hayCo2 ? "" : " (CO₂ no disponible: se elige solo por precio)";
    if (!ref || ref.inicio === rec.inicio) return "Ya estás en la mejor hora" + sufijo;
    const dE = ref.costeEur - rec.costeEur;
    const dC = hayCo2 ? ref.co2Kg - rec.co2Kg : null;
    const ganas = [];
    if (dE >= MIN_EUR) ganas.push(eurTxt(dE));
    if (dC !== null && dC >= MIN_KG) ganas.push(co2Txt(dC) + " de CO₂");
    if (!ganas.length) return "Ya estás en la mejor hora" + sufijo;
    let t = (prefijo || "Hora recomendada") + ": " + horaTxt(rec.inicio) + ", ahorras " + ganas.join(" y ");
    if (dE <= -MIN_EUR) t += ", aunque cuesta " + eurTxt(-dE) + " más";
    if (dC !== null && dC <= -MIN_KG) t += ", aunque emite " + co2Txt(-dC) + " más de CO₂";
    return t + sufijo;
  }

  // recomendarConPeso({precios24, ren24|null, kwh, duracionH, peso=0.5, horaLimite=24, desdeHora=0})
  // Opciones factibles: inicio >= desdeHora y fin <= horaLimite (tanda dentro del mismo dia).
  // ahora = tanda que empieza en desdeHora (null si no cabe). Los ahorros se miden frente a "ahora".
  // Devuelve siempre el objeto; sin opciones factibles: recomendada = null, ahorros = null.
  function recomendarConPeso(p) {
    const vacio = (texto) => ({ recomendada: null, ahora: null, ahorroEur: null, ahorroCo2Kg: null, texto, opciones: [] });
    try {
      p = p || {};
      const base = calcularOpciones({ kwh: p.kwh, precios24: p.precios24, ren24: p.ren24, duracionH: p.duracionH, desdeHora: 0 });
      if (!base.opciones.length) return vacio("No hay datos suficientes para recomendar una hora");
      const hayCo2 = base.opciones[0].co2Kg !== null;
      const peso = norm01(p.peso, 0.5);
      const desde = esNum(p.desdeHora) ? clamp(Math.floor(p.desdeHora), 0, 23) : 0;
      const limite = esNum(p.horaLimite) ? p.horaLimite : 24;
      const factibles = base.opciones.filter((o) => o.inicio >= desde && o.fin <= limite);
      if (!factibles.length) return vacio("Ninguna hora termina antes de las " + horaTxt(Math.min(24, Math.max(0, Math.floor(limite)))));
      const pts = puntuar(factibles, peso, hayCo2);
      const rec = mejorPuntuada(pts);
      const ahora = pts.find((o) => o.inicio === desde) || null;
      return {
        recomendada: resumenOpcion(rec), ahora: resumenOpcion(ahora),
        ahorroEur: ahora ? ahora.costeEur - rec.costeEur : null,
        ahorroCo2Kg: ahora && hayCo2 ? ahora.co2Kg - rec.co2Kg : null,
        texto: textoRecomendacion(rec, ahora, hayCo2), opciones: pts,
      };
    } catch (e) { return vacio("No hay datos suficientes para recomendar una hora"); }
  }

  // ---- Habitos (almacenamiento inyectable: {getItem(k), setItem(k,v)}; p. ej. window.localStorage) ----
  const CLAVE_USOS = "ecosost_usos";
  const MAX_USOS = 200, N_HABITO = 20, MIN_HABITO = 3, VENTANA_HABITO = 3;
  function leerUsos(storage) {
    try {
      const a = JSON.parse(storage.getItem(CLAVE_USOS) || "[]");
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  // Guarda {aparatoId,hora,fecha}. hora entera 0..23. Devuelve la lista guardada o null si la entrada/almacen no valen.
  function registrarUso(storage, aparatoId, hora, fechaISO) {
    try {
      if (!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") return null;
      if (typeof aparatoId !== "string" || !aparatoId || !esNum(hora) || hora < 0 || hora >= 24) return null;
      const usos = leerUsos(storage);
      usos.push({ aparatoId, hora: Math.floor(hora), fecha: typeof fechaISO === "string" && fechaISO ? fechaISO : new Date().toISOString() });
      const rec = usos.slice(-MAX_USOS);
      storage.setItem(CLAVE_USOS, JSON.stringify(rec));
      return rec;
    } catch (e) { return null; }
  }
  // horaTipica = moda de las ultimas 20 horas de uso del aparato; si hay empate de moda, media redondeada.
  // null con menos de 3 usos. (La media es lineal: no trata 23:00 y 01:00 como cercanas.)
  function habitoDe(fuente, aparatoId) {
    const usos = Array.isArray(fuente) ? fuente : fuente && typeof fuente.getItem === "function" ? leerUsos(fuente) : [];
    const horas = usos.filter((u) => u && u.aparatoId === aparatoId && esNum(u.hora) && u.hora >= 0 && u.hora < 24)
      .slice(-N_HABITO).map((u) => Math.floor(u.hora));
    const n = horas.length;
    if (n < MIN_HABITO) return { horaTipica: null, n };
    const cuenta = {};
    horas.forEach((h) => { cuenta[h] = (cuenta[h] || 0) + 1; });
    const max = Math.max(...Object.values(cuenta));
    const modas = Object.keys(cuenta).filter((h) => cuenta[h] === max).map(Number);
    return { horaTipica: modas.length === 1 ? modas[0] : Math.round(media(horas)), n };
  }

  // sugerirPorHabito({habito:{horaTipica,n}|number, precios24, ren24|null, peso=0.5, duracionH, kwh=1, desdeHora=0, horaLimite=24})
  // Mejor puntuada con inicio a +-3 h de la hora habitual (puntuacion normalizada dentro de esa ventana).
  // Empate: la mas cercana a la rutina y luego la mas temprana. Ahorros frente a la hora habitual (habitual).
  function sugerirPorHabito(p) {
    const sin = (texto) => ({ horaHabitual: null, recomendada: null, habitual: null, ahorroEur: null, ahorroCo2Kg: null, texto, opciones: [] });
    try {
      p = p || {};
      const hh = p.habito && typeof p.habito === "object" ? p.habito.horaTipica : p.habito;
      if (!esNum(hh)) return sin("Aún no conocemos tu rutina: usa el aparato unas veces más");
      const base = calcularOpciones({ kwh: esNum(p.kwh) ? p.kwh : 1, precios24: p.precios24, ren24: p.ren24, duracionH: p.duracionH, desdeHora: 0 });
      if (!base.opciones.length) return sin("No hay datos suficientes para recomendar una hora");
      const hayCo2 = base.opciones[0].co2Kg !== null;
      const peso = norm01(p.peso, 0.5);
      const desde = esNum(p.desdeHora) ? clamp(Math.floor(p.desdeHora), 0, 23) : 0;
      const limite = esNum(p.horaLimite) ? p.horaLimite : 24;
      const ventana = base.opciones.filter((o) => Math.abs(o.inicio - hh) <= VENTANA_HABITO && o.inicio >= desde && o.fin <= limite);
      if (!ventana.length) return Object.assign(sin("Ninguna hora cercana a tu rutina cumple tu límite"), { horaHabitual: hh });
      const pts = puntuar(ventana, peso, hayCo2);
      const rec = mejorPuntuada(pts, (a, b) => Math.abs(a.inicio - hh) - Math.abs(b.inicio - hh) || a.inicio - b.inicio);
      const hab = base.opciones.find((o) => o.inicio === hh) || null;
      let texto;
      if (hab && hab.inicio === rec.inicio) texto = "Tu hora habitual (" + horaTxt(hh) + ") ya es tu hora verde más cercana";
      else texto = textoRecomendacion(rec, hab, hayCo2, "Tu hora verde más cercana a tu rutina (" + horaTxt(hh) + ")");
      return {
        horaHabitual: hh, recomendada: resumenOpcion(rec), habitual: resumenOpcion(hab),
        ahorroEur: hab ? hab.costeEur - rec.costeEur : null,
        ahorroCo2Kg: hab && hayCo2 ? hab.co2Kg - rec.co2Kg : null,
        texto, opciones: pts,
      };
    } catch (e) { return sin("No hay datos suficientes para recomendar una hora"); }
  }

  // ---- Niveles de funcionamiento (seccion 4 del PDF) ----
  const AUTOMATICO = ["coche", "termo"];
  const MOTIVO_NO_AUTO = "Muchas lavadoras no arrancan solas al recibir corriente";
  function nivelesFuncionamiento(aparatoId) {
    const auto = AUTOMATICO.indexOf(aparatoId) >= 0;
    return [
      { id: "aviso", nombre: "Avisarme", descripcion: "Te llega un aviso: «En 30 minutos empieza tu hora verde»", disponible: true },
      { id: "diferido", nombre: "Inicio diferido", descripcion: "La app te dice cuántas horas retrasar el arranque en tu aparato", disponible: true },
      { id: "automatico", nombre: "Programar automáticamente",
        descripcion: auto ? "La app programa sola la carga o el calentado en tu hora verde" : "Solo disponible para el coche eléctrico y el termo",
        disponible: auto, motivo: auto ? null : MOTIVO_NO_AUTO },
    ];
  }
  // Horas a retrasar desde horasActuales hasta horaRecomendada (con vuelta a medianoche).
  function textoRetraso(horasActuales, horaRecomendada) {
    if (!esNum(horasActuales) || !esNum(horaRecomendada)) return null;
    const d = (((Math.round(horaRecomendada) - Math.round(horasActuales)) % 24) + 24) % 24;
    if (d === 0) return "No hace falta retrasar el arranque";
    return "Retrasa el arranque " + d + (d === 1 ? " hora" : " horas");
  }

  // ---- Mix real de la red (REE, dato diario) ----
  const URL_MIX = "https://apidatos.ree.es/es/datos/generacion/estructura-generacion";
  const FUENTE_MIX = "dato oficial de REE (diario, no por hora)";
  const quitaTildes = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // Parser puro. json = respuesta de REE: included[].attributes {title,type,color,values[{percentage(0..1),datetime}]}.
  // Ignora el agregado "total". renovable = type "Renovable" (no "No-Renovable"). porcentaje en 0..100.
  function parsearMixREE(json) {
    try {
      const inc = json && Array.isArray(json.included) ? json.included : null;
      if (!inc) return null;
      const items = [];
      let fecha = null;
      for (const it of inc) {
        const a = it && it.attributes;
        if (!a || !Array.isArray(a.values) || !a.values.length || typeof a.title !== "string") continue;
        const tipo = quitaTildes(a.type || "").toLowerCase().replace(/[^a-z]/g, "");
        if (tipo === "total" || /^generacion\s*total$/i.test(quitaTildes(a.title))) continue;
        const v = a.values[0];
        if (!v || !esNum(v.percentage)) continue;
        if (!fecha && typeof v.datetime === "string") fecha = v.datetime.slice(0, 10);
        items.push({ id: quitaTildes(a.title).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""), nombre: a.title,
          pct: v.percentage * 100, renovable: tipo === "renovable", color: typeof a.color === "string" ? a.color : null });
      }
      if (!items.length || !fecha) return null;
      items.sort((x, y) => y.pct - x.pct);
      const r1 = (x) => Math.round(x * 10) / 10;
      return {
        fecha,
        tecnologias: items.map((t) => ({ id: t.id, nombre: t.nombre, porcentaje: r1(t.pct), renovable: t.renovable, color: t.color })),
        renovablePct: r1(items.filter((t) => t.renovable).reduce((s, t) => s + t.pct, 0)),
        fuente: FUENTE_MIX,
      };
    } catch (e) { return null; }
  }
  const fechaMadrid = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const restaDias = (iso, n) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
  };
  // opts: {fetch, ahora(Date)}. Prueba ayer y anteayer (fechas Europe/Madrid). Nunca lanza: null si falla.
  async function cargarMixReal(opts) {
    try {
      opts = opts || {};
      const f = opts.fetch || (typeof fetch === "function" ? fetch : null);
      if (!f) return null;
      const hoy = fechaMadrid(opts.ahora || new Date());
      for (const n of [1, 2]) {
        try {
          const dia = restaDias(hoy, n);
          const res = await f(URL_MIX + "?start_date=" + dia + "T00:00&end_date=" + dia + "T23:59&time_trunc=day");
          if (!res || !res.ok) continue;
          const mix = parsearMixREE(await res.json());
          if (mix) return mix;
        } catch (e) { /* prueba el dia anterior */ }
      }
      return null;
    } catch (e) { return null; }
  }

  // ---- Avisos que explican el porque ----
  // nivelRenovable: "bajo" (<35) | "medio" (35..<60) | "alto" (>=60). null si renPct no es numero.
  function nivelRenovable(renPct) {
    if (!esNum(renPct)) return null;
    return renPct < 35 ? "bajo" : renPct < 60 ? "medio" : "alto";
  }
  // Solo nombra viento o sol si el llamador pasa causa:'viento'|'sol'; sin causa no se inventa ninguna.
  function avisoExplicativo(p) {
    p = p || {};
    const niv = nivelRenovable(p.renPct);
    if (!niv) return null;
    const pct = Math.round(clamp(p.renPct, 0, 100)) + " %";
    const suj = typeof p.horaTxt === "string" && p.horaTxt ? p.horaTxt : "Ahora";
    const c = p.causa === "viento" || p.causa === "sol" ? p.causa : null;
    const causa = {
      alto: { viento: "sopla mucho viento", sol: "hay mucho sol" },
      medio: { viento: "sopla algo de viento", sol: "hay algo de sol" },
      bajo: { viento: "sopla poco viento", sol: "hay poco sol" },
    }[niv];
    const cola = { alto: "es renovable: buen momento para tus aparatos", medio: "es renovable", bajo: "es renovable: si puedes, espera a una hora más verde" }[niv];
    if (c) return suj + " " + causa[c] + ": el " + pct + " de tu luz " + cola;
    return suj + ", el " + pct + " de tu luz " + cola;
  }

  // ---- Resumen mensual ----
  const NOMBRES_USO = {
    lavadora: ["lavadora", "lavadoras"], lavavajillas: ["lavavajillas", "lavavajillas"],
    coche: ["carga del coche", "cargas del coche"], termo: ["calentado del termo", "calentados del termo"],
    calefactor: ["uso del calefactor", "usos del calefactor"],
  };
  const nombreUso = (id, n) => (NOMBRES_USO[id] || ["uso", "usos"])[n === 1 ? 0 : 1];
  const listaY = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " y " + a[a.length - 1]);
  // usos = [{aparatoId, fecha("YYYY-MM-DD..."), ahorroEur, ahorroCo2Kg}]. opciones: {mes:"YYYY-MM"} filtra por fecha.
  // Suma de ahorros acotada a >= 0 (la tarjeta nunca muestra ahorro negativo). Entradas invalidas se ignoran.
  function resumenMensual(usos, opciones) {
    opciones = opciones || {};
    const lista = (Array.isArray(usos) ? usos : []).filter((u) => u && typeof u.aparatoId === "string" &&
      (!opciones.mes || (typeof u.fecha === "string" && u.fecha.slice(0, 7) === opciones.mes)));
    const porAparato = {};
    let eur = 0, co2 = 0;
    for (const u of lista) {
      porAparato[u.aparatoId] = (porAparato[u.aparatoId] || 0) + 1;
      if (esNum(u.ahorroEur)) eur += u.ahorroEur;
      if (esNum(u.ahorroCo2Kg)) co2 += u.ahorroCo2Kg;
    }
    eur = Math.max(0, eur); co2 = Math.max(0, co2);
    const n = lista.length;
    const partes = Object.keys(porAparato).sort((a, b) => porAparato[b] - porAparato[a] || (a < b ? -1 : 1))
      .map((id) => porAparato[id] + " " + nombreUso(id, porAparato[id]));
    return {
      usosEnHoraVerde: n, ahorroEur: eur, ahorroCo2Kg: co2, porAparato,
      texto: n ? "Este mes moviste " + listaY(partes) + " a la hora verde" : "Este mes aún no has movido ningún uso a la hora verde",
      equivalencias: equivalencias(co2),
    };
  }
  // Tarjeta tipo "Spotify Wrapped": la UI solo pinta titulo + lineas; textoCompartir es el texto para redes.
  function tarjetaCompartir(resumen) {
    if (!resumen || !esNum(resumen.usosEnHoraVerde)) return null;
    const lineas = [resumen.texto];
    if (resumen.usosEnHoraVerde > 0) {
      lineas.push("Ahorré " + eurTxt(resumen.ahorroEur) + " en la factura");
      const eq = resumen.equivalencias;
      lineas.push("Evité " + co2Txt(resumen.ahorroCo2Kg) + " de CO₂" +
        (eq && eq.km >= 0.1 ? " (como " + fmt(eq.km, eq.km < 10 ? 1 : 0) + " km en coche)" : ""));
    }
    return { titulo: "Mi mes en hora verde", lineas, textoCompartir: lineas.join("\n") + "\n#HoraVerde" };
  }

  // ---- Comunidad ----
  const numOr0 = (x) => (esNum(x) && x > 0 ? x : 0);
  // panelBarrio(portales, criterio="usos"): portales [{portal|nombre, ahorroEur, ahorroCo2Kg, usos}].
  // Ranking por criterio ("usos" -> esfuerzo, "co2", "eur"); desempate: CO2, euros, nombre. posicion 1..n.
  function panelBarrio(portales, criterio) {
    const lista = (Array.isArray(portales) ? portales : []).filter((p) => p && (p.portal || p.nombre))
      .map((p) => ({ portal: String(p.portal || p.nombre), ahorroEur: numOr0(p.ahorroEur), ahorroCo2Kg: numOr0(p.ahorroCo2Kg), usos: numOr0(p.usos) }));
    const clave = { usos: "usos", co2: "ahorroCo2Kg", eur: "ahorroEur" }[criterio] || "usos";
    lista.sort((a, b) => b[clave] - a[clave] || b.ahorroCo2Kg - a.ahorroCo2Kg || b.ahorroEur - a.ahorroEur || (a.portal < b.portal ? -1 : a.portal > b.portal ? 1 : 0));
    const eur = lista.reduce((s, p) => s + p.ahorroEur, 0), co2 = lista.reduce((s, p) => s + p.ahorroCo2Kg, 0);
    const usos = lista.reduce((s, p) => s + p.usos, 0);
    return {
      ahorroConjuntoEur: eur, ahorroConjuntoCo2Kg: co2, usosConjunto: usos,
      ranking: lista.map((p, i) => Object.assign({}, p, { posicion: i + 1 })),
      equivalencias: equivalencias(co2),
      texto: lista.length ? "Entre " + lista.length + " portales ahorráis " + eurTxt(eur) + " y " + co2Txt(co2) + " de CO₂" : "Aún no hay portales en el barrio",
    };
  }
  const FICHAS_COLE = [
    { titulo: "La luz no es igual a todas horas", texto: "La electricidad se produce con fuentes distintas según la hora: cuando hay viento o sol, gran parte es renovable; cuando no, entran más centrales de gas." },
    { titulo: "Mover el consumo", texto: "Poner la lavadora cuando hay más energía limpia no gasta menos luz, pero contamina menos y suele salir más barato." },
    { titulo: "Renovable no es lo mismo que bajo en carbono", texto: "El viento, el sol y el agua se renuevan solos. La nuclear emite poco CO₂ pero no es renovable porque usa uranio." },
  ];
  // modoCole(clases): clases [{clase|nombre, usosDesplazados|usos}] -> ranking por usos movidos a hora verde.
  function modoCole(clases) {
    const lista = (Array.isArray(clases) ? clases : []).filter((c) => c && (c.clase || c.nombre))
      .map((c) => ({ clase: String(c.clase || c.nombre), usosDesplazados: numOr0(c.usosDesplazados !== undefined ? c.usosDesplazados : c.usos) }));
    lista.sort((a, b) => b.usosDesplazados - a.usosDesplazados || (a.clase < b.clase ? -1 : a.clase > b.clase ? 1 : 0));
    return {
      ranking: lista.map((c, i) => Object.assign({}, c, { posicion: i + 1 })),
      fichas: FICHAS_COLE.map((f) => Object.assign({}, f)),
    };
  }

  // ======================================================================
  // T16 (S21) - Comparador de 3 referencias, ventana movil, equivalencias reales, impacto automatico y mensajes.
  // Todo puro. Precios en EUR/MWh (cKwh = c EUR/kWh = EUR/MWh / 10). CO2 estimado: g/kWh = intensidadCO2(ren %).
  // ======================================================================
  const NOTA_VERIF = "orientativo, a verificar con la fuente oficial antes de publicar";
  const EQUIVALENCIAS_REALES = [
    { id: "madrid_murcia", etiqueta: "Viaje Madrid–Murcia por carretera", valor: 400, unidad: "km", nota: NOTA_VERIF + " (unos 400 km por carretera)" },
    { id: "madrid_barcelona", etiqueta: "Viaje Madrid–Barcelona por carretera", valor: 620, unidad: "km", nota: NOTA_VERIF + " (unos 620 km por carretera)" },
    { id: "arbol_dia", etiqueta: "CO2 que absorbe un árbol en un día", valor: Math.round((SUPUESTOS.kg_arbol_anio.valor / 365) * 10000) / 10000, unidad: "kg CO2/día",
      nota: NOTA_VERIF + " (el CO2 anual de un árbol, " + SUPUESTOS.kg_arbol_anio.valor + " kg, entre 365 días)" },
  ];
  EQUIVALENCIAS_REALES.forEach((e) => { SUPUESTOS["eq_" + e.id] = { etiqueta: e.etiqueta, valor: e.valor, unidad: e.unidad, nota: e.nota }; });
  const EQ = (id) => EQUIVALENCIAS_REALES.find((e) => e.id === id).valor;

  const miles = (x) => String(Math.round(x)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const delPct = (p) => (p < 0.1 ? "menos del 0,1 %" : "el " + pctTxt(p)); // "el 0,3 %" / "menos del 0,1 %"
  const pctTxt = (p) => (p < 0.1 ? "menos del 0,1 %" : p < 10 ? fmt(p, 1) + " %" : Math.round(p) + " %");
  const sumaDias = (iso, n) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };

  // Ventana de horas reales alrededor de "ahora" (fecha ISO + hora 0..23). Ver cabecera.
  function construirVentana(p) {
    const vacia = { entradas: [], corta: true, completa: false };
    try {
      p = p || {};
      if (typeof p.fecha !== "string" || !esNum(p.hora)) return vacia;
      const desde = esNum(p.desde) ? Math.floor(p.desde) : -23, hasta = esNum(p.hasta) ? Math.floor(p.hasta) : 0;
      const precios = p.precios || {}, ren = p.ren || {};
      const entrada = (k) => {
        const t = Math.floor(p.hora) + k, dia = Math.floor(t / 24), h = ((t % 24) + 24) % 24, f = sumaDias(p.fecha, dia);
        const arr = precios[f];
        if (!Array.isArray(arr) || arr.length !== 24 || !esNum(arr[h])) return null;
        const r = Array.isArray(ren[f]) && ren[f].length === 24 && esNum(ren[f][h]) ? ren[f][h] : null;
        return { fecha: f, h, off: k, precio: arr[h], ren: r };
      };
      const entradas = [];
      if (hasta <= 0) {
        for (let k = hasta; k >= desde; k--) { const e = entrada(k); if (!e) break; entradas.unshift(e); }
      } else {
        for (let k = Math.max(0, desde); k <= hasta; k++) { const e = entrada(k); if (!e) break; entradas.push(e); }
      }
      const total = (hasta <= 0 ? hasta : hasta) - (hasta <= 0 ? desde : Math.max(0, desde)) + 1;
      return { entradas, corta: entradas.length < total, completa: entradas.length === total };
    } catch (e) { return vacia; }
  }

  // Referencias sobre una ventana de horas consecutivas. Empates: la franja mas temprana (indice menor).
  function referenciasVentana(p) {
    try {
      p = p || {};
      const precios = p.precios;
      const n = Math.ceil(p.duracionH);
      if (!Array.isArray(precios) || !precios.length || !precios.every(esNum) || !esNum(n) || n < 1 || n > precios.length) return null;
      const ren = Array.isArray(p.ren) && p.ren.length === precios.length ? p.ren : null;
      const gh = ren ? ren.map((x) => (esNum(x) ? intensidadCO2(x) : null)) : null;
      const franjas = [];
      for (let i = 0; i + n <= precios.length; i++) {
        const gs = gh ? gh.slice(i, i + n) : null;
        const ok = gs && gs.every(esNum);
        franjas.push({ inicio: i, fin: i + n, cKwh: media(precios.slice(i, i + n)) / 10, gKwh: ok ? media(gs) : null });
      }
      const mejor = (arr, key, signo) => arr.reduce((b, o) => (signo * (o[key] - b[key]) < -EPS ? o : b));
      const conCo2 = franjas.filter((f) => f.gKwh !== null);
      const res = { n, duracionH: n, hayCo2: conCo2.length > 0, franjas,
        masBarata: mejor(franjas, "cKwh", 1), masCara: mejor(franjas, "cKwh", -1),
        menosContamina: null, masContaminante: null, equilibrada: null };
      if (conCo2.length) {
        res.menosContamina = mejor(conCo2, "gKwh", 1);
        res.masContaminante = mejor(conCo2, "gKwh", -1);
        const c0 = Math.min(...conCo2.map((f) => f.cKwh)), c1 = Math.max(...conCo2.map((f) => f.cKwh));
        const g0 = res.menosContamina.gKwh, g1 = res.masContaminante.gKwh;
        const nrm = (x, a, b) => (b - a > EPS ? (x - a) / (b - a) : 0);
        let best = null, bs = Infinity;
        for (const f of conCo2) {
          const s = nrm(f.cKwh, c0, c1) + nrm(f.gKwh, g0, g1);
          if (s < bs - EPS) { bs = s; best = f; }
        }
        res.equilibrada = best;
      }
      return res;
    } catch (e) { return null; }
  }

  const EPS_C = 0.05, EPS_G = 0.5; // por debajo de esto (c€/kWh, g/kWh) se dice "lo mismo"
  const cTxt = (x) => fmt(Math.abs(x), 1) + " c€";
  const gTxt = (x) => Math.round(Math.abs(x)) + " g";
  const masMenos = (x) => (x > 0 ? "más" : "menos");

  // d = seleccionada - referencia (c€/kWh y g/kWh). Positivo = mas caro / mas CO2. Nunca dice "ahorras" si es peor.
  function textoDiferencia(modo, dC, dG) {
    const fut = modo === "futuro";
    const costeIgual = Math.abs(dC) < EPS_C, co2Igual = dG !== null && Math.abs(dG) < EPS_G;
    const ini = fut ? "Si usas esta franja " : "Si hubieras usado esta franja ";
    if (costeIgual && co2Igual) return fut ? "Gastarás y emitirás lo mismo por cada kWh." : "Habrías gastado y emitido lo mismo por cada kWh.";
    const c = (fut ? "gastarás " : "habrías gastado ") + (costeIgual ? "lo mismo" : cTxt(dC) + " " + masMenos(dC));
    if (dG === null) return ini + c + " por cada kWh. CO₂ no disponible.";
    const g = (fut ? "emitirás " : "emitido ") + (co2Igual ? "lo mismo de CO₂" : gTxt(dG) + " " + masMenos(dG) + " de CO₂");
    return ini + c + " y " + g + " por cada kWh.";
  }

  // Compara la franja que empieza en `inicio` (misma duracion que refs) con las 3 referencias.
  function compararFranja(refs, inicio, modo) {
    try {
      if (!refs || !Array.isArray(refs.franjas)) return null;
      const sel = refs.franjas.find((f) => f.inicio === inicio);
      if (!sel) return null;
      const fut = modo === "futuro";
      const una = (ref) => {
        if (!ref) return null;
        const dC = sel.cKwh - ref.cKwh;
        const dG = sel.gKwh !== null && ref.gKwh !== null ? sel.gKwh - ref.gKwh : null;
        const misma = ref.inicio === sel.inicio;
        return { franja: ref, dCent: dC, dPct: ref.cKwh > 0 ? (dC / ref.cKwh) * 100 : 0, dG,
          dGPct: dG !== null && ref.gKwh > 0 ? (dG / ref.gKwh) * 100 : null, misma,
          texto: misma ? "Es justo esta franja." : textoDiferencia(modo, dC, dG) };
      };
      const vs = { barata: una(refs.masBarata), menosContamina: una(refs.menosContamina), equilibrada: una(refs.equilibrada) };
      // Titular de una linea
      const b = vs.barata, m = vs.menosContamina;
      const costeIgual = Math.abs(b.dCent) < EPS_C;
      const parteC = costeIgual ? (fut ? "Esta franja es de las más baratas" : "Esta franja habría sido de las más baratas")
        : (fut ? "Esta franja te costará " : "Esta franja te habría costado ") + cTxt(b.dCent) + "/kWh " + masMenos(b.dCent) + " que la más barata";
      let titular;
      if (!m || m.dG === null) titular = parteC + ". CO₂ no disponible.";
      else if (Math.abs(m.dG) < EPS_G) {
        titular = costeIgual ? (fut ? "Esta franja ya es de las mejores en precio y en CO₂." : "Esta franja habría sido de las mejores en precio y en CO₂.")
          : parteC + " y emite lo mismo de CO₂ que la menos contaminante.";
      } else titular = parteC + " y " + (fut ? "emitirá " : "habría emitido ") + gTxt(m.dG) + "/kWh " + masMenos(m.dG) + " de CO₂ que la menos contaminante.";
      return { seleccionada: sel, vs, titular };
    } catch (e) { return null; }
  }

  // ---- Equivalencias con hechos reales (todo orientativo; ver EQUIVALENCIAS_REALES y SUPUESTOS) ----
  const distTxt = (km) => (km < 1 ? "unos " + Math.max(10, Math.round(km * 100) * 10) + " m" : km < 10 ? fmt(km, 1) + " km" : Math.round(km) + " km");
  function duracionArbol(dias) {
    if (dias < 1) { const h = Math.round(dias * 24); return h < 1 ? "menos de 1 hora" : h + (h === 1 ? " hora" : " horas"); }
    if (dias < 60) { const d = Math.round(dias * 10) / 10; return fmt(d, d % 1 === 0 ? 0 : 1) + (d === 1 ? " día" : " días"); }
    return fmt(dias / 365, 1) + " años";
  }
  function equivalenciasReales(co2Kg) {
    if (!esNum(co2Kg) || co2Kg < 0) return null;
    const km = co2Kg / S("kg_km_coche");
    const dias = (co2Kg / S("kg_arbol_anio")) * 365;
    const mm = EQ("madrid_murcia"), mb = EQ("madrid_barcelona");
    const items = [
      { id: "coche", etiqueta: "En coche", texto: distTxt(km) + " en un coche medio" },
      { id: "madrid_murcia", etiqueta: "Madrid–Murcia", texto: delPct((km / mm) * 100) + " de un Madrid–Murcia (≈ " + mm + " km, ≈ " + Math.round(mm * S("kg_km_coche")) + " kg de CO₂)" },
      { id: "madrid_barcelona", etiqueta: "Madrid–Barcelona", texto: delPct((km / mb) * 100) + " de un Madrid–Barcelona (≈ " + mb + " km)" },
      { id: "arbol", etiqueta: "Un árbol", texto: "lo que absorbe un árbol en " + duracionArbol(dias) },
    ];
    return { co2Kg, km, arbolDias: dias, items,
      frase: "equivale a " + distTxt(km) + " en coche (" + delPct((km / mm) * 100) + " de un Madrid–Murcia)" };
  }

  // Frases con contexto para entender una cantidad de CO2 (kg). Orientativas.
  // fraseCoche(0.1) -> "lo que emite un coche en 830 m, como ir en coche a comprar el pan"
  function fraseCoche(co2Kg) {
    if (!esNum(co2Kg) || co2Kg <= 0) return null;
    const km = co2Kg / S("kg_km_coche");
    const ctx = km < 0.3 ? "" : km < 2 ? ", como ir en coche a comprar el pan" : km < 8 ? ", como un trayecto corto en coche por la ciudad"
      : km < 40 ? ", como ir y volver en coche al trabajo" : "";
    return "lo que emite un coche en " + (km >= 1000 ? miles(km) + " km" : distTxt(km)) + ctx;
  }
  // fraseArbol(15) -> "lo que absorbe un árbol en 9 meses"; fraseArbol(15000) -> "lo que absorben 714 árboles en un año"
  function fraseArbol(co2Kg) {
    if (!esNum(co2Kg) || co2Kg <= 0) return null;
    const arboles = co2Kg / S("kg_arbol_anio"), dias = arboles * 365;
    if (arboles >= 1.5) return "lo que absorben " + miles(arboles) + " árboles en un año";
    if (arboles >= 0.95) return "lo que absorbe un árbol en un año";
    if (dias >= 45) { const m = Math.round(dias / 30.4); return "lo que absorbe un árbol en " + m + (m === 1 ? " mes" : " meses"); }
    if (dias >= 2) return "lo que absorbe un árbol en " + Math.round(dias) + " días";
    return "lo que absorbe un árbol en " + duracionArbol(dias);
  }

  // ---- Impacto potencial automatico (sin controles): usos de 1 kWh en un dia real ----
  function impactoPotencial(p) {
    try {
      p = p || {};
      const hogares = esNum(p.hogares) ? p.hogares : 1000, usosDia = esNum(p.usosDia) ? p.usosDia : 1;
      const kwh = esNum(p.kwh) ? p.kwh : S("lavadora_kwh"), dur = esNum(p.duracionH) ? p.duracionH : S("lavadora_h");
      const refs = referenciasVentana({ precios: p.precios, ren: p.ren, duracionH: dur });
      if (!refs || hogares < 0 || usosDia < 0 || kwh < 0) return null;
      const usosAlAnio = Math.round(usosDia * 365);
      const eurUso = Math.max(0, ((refs.masCara.cKwh - refs.masBarata.cKwh) * kwh) / 100);
      const co2Uso = refs.hayCo2 ? Math.max(0, ((refs.masContaminante.gKwh - refs.menosContamina.gKwh) * kwh) / 1000) : null;
      const esc = co2Uso !== null ? escalarComunidad(co2Uso, hogares, usosAlAnio) : null;
      const eurAnio = eurUso * hogares * usosAlAnio;
      const supuestos = miles(hogares) + " hogares · " + (usosDia === 1 ? "1 uso al día" : fmt(usosDia, 1) + " usos al día") + " · " + fmt(kwh, kwh % 1 ? 1 : 0) + " kWh por uso (como un ciclo de lavadora)";
      const formula = co2Uso !== null
        ? fmt(co2Uso, 3) + " kg × " + miles(hogares) + " hogares × " + usosAlAnio + " días = " + miles(esc.kg) + " kg de CO₂ al año"
        : fmt(eurUso, 3) + " € × " + miles(hogares) + " hogares × " + usosAlAnio + " días = " + miles(eurAnio) + " € al año";
      return { hogares, usosAlAnio, kwh, duracionH: refs.n, hayCo2: refs.hayCo2, refs,
        ahorroEurUso: eurUso, ahorroCo2KgUso: co2Uso,
        masLimpia: refs.menosContamina, masSucia: refs.masContaminante, masBarata: refs.masBarata, masCara: refs.masCara,
        anual: { eur: eurAnio, co2Kg: esc ? esc.kg : null, arbolesAnio: esc ? esc.arbolesAnio : null, km: esc ? esc.km : null },
        supuestos, formula };
    } catch (e) { return null; }
  }

  // ---- Mensajito contextual (ventana hacia delante: idx 0 = ahora). Sin falsa urgencia. ----
  function mensajeContextual(p) {
    try {
      p = p || {};
      const precios = p.precios, horas = p.horas;
      if (!Array.isArray(precios) || !precios.every(esNum) || !Array.isArray(horas) || horas.length !== precios.length) return null;
      const ren = Array.isArray(p.ren) && p.ren.length === precios.length ? p.ren : null;
      const g = ren ? ren.map((x) => (esNum(x) ? intensidadCO2(x) : null)) : null;
      const hayG = !!g && g.every(esNum);
      const n = precios.length;
      if (n >= 6) {
        const c = precios.map((x) => x / 10);
        const cuenta = (arr, i) => arr.filter((x) => x <= arr[i] + EPS).length; // puesto (los empates cuentan en contra)
        const hay = (arr) => Math.max(...arr) - Math.min(...arr) > 0.05 * Math.max(...arr); // sin diferencia real no se presume "buen momento"
        const baratas = hay(c) && cuenta(c, 0) <= 3, limpias = hayG && hay(g) && cuenta(g, 0) <= 3;
        if (baratas || limpias) {
          const que = baratas && limpias ? "más baratas y más limpias" : baratas ? "más baratas" : "más limpias";
          return { id: "ahora", tipo: "ahora", estimado: hayG,
            texto: "Ahora es buen momento: está entre las 3 horas " + que + " de las próximas " + n + " h (" + fmt(c[0], 1) + " c€/kWh" + (hayG ? ", ≈ " + Math.round(g[0]) + " g de CO₂/kWh" : "") + ")." };
        }
        const mejora = (arr) => {
          let k = 1;
          for (let i = 2; i < n; i++) if (arr[i] < arr[k] - EPS) k = i;
          return arr[0] > 0 && arr[k] <= arr[0] * 0.85 ? { k, pct: Math.round((1 - arr[k] / arr[0]) * 100) } : null;
        };
        const mg = hayG ? mejora(g) : null, mc = mejora(c);
        const cuando = (k) => "En " + k + (k === 1 ? " hora" : " horas") + " (a las " + horaTxt(horas[k]) + ")";
        if (mg) return { id: "mejor-co2", tipo: "mejor", estimado: true,
          texto: cuando(mg.k) + " la luz será un " + mg.pct + " % más limpia que ahora (≈ " + Math.round(g[mg.k]) + " frente a ≈ " + Math.round(g[0]) + " g de CO₂/kWh)." };
        if (mc) return { id: "mejor-precio", tipo: "mejor", estimado: false,
          texto: cuando(mc.k) + " la luz será un " + mc.pct + " % más barata que ahora (" + fmt(c[mc.k], 1) + " frente a " + fmt(c[0], 1) + " c€/kWh)." };
      }
      const im = p.impacto;
      if (im && im.ahorroCo2KgUso !== null && im.ahorroCo2KgUso > 0) {
        const eq = equivalenciasReales(im.ahorroCo2KgUso);
        return { id: "dato", tipo: "dato", estimado: true,
          texto: "Dato de hoy: mover 1 kWh de la hora más sucia a la más limpia evita ≈ " + Math.round(im.ahorroCo2KgUso * 1000) + " g de CO₂, que " + eq.frase + "." };
      }
      if (im && im.ahorroEurUso > 0) {
        return { id: "dato-precio", tipo: "dato", estimado: false,
          texto: "Dato de hoy: mover 1 kWh de la franja más cara a la más barata ahorra ≈ " + fmt(im.ahorroEurUso * 100, 1) + " c€." };
      }
      return null;
    } catch (e) { return null; }
  }

  const api = { SUPUESTOS, APARATOS, TIPOS_ENERGIA, FUENTE_RENOVABLES, intensidadCO2, renovablesDesdeMeteo, indicesDesdeMeteo,
    cargarRenovables, calcularOpciones, comparativa, equivalencias, escalarComunidad,
    formato, recomendarConPeso, registrarUso, habitoDe, sugerirPorHabito, nivelesFuncionamiento, textoRetraso,
    parsearMixREE, cargarMixReal, nivelRenovable, avisoExplicativo, resumenMensual, tarjetaCompartir, panelBarrio, modoCole,
    EQUIVALENCIAS_REALES, construirVentana, referenciasVentana, compararFranja, textoDiferencia, equivalenciasReales, fraseCoche, fraseArbol, impactoPotencial, mensajeContextual, miles, pctTxt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.EcoSost = api;
})(typeof window !== "undefined" ? window : null);
