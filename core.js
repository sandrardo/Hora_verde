// EcoTech Grupo 2 - logica pura y portable (navegador: window.EcoCore; Node: module.exports).
// Sin dependencias ni acceso al DOM. Precios en EUR/MWh; 1 EUR/MWh = 0,1 c€/kWh.
(function (root) {
  "use strict";

  const pad = (n) => String(n).padStart(2, "0");
  const media = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const hh = (x) => pad(x % 24) + ":00";

  // EUR/MWh -> "17,9 c€/kWh"
  function formatCent(v) {
    return (v / 10).toFixed(1).replace(".", ",") + " c€/kWh";
  }
  // Solo el numero ("17,9")
  function numCent(v) {
    return (v / 10).toFixed(1).replace(".", ",");
  }

  // Fecha local YYYY-MM-DD con desplazamiento en dias.
  function fechaISO(offset, ahora) {
    const d = ahora ? new Date(ahora.getTime()) : new Date();
    d.setDate(d.getDate() + (offset || 0));
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  // Terciles: 'g' (barata) <= tercil bajo, 'r' (cara) >= tercil alto, 'm' el resto.
  function niveles(vals) {
    const o = [...vals].sort((a, b) => a - b);
    const bajo = o[Math.floor(vals.length / 3)];
    const alto = o[Math.floor((vals.length * 2) / 3)];
    return vals.map((v) => (v <= bajo ? "g" : v >= alto ? "r" : "m"));
  }
  const NOMBRE_NIVEL = { g: "Barata", m: "Media", r: "Cara" };

  // Indice de inicio de la ventana de n horas consecutivas con menor suma, desde "desde".
  // Si no cabe ninguna desde ahi, busca en todo el dia.
  function mejorVentana(vals, n, desde) {
    desde = desde || 0;
    let best = -1, bestSum = Infinity;
    for (let i = desde; i + n <= vals.length; i++) {
      let s = 0;
      for (let k = 0; k < n; k++) s += vals[i + k];
      if (s < bestSum) { bestSum = s; best = i; }
    }
    return best === -1 && desde > 0 ? mejorVentana(vals, n, 0) : best;
  }

  // Mejor franja de n horas con inicio posterior a la hora actual (resto de hoy + manana si esta publicado).
  // incluirAhora=true admite empezar en la hora actual.
  // Devuelve {dia:'hoy'|'mañana', inicio, fin, precio (EUR/MWh medio), ahorroPct} o null.
  function mejorFranjaDesdeAhora(hoy, manana, ahora, n, incluirAhora) {
    n = n || 2;
    const cand = [];
    const ini = incluirAhora ? ahora : ahora + 1;
    const m = (arr, i) => media(arr.slice(i, i + n));
    for (let i = Math.max(0, ini); i + n <= 24; i++) cand.push({ dia: "hoy", inicio: i, precio: m(hoy, i) });
    if (manana && manana.length === 24) {
      for (let i = 0; i + n <= 24; i++) cand.push({ dia: "mañana", inicio: i, precio: m(manana, i) });
    }
    if (!cand.length) return null;
    const b = cand.reduce((x, y) => (y.precio < x.precio ? y : x));
    const ref = hoy[Math.min(Math.max(ahora, 0), 23)];
    return {
      dia: b.dia,
      inicio: b.inicio,
      fin: b.inicio + n,
      precio: b.precio,
      ahorroPct: ref > 0 ? Math.round((1 - b.precio / ref) * 100) : 0,
    };
  }

  // Texto identico al de escritorio. ahora < 0 => se mira un dia entero (mañana).
  function textoMejorFranja(vals, manana, ahora) {
    if (ahora < 0) {
      const w = mejorVentana(vals, 2, 0);
      return "Mejor franja de mañana\n" + hh(w) + " – " + hh(w + 2) + " · " + formatCent(media(vals.slice(w, w + 2)));
    }
    if (niveles(vals)[ahora] === "g") return "✅ Ahora es hora barata\nBuen momento para usarla";
    const b = mejorFranjaDesdeAhora(vals, manana, ahora, 2, false);
    if (!b) return "Hoy ya no quedan franjas baratas.";
    return "Lo mejor: " + b.dia + " " + hh(b.inicio) + " – " + hh(b.fin) + "\n" + formatCent(b.precio) +
      (b.ahorroPct > 0 ? " · " + b.ahorroPct + " % menos" : "");
  }

  // Vista de semana. dias: [{fecha, horas[24]}] ordenados; hoyFecha: 'YYYY-MM-DD'; mananaFecha opcional.
  const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  function nombreDia(fecha, mananaFecha) {
    if (fecha === mananaFecha) return "mañana";
    return DIAS[new Date(fecha + "T12:00:00").getDay()] + " " + fecha.slice(8);
  }
  function vistaSemana(dias, hoyFecha, mananaFecha) {
    dias = (dias || []).filter((d) => d && Array.isArray(d.horas) && d.horas.length === 24);
    if (dias.length < 3) return null;
    const medias = dias.map((d) => media(d.horas));
    const mediaSemana = media(medias);
    const iMin = medias.indexOf(Math.min.apply(null, medias));
    const iMax = medias.indexOf(Math.max.apply(null, medias));
    const iHoy = dias.findIndex((d) => d.fecha === hoyFecha);
    const hoyMedia = iHoy >= 0 ? medias[iHoy] : medias[medias.length - 1];
    const hoyVsMediaPct = Math.round(((hoyMedia - mediaSemana) / mediaSemana) * 100);
    const porHora = Array.from({ length: 24 }, (_, h) => media(dias.map((d) => d.horas[h])));
    const orden = porHora.map((v, h) => ({ v, h }));
    const topHoras = orden.slice().sort((a, b) => a.v - b.v).slice(0, 3);
    const caras = orden.slice().sort((a, b) => b.v - a.v).slice(0, 3);
    const maxM = Math.max.apply(null, medias), minM = Math.min.apply(null, medias);
    const t1 = minM + (maxM - minM) / 3, t2 = minM + (2 * (maxM - minM)) / 3;
    const todos = dias.reduce((a, d) => a.concat(d.horas), []).sort((a, b) => a - b);
    const q1 = todos[Math.floor(todos.length / 3)], q2 = todos[Math.floor((todos.length * 2) / 3)];
    return {
      dias: dias.map((d, i) => ({
        fecha: d.fecha,
        nombre: nombreDia(d.fecha, mananaFecha),
        media: medias[i],
        nivel: medias[i] <= t1 ? "g" : medias[i] <= t2 ? "m" : "r",
        esHoy: d.fecha === hoyFecha,
        horas: d.horas,
        niveles: d.horas.map((v) => (v <= q1 ? "g" : v <= q2 ? "m" : "r")),
      })),
      mediaSemana,
      diaMasBarato: dias[iMin].fecha,
      diaMasCaro: dias[iMax].fecha,
      nombreMasBarato: nombreDia(dias[iMin].fecha, mananaFecha),
      nombreMasCaro: nombreDia(dias[iMax].fecha, mananaFecha),
      hoyMedia,
      hoyVsMediaPct,
      mediaPorHora: porHora,
      topHoras,
      carasHoras: caras,
      resumen: "Esta semana la luz ha sido más barata sobre las " + topHoras.map((x) => hh(x.h)).join(", ") +
        " y más cara hacia las " + caras.map((x) => hh(x.h)).join(", ") + ". Hoy está " + Math.abs(hoyVsMediaPct) + " % " +
        (hoyVsMediaPct > 0 ? "por encima" : "por debajo") + " de la media.",
    };
  }

  // Mensaje diario (mismo texto que la web de escritorio).
  function mensajeDiario(vals) {
    const w = mejorVentana(vals, 2, 0);
    const niv = niveles(vals);
    const caras = niv.map((n, h) => (n === "r" ? h : -1)).filter((h) => h >= 0);
    const evitar = caras.length ? "Evita, si puedes, " + caras.length + " horas caras (sobre todo " + hh(caras[0]) + ")." : "";
    return "☀️ Buenos días. Hoy la luz es más barata de " + hh(w) + " a " + hh(w + 2) + ".\n" +
      "Buen momento para la lavadora o el lavavajillas.\n" + evitar;
  }

  // Puntuacion comunitaria: 50 % verdes, 30 % mejora, 20 % constancia.
  function puntos(c) {
    return Math.round(c.verdes * 0.5 + c.mejora * 0.3 + c.constancia * 0.2);
  }

  // Normaliza datos de window.PRECIOS (o null) a {hoy, manana, dias, edad, actualizadoREE, sincronizado}.
  function desdePrecios(P, ahora) {
    try {
      if (!P || !Array.isArray(P.dias)) return null;
      const f0 = fechaISO(0, ahora), f1 = fechaISO(1, ahora);
      const h = P.dias.find((d) => d.fecha === f0);
      if (!h || !Array.isArray(h.horas) || h.horas.length !== 24) return null;
      const m = P.dias.find((d) => d.fecha === f1);
      const t = Date.parse(P.sincronizado);
      return {
        hoy: h.horas,
        manana: m && m.horas.length === 24 ? m.horas : null,
        dias: P.dias.filter((d) => d.horas && d.horas.length === 24).map((d) => ({ fecha: d.fecha, horas: d.horas })),
        actualizadoREE: P.actualizadoREE || null,
        sincronizado: P.sincronizado || null,
        edad: isNaN(t) ? Infinity : (ahora ? ahora.getTime() : Date.now()) - t,
      };
    } catch (e) { return null; }
  }

  const api = { pad, media, formatCent, numCent, fechaISO, niveles, NOMBRE_NIVEL, mejorVentana, mejorFranjaDesdeAhora,
    textoMejorFranja, vistaSemana, nombreDia, mensajeDiario, puntos, desdePrecios };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.EcoCore = api;
})(typeof window !== "undefined" ? window : null);
