// Hora Verde - version movil (PWA). Usa window.EcoCore (core.js), window.EcoSost (sostenibilidad.js) y, si existe, window.PRECIOS (data/precios.js).
// T16 (S21): graficas SVG con eje propio, proximas 12 h, comparador de 3 referencias, equivalencias reales, impacto automatico.
// T18 (S22): dos modos de visualizacion en Inicio y Verde: Simple (linea de tiempo por niveles + frases, por defecto) y Detalle (graficas y tablas).
// T21 (S25): Comparar = dos franjas enfrentadas (A | B), por kWh o por uso de un aparato.
// T22 (S27): sin ranking de casas. "Mi huella": usos marcados a mano ("Lo he puesto en hora verde"), ahorro estimado, reto semanal, racha e insignias.
// T23 (S29): sin recordatorios en la app (el aviso diario sera un bot de Telegram); tarjeta de Telegram y tarjeta "¿Sabías que…?" en Inicio.
// Preferencia unica en localStorage ("eco-modo").
(function () {
  "use strict";
  // Enlace al bot o canal de Telegram (https://t.me/...). Mientras este vacio, la tarjeta muestra "Próximamente".
  const TELEGRAM_URL = "";
  const C = window.EcoCore;
  const $ = (id) => document.getElementById(id);
  if (!C) { const s = $("sync-linea"); if (s) s.textContent = "No se pudo cargar core.js."; return; }
  const { pad, niveles, NOMBRE_NIVEL } = C;
  const SO = window.EcoSost || null;
  const hh = (x) => pad(((x % 24) + 24) % 24) + ":00";
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const API = "https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real";
  const MAX_EDAD = 3 * 3600e3;
  const SEIS_H = 6 * 3600e3;
  const VISTAS = ["inicio", "comparar", "verde", "huella"];
  const ALIAS = { hoy: "inicio", calculadora: "comparar", semana: "inicio", aparatos: "comparar", comunidad: "huella", avisos: "inicio" }; // hashes de versiones anteriores
  const fmtN = (x, d) => Number(x).toFixed(d).replace(".", ",");
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const EST = '<span class="est">Estimado</span>';
  const NOCO2 = "CO₂ no disponible";
  const miles = (x) => (SO ? SO.miles(x) : String(Math.round(x)));
  const DSEM = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

  // ---------- almacenamiento seguro ----------
  const store = {
    get(k, def) { try { const v = localStorage.getItem(k); return v === null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };
  const sesion = {
    get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* sin sessionStorage */ } },
  };

  // ---------- estado ----------
  const S = { datos: null, offline: false, origen: null, vista: "inicio", ren: null, renEstado: "cargando", mp: {}, mr: {}, msg: null, msgDecidido: false, msgCerrado: false };
  const M = { modo: store.get("eco-modo", "simple") === "detalle" ? "detalle" : "simple" }; // modo de visualizacion (global)
  const simple = () => M.modo === "simple";
  const ahora = () => new Date().getHours();

  // ---------- movimiento (T20 / S24) ----------
  // Solo transform y opacity. Con prefers-reduced-motion: reduce no hay animaciones (solo un fundido corto al cambiar de pestaña).
  const mq = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  const sinMov = () => !!(mq && mq.matches);
  const fmtCnt = (v, d) => (d > 0 ? fmtN(v, d) : Math.round(v) >= 1000 ? miles(v) : String(Math.round(v)));
  const nCnt = (v, d) => `<span class="cnt" data-v="${v}" data-d="${d}">${fmtCnt(v, d)}</span>`;
  // Primer numero de un texto ("2,6 km", "2.375 viajes") convertido en contador; el resto del texto queda igual.
  const ctTxt = (t) => esc(t).replace(/^(\d{1,3}(?:\.\d{3})+|\d+)(,\d+)?/, (m, a, b) => nCnt(parseFloat(a.replace(/\./g, "") + (b ? "." + b.slice(1) : "")), b ? b.length - 1 : 0));
  const CNT = {}; // clave -> ultimo valor mostrado (para contar desde el valor anterior)
  function animar(el, a, b, d) {
    if (el._r && el._to === b) return;
    cancelAnimationFrame(el._r); el._r = 0; el._to = b;
    const fin = fmtCnt(b, d);
    if (a === b || sinMov() || !el.offsetParent) { el.textContent = fin; return; }
    const t0 = performance.now(), ms = 650;
    el.textContent = fmtCnt(a, d);
    const paso = (t) => {
      const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3);
      el.textContent = p < 1 ? fmtCnt(a + (b - a) * e, d) : fin;
      el._r = p < 1 ? requestAnimationFrame(paso) : 0;
    };
    el._r = requestAnimationFrame(paso);
  }
  // Cuenta los .cnt de un bloque: desde el valor anterior (o desde 0 la primera vez / al abrir la pestaña).
  function contar(root, cero, tag) {
    if (!root) return;
    root.querySelectorAll(".cnt").forEach((el, i) => {
      const v = Number(el.dataset.v), k = root.id + (tag || "") + i;
      const ant = cero || !(k in CNT) ? 0 : CNT[k];
      CNT[k] = v;
      animar(el, ant, v, Number(el.dataset.d));
    });
  }
  function celebrar(btn) {
    try { if (navigator.vibrate) navigator.vibrate(15); } catch (e) { /* sin vibracion */ }
    if (!btn || sinMov()) return;
    const r = btn.getBoundingClientRect(), d = document.createElement("div");
    d.className = "fiesta"; d.setAttribute("aria-hidden", "true");
    d.style.left = (r.left + r.width / 2) + "px"; d.style.top = (r.top + r.height / 2) + "px";
    let h = '<svg class="fi-check" viewBox="0 0 48 48"><circle class="fi-c" cx="24" cy="24" r="21"/><path class="fi-v" pathLength="1" d="M14 25l7 7 13-15"/></svg>';
    for (let i = 0; i < 8; i++) h += `<i class="chispa" style="--a:${i * 45 + 22}deg;--d:${i % 2 ? 50 : 66}px"></i>`;
    d.innerHTML = h;
    document.body.appendChild(d);
    setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 1100);
  }

  // Cielo vivo: gradiente segun la hora real, sol o luna sobre un arco y estrellas de noche.
  const hexA = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const CIELO = [[0, "#0a1230", "#1b2d57"], [5, "#0e1a3d", "#243a6b"], [6.2, "#3d4a8a", "#f0a07a"], [7.5, "#7fa8dc", "#fbd9a8"], [9.5, "#8fcaf0", "#e4f4fb"],
    [13, "#7cc2f2", "#dff2fc"], [16.5, "#8cc3ec", "#f6e7c4"], [18.3, "#5d6fb0", "#f9b85a"], [19.5, "#3a3f84", "#f28d49"], [21, "#1d2652", "#6b4a73"],
    [22.5, "#0e1838", "#1f3159"], [24, "#0a1230", "#1b2d57"]].map(([h, a, b]) => [h, hexA(a), hexA(b)]);
  function cieloEn(h) {
    let i = 0;
    while (i < CIELO.length - 2 && h >= CIELO[i + 1][0]) i++;
    const A = CIELO[i], B = CIELO[i + 1], t = (h - A[0]) / (B[0] - A[0]);
    const m = (x, y) => "rgb(" + x.map((v, k) => Math.round(v + (y[k] - v) * t)).join(",") + ")";
    return [m(A[1], B[1]), m(A[2], B[2])];
  }
  const HERO = { W: 0, vis: false, raf: 0, p: 0 };
  function orbe(t) {
    const W = HERO.W, u = 1 - t, x = u * u * 16 + 2 * u * t * (W / 2) + t * t * (W - 16), y = u * u * 56 + 2 * u * t * -28 + t * t * 56;
    $("cielo-orbe").setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  }
  function subir(t1) {
    const t0 = performance.now();
    const paso = (n) => {
      const p = Math.min(1, (n - t0) / 1300), e = 1 - Math.pow(1 - p, 3);
      orbe(t1 * e);
      HERO.raf = p < 1 ? requestAnimationFrame(paso) : 0;
    };
    HERO.raf = requestAnimationFrame(paso);
  }
  function estrellas(on, W) {
    const g = $("cielo-est");
    if (!on) { if (g.firstChild) g.textContent = ""; g._w = 0; return; }
    if (g._w === W) return;
    g._w = W;
    let s = "";
    for (let i = 0; i < 16; i++) s += `<circle class="estr" cx="${(((i * 97 + 23) % 100) / 100 * (W - 24) + 12).toFixed(1)}" cy="${(((i * 53 + 11) % 100) / 100 * 42 + 8).toFixed(1)}" r="${i % 3 ? 1 : 1.6}" style="animation-delay:${(i % 5) * 0.5}s"/>`;
    g.innerHTML = s;
  }
  function cielo() {
    const hero = $("hero");
    if (!hero) return;
    const d = new Date(), h = d.getHours() + d.getMinutes() / 60, [c1, c2] = cieloEn(h);
    hero.style.setProperty("--c1", c1); hero.style.setProperty("--c2", c2);
    const noche = h < 5.5 || h >= 22;
    hero.dataset.cielo = noche ? "noche" : h < 8 ? "alba" : h < 17 ? "dia" : "ocaso";
    const W = Math.round(hero.clientWidth);
    if (W < 120) return;
    HERO.W = W;
    $("hero-cielo").setAttribute("viewBox", `0 0 ${W} 80`);
    $("cielo-arco").setAttribute("d", `M16 56Q${W / 2} -28 ${W - 16} 56`);
    const sol = h >= 6.5 && h < 19.5;
    const t = Math.max(0, Math.min(1, sol ? (h - 6.5) / 13 : ((h - 19.5 + 24) % 24) / 11));
    $("cielo-orbe").setAttribute("class", sol ? "sol" : "luna");
    estrellas(noche, W);
    if (HERO.raf) return;
    if (!HERO.vis) { HERO.vis = true; if (sinMov()) orbe(t); else { orbe(0); subir(t); } } else orbe(t);
  }
  function heroNivel(n, valor) {
    const hero = $("hero");
    ["g", "m", "r"].forEach((k) => hero.classList.toggle("lux-" + k, k === n));
    if (valor === null) { HERO.p = 0; return; }
    animar($("ahora-precio"), HERO.p, valor, 1);
    HERO.p = valor;
  }

  function toast(msg, acc) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.toggle("con-acc", !!acc);
    if (acc) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "toast-btn"; b.textContent = acc.txt;
      b.onclick = () => { acc.fn(); };
      t.appendChild(b);
    }
    clearTimeout(toast.t); clearTimeout(toast.h);
    t.hidden = false; void t.offsetWidth; t.classList.add("ve");
    toast.t = setTimeout(() => {
      t.classList.remove("ve");
      toast.h = setTimeout(() => { t.hidden = true; }, sinMov() ? 0 : 320);
    }, acc ? 6000 : 4500);
  }

  // ---------- datos ----------
  function hhmmMadrid(iso) {
    const d = new Date(iso);
    return isNaN(d) ? "--:--" : d.toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" });
  }
  const hhmmREE = (iso) => (iso && String(iso).length >= 16 ? String(iso).slice(11, 16) : "--:--");

  function locales() {
    const a = C.desdePrecios(window.PRECIOS);
    if (a) return a;
    return C.desdePrecios(store.get("eco-ultimo", null)); // ultimo dato bueno (offline sin PRECIOS)
  }

  async function traerLive() {
    const a = C.fechaISO(-6), b = C.fechaISO(1);
    const res = await fetch(`${API}?start_date=${a}T00:00&end_date=${b}T23:59&time_trunc=hour`);
    if (!res.ok) throw new Error("HTTP " + res.status);
    if (res.headers.get("x-eco-cache")) throw new Error("respuesta de cache (sin conexion)");
    const j = await res.json();
    const pvpc = (j.included || []).find((x) => x.type === "PVPC") || (j.included || [])[0];
    if (!pvpc) throw new Error("sin PVPC");
    const por = {};
    pvpc.attributes.values.forEach((v) => {
      const d = v.datetime.slice(0, 10), h = Number(v.datetime.slice(11, 13));
      (por[d] = por[d] || [])[h] = v.value;
    });
    const dias = Object.keys(por).sort()
      .filter((d) => por[d].length === 24 && por[d].every((x) => typeof x === "number"))
      .map((d) => ({ fecha: d, horas: por[d] }));
    const P = { dias, actualizadoREE: pvpc.attributes["last-update"] || null, sincronizado: new Date().toISOString() };
    const n = C.desdePrecios(P);
    if (!n) throw new Error("sin datos de hoy");
    store.set("eco-ultimo", P);
    return n;
  }

  // Gana el mas completo (con mañana) y, a igualdad, el last-update mas reciente (empate: lo sincronizado).
  function elegir(local, live) {
    if (!live) return local;
    if (!local) return live;
    if (local.edad >= MAX_EDAD) return live;
    const dp = local.manana ? 1 : 0, dl = live.manana ? 1 : 0;
    if (dp !== dl) return dp > dl ? local : live;
    return (Date.parse(local.actualizadoREE) || 0) >= (Date.parse(live.actualizadoREE) || 0) ? local : live;
  }

  async function actualizar() {
    const loc = locales();
    if (loc && !S.datos) { S.datos = loc; S.origen = "sincronizado"; render(); }
    let live = null;
    try { live = await traerLive(); S.offline = false; } catch (e) { S.offline = true; }
    if (live || !(S.datos && S.origen === "directo")) {
      const gana = elegir(loc, live);
      if (gana) { S.datos = gana; S.origen = gana === live ? "directo" : "sincronizado"; }
    }
    render();
  }

  async function cargarRen() {
    if (!SO) { S.renEstado = "no"; render(); return; }
    try {
      const r = await SO.cargarRenovables();
      S.ren = r && (r.hoy || r.manana || r.ayer) ? r : null;
    } catch (e) { S.ren = null; }
    S.renEstado = S.ren ? "ok" : "no";
    render();
  }

  // mapas fecha -> [24] de precios y de % renovable (estimado)
  function prepararMapas() {
    const mp = {}, mr = {};
    if (S.datos) S.datos.dias.forEach((d) => { mp[d.fecha] = d.horas; });
    if (S.ren) {
      if (S.ren.ayer) mr[C.fechaISO(-1)] = S.ren.ayer;
      if (S.ren.hoy) mr[C.fechaISO(0)] = S.ren.hoy;
      if (S.ren.manana) mr[C.fechaISO(1)] = S.ren.manana;
    }
    S.mp = mp; S.mr = mr;
  }
  const ventana = (desde, hasta, hora, fecha) => SO.construirVentana({ precios: S.mp, ren: S.mr, fecha: fecha || C.fechaISO(0), hora: hora === undefined ? ahora() : hora, desde, hasta });
  const aPts = (entradas) => entradas.map((e) => ({ fecha: e.fecha, h: e.h, off: e.off, precio: e.precio, c: e.precio / 10, ren: e.ren, g: e.ren === null ? null : SO.intensidadCO2(e.ren) }));
  function nombreDia(f) {
    if (f === C.fechaISO(0)) return "hoy";
    if (f === C.fechaISO(1)) return "mañana";
    if (f === C.fechaISO(-1)) return "ayer";
    return f.slice(8) + "/" + f.slice(5, 7);
  }

  // Ventana hacia delante (n horas). Si quedan menos de 6 horas (mañana sin publicar a ultima hora), se muestra hoy completo
  // con las horas pasadas atenuadas, para que la grafica siga siendo legible.
  function adelante(n, soloConCo2) {
    let pts = aPts(ventana(0, n - 1).entradas);
    if (soloConCo2) { const k = pts.findIndex((p) => p.g === null); if (k >= 0) pts = pts.slice(0, k); }
    if (pts.length >= 6) return { pts, now: 0, dim: 0, base: 0, parcial: false };
    const hoy = aPts(ventana(0, 23, 0).entradas);
    const ok = hoy.length === 24 && (!soloConCo2 || hoy.every((p) => p.g !== null));
    return ok ? { pts: hoy, now: ahora(), dim: ahora(), base: ahora(), parcial: true } : { pts, now: 0, dim: 0, base: 0, parcial: false };
  }

  // ---------- graficas SVG ----------
  const GR = {}; // id -> {o, cur}
  const GEO = { H: 190, L: 32, R: 10, T: 30, B: 40 };
  function geom(id) {
    const W = Math.round($(id).clientWidth), g = GEO, N = GR[id].o.pts.length;
    const pw = W - g.L - g.R, ph = g.H - g.T - g.B;
    return { W, N, pw, ph, cw: pw / N, L: g.L, T: g.T, H: g.H, R: g.R, B: g.B };
  }

  // Curva monotona (sin sobreoscilaciones) por tramos continuos
  function curva(p) {
    const n = p.length;
    if (!n) return "";
    const f = (v) => v.toFixed(1);
    if (n === 1) return "M" + f(p[0][0]) + " " + f(p[0][1]);
    const dx = [], m = [], t = new Array(n);
    for (let i = 0; i < n - 1; i++) { dx[i] = p[i + 1][0] - p[i][0]; m[i] = (p[i + 1][1] - p[i][1]) / dx[i]; }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
      if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
    }
    let d = "M" + f(p[0][0]) + " " + f(p[0][1]);
    for (let i = 0; i < n - 1; i++) {
      d += "C" + f(p[i][0] + dx[i] / 3) + " " + f(p[i][1] + (t[i] * dx[i]) / 3) + " " + f(p[i + 1][0] - dx[i] / 3) + " " + f(p[i + 1][1] - (t[i + 1] * dx[i]) / 3) + " " + f(p[i + 1][0]) + " " + f(p[i + 1][1]);
    }
    return d;
  }

  function dibujar(id) {
    const g = GR[id], el = $(id);
    if (!g || !g.o || !el) return;
    const o = g.o, W = Math.round(el.clientWidth);
    if (W < 120) return;
    const pts = o.pts, N = pts.length;
    if (N < 2) { el.innerHTML = ""; return; }
    const m = geom(id), { L, T, H, pw, ph, cw, R } = m;
    const ys = pts.map(o.y);
    const fin = ys.filter((v) => v !== null);
    if (!fin.length) { el.innerHTML = ""; return; }
    let lo = Math.min(...fin), hi = Math.max(...fin);
    if (hi - lo < 1e-6) { lo -= 1; hi += 1; }
    const pad8 = (hi - lo) * 0.12, yl = lo - pad8, yh = hi + pad8;
    const X = (i) => L + (i + 0.5) * cw, Y = (v) => T + ph * (1 - (v - yl) / (yh - yl));
    const col = o.color === "co2" ? "#a67c2e" : "#1a5738";
    const gid = "ga-" + id;
    const anim = !sinMov() && o.reinicia !== undefined && g.animK !== o.reinicia; // la curva se dibuja sola la primera vez de cada ventana
    if (anim) g.animK = o.reinicia;
    g.w = W;
    const f1 = (v) => v.toFixed(1);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true" focusable="false">`;
    s += `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".22"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>`;
    // rejilla + etiquetas del eje Y
    for (const v of [lo, (lo + hi) / 2, hi]) {
      s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${f1(Y(v))}" y2="${f1(Y(v))}"/><text class="eje-t" x="${L - 6}" y="${f1(Y(v) + 3.5)}" text-anchor="end">${esc(o.fmtY(v))}</text>`;
    }
    // separadores de dia y nombres de dia (eje propio)
    let ini = 0;
    for (let i = 1; i <= N; i++) {
      if (i === N || pts[i].fecha !== pts[ini].fecha) {
        if (i < N) s += `<line x1="${f1(L + i * cw)}" x2="${f1(L + i * cw)}" y1="${T}" y2="${T + ph + 14}" stroke="#b9c4bc" stroke-dasharray="2 3"/>`;
        if ((i - ini) * cw >= 36) s += `<text class="eje-d" x="${f1(L + ((ini + i) / 2) * cw)}" y="${T + ph + 33}" text-anchor="middle">${esc(nombreDia(pts[ini].fecha).toUpperCase())}</text>`;
        ini = i;
      }
    }
    // marcas y etiquetas de hora
    for (let i = 0; i < N; i++) {
      const lab = pts[i].h % o.step === 0;
      s += `<line x1="${f1(X(i))}" x2="${f1(X(i))}" y1="${T + ph}" y2="${T + ph + (lab ? 5 : 3)}" stroke="${lab ? "#7d8b83" : "#c3ccc6"}"/>`;
      if (lab) s += `<text class="eje-t" x="${f1(X(i))}" y="${T + ph + 17}" text-anchor="middle">${pad(pts[i].h)}h</text>`;
    }
    // mejor franja
    if (o.banda) {
      const b = o.banda, x0 = L + b.a * cw, x1 = L + b.b * cw;
      s += `<rect x="${f1(x0)}" y="${T}" width="${f1(x1 - x0)}" height="${ph}" fill="#1a5738" fill-opacity=".10"/><line x1="${f1(x0)}" x2="${f1(x1)}" y1="${T}" y2="${T}" stroke="#1a5738" stroke-width="2"/>`;
      const tw = b.label.length * 5.9, tx = Math.max(L, Math.min(W - R - tw, (x0 + x1) / 2 - tw / 2));
      s += `<text class="lbl-banda" x="${f1(tx)}" y="11">${esc(b.label)}</text>`;
    }
    // seleccion
    if (o.sel) {
      const x0 = L + o.sel.a * cw, x1 = L + o.sel.b * cw;
      s += `<rect x="${f1(x0)}" y="${T}" width="${f1(x1 - x0)}" height="${ph}" fill="#a67c2e" fill-opacity=".17"/>`;
      if (o.sel.label) {
        const tw = o.sel.label.length * 5.9, tx = Math.max(L, Math.min(W - R - tw, (x0 + x1) / 2 - tw / 2));
        s += `<text class="lbl-banda" fill="#6b4f12" style="fill:#6b4f12" x="${f1(tx)}" y="11">${esc(o.sel.label)}</text>`;
      }
    }
    // area + linea (tramos continuos)
    let seg = [];
    const tramos = [];
    ys.forEach((v, i) => { if (v === null) { if (seg.length) tramos.push(seg); seg = []; } else seg.push([X(i), Y(v)]); });
    if (seg.length) tramos.push(seg);
    for (const t of tramos) {
      if (t.length > 1) s += `<path${anim ? ' class="area-in"' : ""} d="${curva(t)}L${f1(t[t.length - 1][0])} ${T + ph}L${f1(t[0][0])} ${T + ph}Z" fill="url(#${gid})"/>`;
      s += `<path${anim ? ' class="trazo" pathLength="1"' : ""} d="${curva(t)}" fill="none" stroke="${col}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    if (o.dim > 0) s += `<rect x="${L}" y="${T - 2}" width="${f1(o.dim * cw)}" height="${ph + 2}" fill="#fff" fill-opacity=".62"/>`;
    // ahora y horizonte
    if (o.now >= 0 && o.now < N) {
      const x = X(o.now), izq = x < W / 2;
      s += `<line x1="${f1(x)}" x2="${f1(x)}" y1="${T - 8}" y2="${T + ph}" stroke="#12261b" stroke-width="1.3"/><path d="M${f1(x - 3.5)} ${T - 12}h7l-3.5 5z" fill="#12261b"/>` +
        `<text class="lbl-now" x="${f1(x + (izq ? 6 : -6))}" y="${T - 9}" text-anchor="${izq ? "start" : "end"}">ahora</text>`;
    }
    if (o.horizonte > 0 && o.horizonte < N) {
      const x = L + o.horizonte * cw;
      s += `<line x1="${f1(x)}" x2="${f1(x)}" y1="${T}" y2="${T + ph}" stroke="#12261b" stroke-opacity=".45" stroke-dasharray="1 3"/><text class="lbl-now" x="${f1(x)}" y="${T - 9}" text-anchor="middle" fill-opacity=".7">+12 h</text>`;
    }
    // cursor de lectura
    if (g.cur !== null && g.cur >= 0 && g.cur < N) {
      const x = X(g.cur);
      if (g.cur !== o.now) s += `<line x1="${f1(x)}" x2="${f1(x)}" y1="${T}" y2="${T + ph}" stroke="#12261b" stroke-opacity=".5"/>`;
      if (ys[g.cur] !== null) s += `<circle cx="${f1(x)}" cy="${f1(Y(ys[g.cur]))}" r="4.5" fill="#fff" stroke="#12261b" stroke-width="2"/>`;
    }
    // asas de la seleccion
    if (o.sel) {
      const xs = [[L + o.sel.a * cw, 0.34], [L + o.sel.b * cw, 0.66]];
      for (const [x, k] of xs) {
        s += `<line x1="${f1(x)}" x2="${f1(x)}" y1="${T}" y2="${T + ph}" stroke="#a67c2e" stroke-width="2"/>`;
        s += `<rect class="asa" x="${f1(x - 22)}" y="${T - 4}" width="44" height="${ph + 8}" fill="transparent"/>`;
        const cy = T + ph * k;
        s += `<circle cx="${f1(x)}" cy="${f1(cy)}" r="10" fill="#fff" stroke="#a67c2e" stroke-width="2"/><path d="M${f1(x - 2.5)} ${f1(cy - 4)}v8M${f1(x + 2.5)} ${f1(cy - 4)}v8" stroke="#a67c2e" stroke-width="1.5" stroke-linecap="round"/>`;
      }
    }
    el.innerHTML = s + "</svg>";
    if (o.lectura && $(o.lectura)) $(o.lectura).innerHTML = g.cur !== null && pts[g.cur] ? o.texto(pts[g.cur]) : o.vacio || "";
  }

  function pintarGraf(id, o) {
    const g = GR[id] = GR[id] || { cur: null };
    const ant = g.o;
    g.o = o;
    if (o.cur !== undefined && (!ant || ant.reinicia !== o.reinicia)) g.cur = o.cur;
    if (g.cur !== null && g.cur >= o.pts.length) g.cur = null;
    dibujar(id);
  }

  function conectarGraf(id) {
    const el = $(id);
    let modo = null, ini = null;
    const idxDe = (x, m) => Math.max(0, Math.min(m.N - 1, Math.floor((x - m.L) / m.cw)));
    const leer = (x) => {
      const g = GR[id], m = geom(id), i = idxDe(x, m);
      if (g.cur !== i) { g.cur = i; dibujar(id); }
    };
    const X = (e) => e.clientX - el.getBoundingClientRect().left;
    el.addEventListener("pointerdown", (e) => {
      const g = GR[id];
      if (!g || !g.o || g.o.pts.length < 2 || el.clientWidth < 120) return;
      const o = g.o, m = geom(id), x = X(e);
      modo = "leer";
      if (o.sel && o.onSel) {
        const xa = m.L + o.sel.a * m.cw, xb = m.L + o.sel.b * m.cw, da = Math.abs(x - xa), db = Math.abs(x - xb);
        if (Math.min(da, db) <= Math.max(10, Math.min(24, (xb - xa) / 3))) modo = da < db || (da === db && x < xa) ? "a" : "b";
        else if (x > xa && x < xb) modo = "mover";
      }
      ini = { x, a: o.sel ? o.sel.a : 0, b: o.sel ? o.sel.b : 0, mov: false };
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* sin captura */ }
      if (modo === "leer") leer(x);
    });
    el.addEventListener("pointermove", (e) => {
      const g = GR[id];
      if (!g || !g.o || el.clientWidth < 120) return;
      const x = X(e), m = geom(id), o = g.o;
      if (!modo) { if (e.pointerType === "mouse" && !e.buttons) leer(x); return; }
      if (Math.abs(x - ini.x) > 5) ini.mov = true;
      if (modo === "leer") { leer(x); return; }
      const frontera = Math.max(0, Math.min(m.N, Math.round((x - m.L) / m.cw)));
      if (modo === "a") o.onSel(frontera, ini.b);
      else if (modo === "b") o.onSel(ini.a, frontera);
      else {
        const len = ini.b - ini.a, d = Math.round((x - ini.x) / m.cw), a = Math.max(0, Math.min(m.N - len, ini.a + d));
        o.onSel(a, a + len);
      }
    });
    const fin = (e) => {
      const g = GR[id];
      if (modo === "leer" && g && g.o && g.o.onToca && ini && !ini.mov && e.type === "pointerup") g.o.onToca(idxDe(X(e), geom(id)));
      modo = null; ini = null;
    };
    el.addEventListener("pointerup", fin);
    el.addEventListener("pointercancel", fin);
    el.addEventListener("keydown", (e) => {
      const g = GR[id];
      if (!g || !g.o) return;
      const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      if (!d) return;
      e.preventDefault();
      const N = g.o.pts.length;
      g.cur = Math.max(0, Math.min(N - 1, (g.cur === null ? (g.o.now >= 0 ? g.o.now : 0) : g.cur) + d));
      dibujar(id);
    });
    if (window.ResizeObserver) new ResizeObserver(() => { const g = GR[id]; if (g && g.w === Math.round(el.clientWidth)) return; dibujar(id); }).observe(el);
  }

  const fmtY = (dec) => (v) => fmtN(v, dec);
  const yPrecio = (pts) => { const v = pts.map((p) => p.c); return Math.max(...v) - Math.min(...v) < 6 ? 1 : 0; };
  const rango = (pts, a, b) => {
    const fin = b < pts.length ? pts[b].h : (pts[pts.length - 1].h + 1) % 24;
    const dia = pts[a].fecha === C.fechaISO(0) ? "" : nombreDia(pts[a].fecha) + " ";
    return `${dia}${pad(pts[a].h)}–${pad(fin)}h`;
  };
  function textoPunto(p) {
    let t = `<b>${cap(nombreDia(p.fecha))} ${hh(p.h)}</b>${p.off === 0 && p.fecha === C.fechaISO(0) && p.h === ahora() ? " · ahora" : ""} · ${fmtN(p.c, 1)} c€/kWh`;
    t += p.g !== null ? ` · ≈ ${Math.round(p.g)} g CO₂/kWh ${EST}` : ` · ${NOCO2}`;
    return t;
  }

  // ---------- modo simple: linea de tiempo por niveles ----------
  const NV = { g: "Barata", m: "Media", r: "Cara" };
  const TL = {}; // id -> opciones de la tira
  const nivelesPts = (pts) => {
    const memo = {};
    return pts.map((p) => { const a = S.mp[p.fecha]; return a ? (memo[p.fecha] = memo[p.fecha] || niveles(a))[p.h] : "m"; });
  };
  const diaPre = (p) => (p.fecha === C.fechaISO(0) ? "" : nombreDia(p.fecha) + " ");
  const rg = (pts, a, b) => `${pad(pts[a].h)}–${pad((pts[b - 1].h + 1) % 24)} h`;
  const cuando = (pts, a, b) => `${diaPre(pts[a])}de ${hh(pts[a].h)} a ${hh(pts[b - 1].h + 1)}`;
  const hasta = (h) => (h % 24 === 0 ? "medianoche" : "las " + hh(h));
  function tramos(lv, pts) {
    const r = [];
    lv.forEach((n, i) => { const u = r[r.length - 1]; if (u && u.n === n && (!pts || pts[i].fecha === pts[i - 1].fecha)) u.b = i + 1; else r.push({ a: i, b: i + 1, n }); });
    return r;
  }
  function pintarTira(id, o) { TL[id] = o; tira(id); }
  function limpiarTira(id) { TL[id] = null; const el = $(id); if (el) { el.innerHTML = ""; el._k = null; el._dk = null; } }
  // Una celda por hora, con su numero debajo. Horas seguidas del mismo nivel forman un grupo unido; el nombre del nivel va
  // una vez por grupo, encima, solo si cabe. Con celdas estrechas (24 h o 320 px) se rotula una hora de cada dos.
  function tira(id) {
    const el = $(id), o = TL[id];
    if (!el || !o) return;
    const W = Math.round(el.clientWidth);
    if (W < 40) return; // oculta (0 px)
    const N = o.pts.length, cw = W / N, f = (v) => v.toFixed(1), nv = o.nv || NV, runs = tramos(o.lv, o.pts);
    // etiquetas superiores (ahora / franja), en filas para que no se pisen
    const et = [];
    if (o.now !== null && o.now !== undefined) et.push({ c: (o.now + 0.5) * cw, t: "ahora", k: "ahora" });
    if (o.sel) et.push({ c: ((o.sel.a + o.sel.b) / 2) * cw, t: o.sel.label, k: "sel" });
    const filasOcup = [[], [], []];
    let nf = 0;
    const tops = et.map((e) => {
      const w = e.t.length * 6.6 + 18, x = Math.max(0, Math.min(W - w, e.c - w / 2));
      let r = 0;
      while (r < 2 && filasOcup[r].some((q) => x < q.x + q.w + 6 && x + w + 6 > q.x)) r++;
      filasOcup[r].push({ x, w }); nf = Math.max(nf, r + 1);
      return { x, r, e };
    });
    const posEt = (t) => `translate(${f(t.x)}px,${(nf - 1 - t.r) * 22}px)`;
    const etHtml = (t) => `<span class="tl-et ${t.e.k}" style="transform:${posEt(t)}">${esc(t.e.t)}</span>`;
    // nivel, una vez por grupo y solo si cabe
    const nivHtml = runs.map((r) => {
      const w = (r.b - r.a) * cw, t = nv[r.n];
      return w >= t.length * 7.6 + 6 ? `<span class="n-${r.n}" style="left:${f(r.a * cw)}px;width:${f(w)}px">${esc(t)}</span>` : "";
    }).join("");
    // tira de celdas (--d: retraso del relleno escalonado de izquierda a derecha)
    const barHtml = runs.map((r) => {
      const x0 = r.a * cw + (r.a > 0 ? 1 : 0), x1 = r.b * cw - (r.b < N ? 1 : 0);
      let tk = "";
      for (let i = r.a + 1; i < r.b; i++) tk += `<i class="tl-tk" style="left:${f(i * cw - x0)}px"></i>`;
      return `<div class="tl-seg n-${r.n}" style="left:${f(x0)}px;width:${f(x1 - x0)}px;--d:${Math.round((r.a / N) * 420)}ms">${tk}</div>`;
    }).join("");
    const selSt = o.sel ? `transform:translateX(${f(o.sel.a * cw)}px);width:${f((o.sel.b - o.sel.a) * cw)}px` : "";
    const pinHtml = o.now !== null && o.now !== undefined ? `<i class="tl-pin" style="left:${f((o.now + 0.5) * cw)}px"></i>` : "";
    // numero de hora bajo cada celda (o una de cada dos si no caben)
    const todas = cw >= 21, puestas = [];
    const poner = (i) => { const c = Math.max(9, Math.min(W - 9, (i + 0.5) * cw)); if (puestas.every((q) => Math.abs(q.c - c) >= 18)) puestas.push({ i, c }); };
    poner(0);
    for (let i = 1; i < N; i++) if (todas || o.pts[i].h % 2 === 0) poner(i);
    const dentro = (i) => o.sel && i >= o.sel.a && i < o.sel.b;
    const hrsHtml = puestas.map(({ i, c }) => `<span class="${i === o.now ? "ya" : dentro(i) ? "sel" : ""}" style="left:${f(c)}px">${pad(o.pts[i].h)}</span>`).join("");
    // cambio de dia
    const dias = [];
    o.pts.forEach((p, i) => { const u = dias[dias.length - 1]; if (u && u.f === p.fecha) u.b = i + 1; else dias.push({ f: p.fecha, a: i, b: i + 1 }); });
    const diasHtml = dias.length > 1 ? dias.map((d) => { const nm = nombreDia(d.f); return `<span class="${d.a ? "sep" : ""}" style="left:${f(d.a * cw)}px;width:${f((d.b - d.a) * cw)}px">${(d.b - d.a) * cw >= nm.length * 7 + 8 ? esc(nm) : ""}</span>`; }).join("") : "";
    // Si solo cambia la franja elegida (Comparar), no se repinta: la caja y su etiqueta se deslizan a su nueva posicion.
    const key = [W, N, o.onTap ? 1 : 0, o.sel ? 1 : 0, nivHtml, barHtml, pinHtml, diasHtml].join("¦");
    if (el._k === key && el.firstChild) {
      const top = el.querySelector(".tl-top");
      top.style.height = nf * 22 + "px";
      tops.forEach((t) => {
        const sp = top.querySelector(".tl-et." + t.e.k);
        if (sp) { sp.style.transform = posEt(t); if (sp.textContent !== t.e.t) sp.textContent = t.e.t; } else top.insertAdjacentHTML("beforeend", etHtml(t));
      });
      el.querySelector(".tl-hrs").innerHTML = hrsHtml;
      const se = el.querySelector(".tl-sel");
      if (se) se.style.cssText = selSt;
    } else {
      el.innerHTML = `<div aria-hidden="true" data-n="${N}"><div class="tl-top" style="height:${nf * 22}px">${tops.map(etHtml).join("")}</div><div class="tl-niv">${nivHtml}</div>` +
        `<div class="tl-barwrap"><div class="tl-bar">${barHtml}</div>${o.sel ? `<div class="tl-sel" style="${selSt}"></div>` : ""}${pinHtml}</div>` +
        `<div class="tl-hrs">${hrsHtml}</div>${diasHtml ? `<div class="tl-dias">${diasHtml}</div>` : ""}</div>`;
      el._k = key;
      const dk = [N, o.lv.join(""), o.pts[0].fecha, o.pts[0].h].join("|");
      if (el._dk !== dk) { // primera pintura o ventana nueva: relleno escalonado
        el._dk = dk;
        if (!sinMov()) { el.classList.add("rev"); clearTimeout(el._rt); el._rt = setTimeout(() => el.classList.remove("rev"), 1500); }
      }
    }
    el.setAttribute("aria-label", (o.onTap ? "Línea de tiempo de precios. Toca una hora para elegir la franja o usa las flechas para moverla. " : (o.aria || "Línea de tiempo del precio de la luz. ")) +
      runs.map((r) => `${nv[r.n]} ${rg(o.pts, r.a, r.b)}`).join(", ") + (o.sel ? ". " + o.sel.label : ""));
  }

  // Cambia entre vista Simple y Detalle (preferencia global) y vuelve a pintar.
  function setModo(m) {
    const nuevo = m === "detalle" ? "detalle" : "simple";
    if (nuevo === M.modo) return;
    M.modo = nuevo;
    store.set("eco-modo", nuevo);
    render();
  }

  // ---------- render ----------
  function render() {
    document.querySelectorAll("[data-modo]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.modo === M.modo)));
    prepararMapas();
    estado();
    cielo();
    try {
      renderInicio(); renderComparar(); renderVerde(); evaluarMensaje(); renderSabias();
    } catch (e) { if (window.console) console.error("render", e); }
    try { renderHuella(); } catch (e) { if (window.console) console.error("huella", e); }
    renderSemana();
  }

  function estado() {
    const d = S.datos, off = $("aviso-offline");
    if (!d) {
      $("sync-linea").textContent = "Sin datos todavía";
      off.hidden = false;
      off.textContent = "Aún no hay precios guardados. Conéctate a internet para cargarlos.";
      return;
    }
    $("sync-linea").textContent = `Sincronizado ${d.sincronizado ? hhmmMadrid(d.sincronizado) : "--:--"} · REE ${hhmmREE(d.actualizadoREE)}`;
    if (S.offline) {
      off.hidden = false;
      off.textContent = "Sin conexión con REE: se muestran los últimos datos conocidos.";
    } else if (d.edad > MAX_EDAD && S.origen === "sincronizado") {
      off.hidden = false;
      off.textContent = "Estos datos tienen más de 3 horas.";
    } else off.hidden = true;
  }

  function vacio(el, txt) { el.innerHTML = `<p class="mini">${txt}</p>`; }

  // ---------- INICIO ----------
  function renderInicio() {
    const d = S.datos;
    if (!d || !SO) {
      $("ahora-precio").textContent = "–"; $("ahora-nivel").textContent = "Sin datos"; $("ahora-nivel").className = "pill"; heroNivel("m", null);
      $("chip-verde").hidden = true; $("ahora-ren").hidden = true; $("g1-lectura").textContent = ""; $("g1-cap").textContent = "";
      vacio($("g1"), "Sin datos."); limpiarTira("s1"); $("s1-frases").innerHTML = ""; $("s1-cap").textContent = "";
      $("s1-vista").hidden = !simple(); $("g1-det").hidden = simple();
      $("baratas").innerHTML = ""; $("baratas-nota").textContent = "";
      return;
    }
    const h0 = ahora(), vals = d.hoy, niv = niveles(vals);
    $("ahora-etq").textContent = `Ahora · ${hh(h0)}`;
    heroNivel(niv[h0], vals[h0] / 10); // el precio cuenta hasta su valor y la bombilla Lux brilla segun el nivel
    const pill = $("ahora-nivel");
    pill.textContent = NOMBRE_NIVEL[niv[h0]] + " (hoy)";
    pill.className = "pill n-" + niv[h0];

    const f12 = aPts(ventana(0, 11).entradas);
    // chip verde: la hora mas verde de las proximas 12 h
    const chip = $("chip-verde"), conG = f12.filter((p) => p.g !== null);
    if (conG.length && conG.length === f12.length) {
      let b = 0;
      f12.forEach((p, i) => { if (p.g < f12[b].g - 1e-9) b = i; });
      chip.hidden = false;
      chip.innerHTML = b === 0 ? `Ahora es la hora más verde de las próximas ${f12.length} h · ≈ ${Math.round(f12[b].g)} g CO₂/kWh ${EST}`
        : `Hora más verde próxima: <b>${hh(f12[b].h)}</b>${f12[b].fecha !== C.fechaISO(0) ? " (mañana)" : ""} · ≈ ${Math.round(f12[b].g)} g CO₂/kWh ${EST}`;
    } else chip.hidden = true;

    // renovables ahora (estimado con la prevision de sol y viento) y la hora con mas renovables de las proximas 12 h
    const rb = $("ahora-ren"), r0 = f12[0] ? f12[0].ren : null;
    if (r0 !== null && r0 !== undefined) {
      const pct = Math.round(Math.max(0, Math.min(100, r0)));
      rb.hidden = false;
      $("ahora-ren-pct").textContent = `≈ ${pct} %`;
      $("ahora-ren-barra").style.width = pct + "%";
      $("ahora-ren-barra-wrap").setAttribute("aria-label", `Energía renovable ahora: aproximadamente ${pct} %`);
      let m = 0;
      f12.forEach((p, i) => { if (p.ren !== null && p.ren !== undefined && p.ren > f12[m].ren + 1e-9) m = i; });
      const pm = Math.round(f12[m].ren);
      $("ahora-ren-nota").innerHTML = m === 0 || pm <= pct
        ? "Ahora es cuando más sol y viento hay en la red en las próximas horas."
        : `Con el sol y el viento previstos, a las <b>${hh(f12[m].h)}</b>${f12[m].fecha !== C.fechaISO(0) ? " (mañana)" : ""} subirá a <b>≈ ${pm} %</b>.`;
    } else rb.hidden = true;

    $("s1-vista").hidden = !simple(); $("g1-det").hidden = simple();
    inicioSimple(f12);

    // grafica de precio: proximas 24 h con eje propio
    const w = adelante(24, false), pts = w.pts;
    let banda = null;
    if (f12.length >= 2) {
      const r = SO.referenciasVentana({ precios: f12.map((p) => p.precio), ren: null, duracionH: 2 }), b = r.masBarata;
      banda = { a: b.inicio + w.base, b: b.fin + w.base, label: `Mejor franja ${rango(f12, b.inicio, b.fin)} · ${fmtN(b.cKwh, 1)} c€/kWh` };
    }
    const dec = yPrecio(pts);
    pintarGraf("g1", { pts, y: (p) => p.c, fmtY: fmtY(dec), step: pts.length > 14 ? 4 : 2, now: w.now, dim: w.dim, banda,
      horizonte: !w.parcial && pts.length > 12 ? 12 : 0, color: "precio", lectura: "g1-lectura", texto: textoPunto,
      cur: w.now, reinicia: "g1|" + h0 + "|" + w.parcial, vacio: "" });
    $("g1-cap").textContent = (w.parcial ? "Precio de la luz hoy, por hora (c€/kWh). Mañana se publica sobre las 20:15. " : `Precio de la luz por hora (c€/kWh), próximas ${pts.length} h. `) + "Dato oficial de Red Eléctrica." +
      (banda ? " Franja marcada: la más barata de 2 h en las próximas 12 h." : "");

    // proximas horas mas baratas (solo las siguientes 12 h)
    const top = f12.map((p, i) => ({ p, i })).sort((a, b) => a.p.precio - b.p.precio || a.i - b.i).slice(0, 4).sort((a, b) => a.i - b.i);
    $("baratas").innerHTML = top.map(({ p, i }) => {
      const cuando = i === 0 ? "ahora" : `en ${i} h${p.fecha !== C.fechaISO(0) ? " · mañana" : ""}`;
      return `<li><span><span class="hora">${hh(p.h)}</span><span class="cuando">${cuando}</span></span><span class="val">${fmtN(p.c, 1)} c€/kWh</span></li>`;
    }).join("");
    $("baratas-nota").textContent = f12.length < 12 ? `Mañana aún no está publicado: solo se muestran las ${f12.length} h que quedan hoy.` : "Las 4 horas más baratas de las próximas 12 h.";
  }

  // Modo simple de Inicio: tira de las proximas 12 h + 2-3 frases.
  function inicioSimple(f12) {
    const fr = $("s1-frases"), cp = $("s1-cap"), N = f12.length;
    if (N < 1) { limpiarTira("s1"); fr.innerHTML = ""; cp.textContent = ""; return; }
    const lv = nivelesPts(f12);
    let best = null, first = null;
    if (N >= 2) { const r = SO.referenciasVentana({ precios: f12.map((p) => p.precio), ren: null, duracionH: 2 }); best = r.masBarata; first = r.franjas[0]; }
    pintarTira("s1", { pts: f12, lv, now: 0, sel: best ? { a: best.inicio, b: best.fin, label: "Mejor momento" } : null });
    const palabra = { g: "barata", m: "a precio medio", r: "cara" }[lv[0]];
    let h = `<p class="fr-1">Ahora la luz está <b>${palabra}</b> (${nCnt(f12[0].c, 1)} c€/kWh).</p>`;
    if (best) {
      if (best.inicio === 0) h += `<p>Lo mejor es <b>ahora</b>, hasta ${hasta(f12[best.fin - 1].h + 1)} (${nCnt(best.cKwh, 1)} c€/kWh de media).</p>`;
      else {
        const pct = first.cKwh > 0 ? Math.round((1 - best.cKwh / first.cKwh) * 100) : 0;
        h += `<p>Lo mejor: <b>${cuando(f12, best.inicio, best.fin)}</b>, ${pct >= 1 ? `un <b>${nCnt(pct, 0)}&nbsp;%</b> más barata que ahora` : "a un precio parecido al de ahora"}.</p>`;
      }
    }
    const rr = tramos(lv).filter((r) => r.n === "r").sort((x, y) => (y.b - y.a) - (x.b - x.a) || x.a - y.a)[0];
    if (rr) h += rr.a === 0 ? `<p>Evita <b>ahora</b> hasta ${hasta(f12[rr.b - 1].h + 1)}.</p>` : `<p>Evita <b>${cuando(f12, rr.a, rr.b)}</b>.</p>`;
    fr.innerHTML = h; contar(fr);
    const manana = f12.some((p) => p.fecha !== C.fechaISO(0));
    cp.textContent = `Próximas ${N} h` + (manana ? ", incluido mañana. " : ". ") +
      (N < 12 ? (S.datos && S.datos.manana ? `Solo hay precio para ${N} h. ` : `Mañana aún no está publicado (sobre las 20:15): solo ${N} h. `) : "") +
      "Barata, media o cara: tercio de horas de cada día. Dato oficial de Red Eléctrica.";
  }

  // ---------- semana ----------
  function renderSemana() {
    const d = S.datos, det = $("d-semana");
    const v = d && C.vistaSemana(d.dias.filter((x) => x.fecha >= C.fechaISO(-6)), C.fechaISO(0), C.fechaISO(1));
    if (!v) {
      $("sem-fuente").textContent = "Aún no hay datos suficientes de la semana.";
      $("sem-resumen").textContent = ""; $("sem-spark").innerHTML = ""; $("sem-mapa").innerHTML = "";
      return;
    }
    $("sem-fuente").textContent = `Datos de ${v.dias.length} días de Red Eléctrica (PVPC)` + (d.manana ? ", incluido mañana." : ".");
    $("sem-resumen").textContent = v.resumen;
    $("sem-mapa").innerHTML = '<b></b><span class="eh">00h</span><span class="eh">06h</span><span class="eh">12h</span><span class="eh">18h</span>' +
      v.dias.map((x) => `<b class="${x.esHoy ? "hoy" : ""}">${esc(etiquetaCorta(x))}</b>` +
        x.horas.map((p, h) => `<s class="n-${x.niveles[h]}" title="${esc(x.nombre)} ${hh(h)} · ${C.formatCent(p)}"></s>`).join("")).join("");
    if (det.open) dibujarSpark(v);
    S.sem = v;
  }
  const etiquetaCorta = (x) => (x.esHoy ? "hoy" : x.nombre === "mañana" ? "mañ" : x.nombre.slice(0, 3));

  function dibujarSpark(v) {
    const el = $("sem-spark"), W = Math.round(el.clientWidth);
    if (W < 120 || !v) return;
    const H = 96, pl = 22, pr = 22, T = 18, B = 26, n = v.dias.length;
    const ms = v.dias.map((x) => x.media / 10), lo = Math.min(...ms), hi = Math.max(...ms), sp = Math.max(hi - lo, 0.5);
    const X = (i) => pl + (i * (W - pl - pr)) / (n - 1), Y = (val) => T + (H - T - B) * (1 - (val - (lo - sp * 0.1)) / (sp * 1.2));
    const pts = ms.map((val, i) => [X(i), Y(val)]);
    const f = (q) => q.toFixed(1);
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><defs><linearGradient id="gs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a5738" stop-opacity=".2"/><stop offset="1" stop-color="#1a5738" stop-opacity="0"/></linearGradient></defs>`;
    s += `<line class="grid" x1="${pl}" x2="${W - pr}" y1="${H - B}" y2="${H - B}" stroke="#e6ebe7"/>`;
    s += `<path d="${curva(pts)}L${f(pts[n - 1][0])} ${H - B}L${f(pts[0][0])} ${H - B}Z" fill="url(#gs)"/><path d="${curva(pts)}" fill="none" stroke="#1a5738" stroke-width="1.8" stroke-linecap="round"/>`;
    v.dias.forEach((x, i) => {
      s += `<circle cx="${f(pts[i][0])}" cy="${f(pts[i][1])}" r="${x.esHoy ? 4.5 : 2.5}" fill="${x.esHoy ? "#1a5738" : "#fff"}" stroke="#1a5738" stroke-width="1.5"/>`;
      s += `<text x="${f(pts[i][0])}" y="${H - 9}" text-anchor="middle" font-size="10" fill="${x.esHoy ? "#12261b" : "#4a5a51"}" font-weight="${x.esHoy ? 700 : 400}">${esc(etiquetaCorta(x))}</text>`;
      if (x.esHoy || ms[i] === lo || ms[i] === hi) s += `<text x="${f(pts[i][0])}" y="${f(pts[i][1] - 8)}" text-anchor="middle" font-size="10" fill="#12261b" font-weight="600">${fmtN(ms[i], 1)}</text>`;
    });
    el.innerHTML = s + "</svg>";
    el.setAttribute("aria-label", "Precio medio por día en c€/kWh: " + v.dias.map((x, i) => `${x.nombre} ${fmtN(ms[i], 1)}`).join(", "));
  }

  // ---------- MI HUELLA (T22 / S27) ----------
  // La app NO mide ningun consumo: todo sale de lo que la persona marca ("Lo he puesto en hora verde") y de los precios y el CO₂ estimado de Comparar.
  // Cada accion se guarda en localStorage ("eco-huella"): { fecha, aparatoId|"kwh", etiqueta, franjaElegida, franjaHabitual, ahorroEur, ahorroCo2Kg [, ejemplo:true] }.
  const HK = "eco-huella", META = 3;
  const H = { alc: "mes", fiesta: false };
  const hLista = () => { const l = store.get(HK, []); return Array.isArray(l) ? l.filter((a) => a && typeof a.fecha === "string" && !isNaN(Date.parse(a.fecha))) : []; };
  const hGuardar = (l) => store.set(HK, l);
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  const num = (x) => (typeof x === "number" && isFinite(x) ? x : 0);
  const diaIdx = (d) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  const semKey = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return C.fechaISO(0, x); }; // lunes de esa semana (hora local)
  const plural = (n, s, p) => n + " " + (n === 1 ? s : p);
  const eurTxt = (x) => (x < 0 ? "−" : "") + fmtN(Math.abs(x), 2) + " €";
  const grTxt = (kg) => (typeof kg !== "number" ? "CO₂ n/d" : (kg < 0 ? "−" : "") + (Math.abs(kg) >= 1 ? fmtN(Math.abs(kg), 2) + " kg" : Math.round(Math.abs(kg) * 1000) + " g") + " CO₂");
  const hFr = (s) => C.fechaISO(s.d) + " " + hh(s.h) + "–" + hh(s.h + s.len);
  const hYa = (ap, sb) => { const id = ap ? ap.id : "kwh", k = hFr(sb).slice(0, 13); return hLista().some((x) => !x.ejemplo && x.aparatoId === id && String(x.franjaElegida).slice(0, 13) === k); };

  // Ahorro de elegir B frente a A (por uso del aparato o por kWh), con los mismos umbrales que el titular de Comparar.
  function huellaCalc(sa, sb, ap) {
    if (!sa || !sb) return null;
    if (sa.d === sb.d && sa.h === sb.h) return { ok: false, motivo: "Elige dos franjas distintas para poder marcarlo." };
    const k = ap ? ap.kwh : 1, dC = sa.c - sb.c, dG = sa.g !== null && sb.g !== null ? sa.g - sb.g : null;
    if (!(dC >= 0.05) && !(dG !== null && dG >= 0.5)) return { ok: false, motivo: "La franja B no es mejor que la A ni en precio ni en CO₂." };
    return { ok: true, eur: (dC * k) / 100, co2: dG === null ? null : (dG * k) / 1000 };
  }

  function hStats(l, hoy) {
    const mk = hoy.getFullYear() * 12 + hoy.getMonth(), z = () => ({ n: 0, eur: 0, co2: 0, co2n: 0 });
    const r = { mes: z(), total: z(), semanas: {}, dias: new Set(), aps: new Set() };
    l.forEach((a) => {
      const d = new Date(a.fecha);
      (d.getFullYear() * 12 + d.getMonth() === mk ? [r.total, r.mes] : [r.total]).forEach((t) => {
        t.n++; t.eur += num(a.ahorroEur);
        if (typeof a.ahorroCo2Kg === "number") { t.co2 += a.ahorroCo2Kg; t.co2n++; }
      });
      const k = semKey(d);
      r.semanas[k] = (r.semanas[k] || 0) + 1;
      r.dias.add(diaIdx(d));
      if (a.aparatoId && a.aparatoId !== "kwh") r.aps.add(a.aparatoId);
    });
    let best = 0, run = 0, prev = null;
    [...r.dias].sort((x, y) => x - y).forEach((x) => { run = prev !== null && x === prev + 1 ? run + 1 : 1; prev = x; if (run > best) best = run; });
    const hi = diaIdx(hoy);
    let c = r.dias.has(hi) ? hi : r.dias.has(hi - 1) ? hi - 1 : null, cur = 0; // la racha sigue viva hasta el final de hoy
    while (c !== null && r.dias.has(c)) { cur++; c--; }
    r.racha = cur; r.mejor = best;
    r.semana = r.semanas[semKey(hoy)] || 0;
    r.semanaOk = Object.keys(r.semanas).some((k) => r.semanas[k] >= META);
    return r;
  }

  const INS = [
    { id: "primera", t: "Primera hora verde", d: "Marca tu primer uso en hora verde.", ic: '<path d="M5 19C5 10 10.500 5 19.500 5 19.500 14 14.500 19.500 6 19.500M5 19c2.500-4.500 5.500-7.500 9.500-9.500"/>',
      ok: (s) => s.total.n >= 1, p: () => "" },
    { id: "semana", t: "Semana verde", d: "Cumple el reto: 3 usos en una semana (lunes a domingo).", ic: '<path d="M4 6.500h16V20H4zM4 10.500h16M8 3.500v4M16 3.500v4M9 15l2 2 4-4"/>',
      ok: (s) => s.semanaOk, p: (s) => `Esta semana: ${Math.min(s.semana, META)} de ${META}` },
    { id: "r3", t: "Racha de 3", d: "Marca usos 3 días seguidos.", ic: '<path d="M12 3c1 3.500 5 5.500 5 10a5 5 0 0 1-10 0c0-2 1-3.500 2-4.500.2 1.500 1 2.300 2 2.500C10.500 8.500 11 5.500 12 3z"/>',
      ok: (s) => s.mejor >= 3, p: (s) => "Tu mejor racha: " + plural(s.mejor, "día", "días") },
    { id: "r7", t: "Racha de 7", d: "Marca usos 7 días seguidos.", ic: '<path d="M12 3c1 3.500 5 5.500 5 10a5 5 0 0 1-10 0c0-2 1-3.500 2-4.500.2 1.500 1 2.300 2 2.500C10.500 8.500 11 5.500 12 3zM12 21v-3.500"/>',
      ok: (s) => s.mejor >= 7, p: (s) => "Tu mejor racha: " + plural(s.mejor, "día", "días") },
    { id: "co2", t: "10 kg de CO₂ evitados", est: true, d: "Suma 10 kg de CO₂ evitados con tus usos marcados.", ic: '<path d="M7 18h10a4 4 0 0 0 .5-8 5.500 5.500 0 0 0-10.500 1.500A3.300 3.300 0 0 0 7 18z"/>',
      ok: (s) => s.total.co2 >= 10, p: (s) => `Llevas ${fmtN(Math.max(0, s.total.co2), 1)} de 10 kg` },
    { id: "todo", t: "Todo terreno", d: "Marca 3 aparatos distintos.", ic: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
      ok: (s) => s.aps.size >= 3, p: (s) => `Llevas ${Math.min(s.aps.size, 3)} de 3 aparatos` },
  ];
  const ICO_FLAMA = INS[2].ic;

  function renderHuella() {
    const l = hLista(), hoy = new Date(), st = hStats(l, hoy), nEj = l.filter((a) => a.ejemplo).length;
    const ej = $("h-ejemplo");
    ej.hidden = !nEj;
    if (nEj) ej.innerHTML = `<b>Datos de ejemplo.</b> ${nEj === l.length ? "Todo lo que ves aquí es de ejemplo" : `${nEj} de los ${l.length} usos son de ejemplo`}; no son tus datos reales. Se pueden borrar al final de la pantalla.`;
    $("h-ej-cargar").hidden = nEj > 0; $("h-ej-borrar").hidden = !nEj;
    $("h-vacio").hidden = l.length > 0;

    // tarjeta principal
    const r = st[H.alc], co2ok = r.co2n > 0;
    let eq = "";
    if (co2ok && r.co2 > 0 && SO && SO.equivalenciasReales) {
      const e = SO.equivalenciasReales(r.co2);
      if (e) { const fa = SO.fraseArbol(r.co2), fc = SO.fraseCoche(r.co2); eq = "Equivale a " + (fa || "") + (fa && fc ? ", o a " : "") + (fc || "") + "."; }
    }
    $("h-resumen").innerHTML =
      `<div class="card-cab"><h3>Tu huella</h3><div class="seg modo" role="group" aria-label="Periodo">` +
      `<button type="button" data-hm="mes" aria-pressed="${H.alc === "mes"}">Este mes</button><button type="button" data-hm="total" aria-pressed="${H.alc === "total"}">Total</button></div></div>` +
      `<div class="h-cifras">` +
      `<div class="h-c"><b>${nCnt(r.n, 0)}</b><span>${r.n === 1 ? "uso movido" : "usos movidos"} a hora verde</span></div>` +
      `<div class="h-c"><b>${nCnt(r.eur, 2)}&nbsp;€</b><span>ahorrados</span></div>` +
      `<div class="h-c"><b>${co2ok ? nCnt(Math.abs(r.co2), 2) + "&nbsp;kg" : "–"}</b><span>${!co2ok ? "CO₂ no disponible" : r.co2 < 0 ? "CO₂ de más" : "CO₂ evitado"} ${co2ok ? EST : ""}</span></div></div>` +
      (eq ? `<p class="h-eq">${esc(eq)}</p>` : "") +
      `<p class="mini">Ahorro estimado a partir de lo que tú marcas; la app no mide tu consumo.</p>`;
    contar($("h-resumen"));

    // reto semanal
    const hecho = st.semana >= META, frac = Math.min(1, st.semana / META);
    $("h-reto").innerHTML =
      `<div id="h-anillo" class="h-anillo${hecho ? " hecho" : ""}"><svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><circle class="h-an-f" cx="32" cy="32" r="27"/><circle class="h-an-v" cx="32" cy="32" r="27" pathLength="1" style="stroke-dashoffset:${(1 - frac).toFixed(3)}"/></svg>` +
      `<b>${Math.min(st.semana, META)}<small>/${META}</small></b></div>` +
      `<div class="h-reto-t"><h3>Reto de la semana</h3><p class="h-reto-q">${META} usos en hora verde esta semana</p>` +
      `<p class="mini">${hecho ? "¡Reto cumplido! El lunes empieza uno nuevo." : st.semana ? `Llevas ${st.semana} de ${META}. Cuenta de lunes a domingo.` : "Aún no llevas ninguno. Cuenta de lunes a domingo."}</p></div>`;

    // racha
    $("h-racha").innerHTML = `<span class="h-flama">${IC(ICO_FLAMA)}</span><div><p class="h-racha-t">Racha: <b>${nCnt(st.racha, 0)}</b> ${st.racha === 1 ? "día" : "días"}</p>` +
      `<p class="mini">Mejor racha: ${plural(st.mejor, "día", "días")}${st.racha ? "" : ". Marca un uso hoy para empezar una."}</p></div>`;
    contar($("h-racha"));

    // ultimos usos
    const ult = l.slice().sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha)).slice(0, 5);
    $("h-lista").hidden = !ult.length;
    $("h-lista").innerHTML = ult.length ? `<h3>Últimos usos</h3><ul class="h-ul">` + ult.map((a) => {
      const d = new Date(a.fecha), ic = ICONOS[a.aparatoId] || ICONOS.kwh;
      return `<li><span class="h-ico">${IC(ic)}</span><div class="h-info"><p><b>${esc(a.etiqueta || "Uso")}</b>${a.ejemplo ? ' <span class="h-ej">Ejemplo</span>' : ""}</p>` +
        `<small>${esc(d.toLocaleDateString("es-ES", { day: "numeric", month: "short" }))} · ${esc(String(a.franjaElegida || "").slice(11))}</small></div>` +
        `<div class="h-val"><b>${esc(eurTxt(num(a.ahorroEur)))}</b><small>${esc(grTxt(a.ahorroCo2Kg))}</small></div></li>`;
    }).join("") + `</ul><p class="mini">Ahorro estimado por uso. CO₂ ${EST}</p>` : "";

    // insignias
    $("h-insignias").innerHTML = INS.map((i) => {
      const on = i.ok(st);
      return `<li class="h-in ${on ? "on" : "off"}"><span class="h-in-i">${IC(i.ic)}</span><div><p class="h-in-t">${i.t}${i.est ? " " + EST : ""}</p>` +
        `<p class="h-in-d"><span class="h-in-e">${on ? "✓ Conseguida" : "Bloqueada"}</span> · ${i.d}</p>${on ? "" : `<p class="h-in-p">${esc(i.p(st))}</p>`}</div></li>`;
    }).join("");
  }

  // ---------- marcar un uso ----------
  function marcar(ap, sa, sb, btn) {
    const calc = huellaCalc(sa, sb, ap);
    if (!calc) { toast("Aún no hay datos para marcarlo."); return; }
    if (!calc.ok) { toast(calc.motivo); return; }
    if (hYa(ap, sb)) { toast("Ya lo tenías marcado para esa franja: no se cuenta dos veces."); return; }
    const lista = hLista(), antes = hStats(lista, new Date());
    const act = { fecha: new Date().toISOString(), aparatoId: ap ? ap.id : "kwh", etiqueta: ap ? ap.nombre : "1 kWh", franjaElegida: hFr(sb), franjaHabitual: hFr(sa),
      ahorroEur: r4(calc.eur), ahorroCo2Kg: calc.co2 === null ? null : r4(calc.co2) };
    lista.push(act);
    if (!hGuardar(lista)) { toast("No se pudo guardar en este navegador."); return; }
    celebrar(btn);
    const des = hStats(lista, new Date());
    let msg = `Anotado en Mi huella: ${eurTxt(act.ahorroEur)}${act.ahorroCo2Kg === null ? "" : " y " + grTxt(act.ahorroCo2Kg)}.`;
    if (antes.semana < META && des.semana >= META) { msg += " ¡Reto de la semana cumplido!"; H.fiesta = true; }
    const nuevas = INS.filter((i) => i.ok(des) && !i.ok(antes)).map((i) => i.t);
    if (nuevas.length) msg += " Insignia nueva: " + nuevas.join(", ") + ".";
    toast(msg, { txt: "Deshacer", fn: () => deshacer(act) });
    render();
  }
  function deshacer(act) {
    const l = hLista();
    for (let k = l.length - 1; k >= 0; k--) {
      if (l[k].fecha === act.fecha && l[k].aparatoId === act.aparatoId && l[k].franjaElegida === act.franjaElegida) {
        l.splice(k, 1); hGuardar(l); H.fiesta = false;
        toast("Deshecho: ya no cuenta en Mi huella.");
        render();
        return;
      }
    }
    toast("No hay nada que deshacer.");
  }
  function pintarMarcar(sa, sb, ap) {
    const c = huellaCalc(sa, sb, ap), b = $("q-marcar"), n = $("q-marcar-n");
    b.disabled = !(c && c.ok);
    n.textContent = !c ? "" : !c.ok ? c.motivo : hYa(ap, sb) ? "Ya está en Mi huella: no se cuenta dos veces."
      : c.eur < 0 || (c.co2 !== null && c.co2 < 0) ? "Se guarda tal cual: B mejora un aspecto pero empeora el otro." : "Se guarda en Mi huella: A como tu hora habitual y B como la que has usado.";
  }

  // ---------- datos de ejemplo (para la demo): marcados en el almacenamiento y en pantalla ----------
  // [dias atras, aparato, hora elegida, hora habitual, ahorro c€/kWh, ahorro g CO₂/kWh, hora a la que se marco]
  const EJEMPLO = [[0, "lavadora", 15, 21, 9, 80, 12], [1, "lavavajillas", 14, 22, 7, 60, 13], [2, "lavadora", 13, 20, 11, 110, 11], [2, "kwh", 15, 21, 6, 50, 18],
    [3, "secadora", 15, 20, 8, 90, 12], [5, "lavadora", 14, 21, 8, 70, 11], [6, "lavavajillas", 13, 22, 10, 120, 12], [7, "lavadora", 15, 21, 7, 65, 13],
    [8, "coche", 3, 19, 6, 100, 22], [9, "lavavajillas", 14, 21, 9, 80, 12], [10, "lavadora", 13, 20, 12, 130, 11], [12, "secadora", 15, 21, 6, 55, 13], [13, "lavadora", 14, 22, 10, 100, 12]];
  function cargarEjemplo() {
    const l = hLista().filter((a) => !a.ejemplo), ahora0 = Date.now();
    EJEMPLO.forEach(([off, id, hc, hb, dc, dg, hm], i) => {
      const ap = APAR.find((x) => x.id === id), k = ap ? ap.kwh : 1, len = ap ? Math.max(1, Math.min(4, Math.round(ap.h))) : 1;
      const f = new Date(); f.setDate(f.getDate() - off); f.setHours(hm, (i * 7) % 50, 0, 0);
      const dia = C.fechaISO(-off), fr = (h) => dia + " " + hh(h) + "–" + hh(h + len);
      l.push({ fecha: new Date(Math.min(f.getTime(), ahora0 - 1000)).toISOString(), aparatoId: id, etiqueta: ap ? ap.nombre : "1 kWh", franjaElegida: fr(hc), franjaHabitual: fr(hb),
        ahorroEur: r4((dc * k) / 100), ahorroCo2Kg: r4((dg * k) / 1000), ejemplo: true });
    });
    if (!hGuardar(l)) { toast("No se pudo guardar el ejemplo en este navegador."); return; }
    toast("Datos de ejemplo cargados: aparecen marcados como ejemplo.");
    render();
  }
  function borrarEjemplo() {
    hGuardar(hLista().filter((a) => !a.ejemplo));
    toast("Datos de ejemplo borrados. Tus usos reales siguen aquí.");
    render();
  }

  // ---------- navegacion ----------
  function indicador() {
    const nav = document.querySelector(".tabbar"), ind = nav && nav.querySelector(".tab-ind"), a = nav && nav.querySelector('a[aria-current="page"]');
    if (!a || !ind || !a.offsetWidth) return;
    ind.style.width = a.offsetWidth + "px";
    ind.style.transform = `translateX(${a.offsetLeft}px)`;
  }
  function irA(v, quieto) {
    if (!VISTAS.includes(v)) v = "inicio";
    const prev = S.vista;
    S.vista = v;
    VISTAS.forEach((x) => { $("v-" + x).hidden = x !== v; });
    document.querySelectorAll(".tabbar a").forEach((a) => {
      if (a.dataset.v === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    indicador();
    const vi = $("v-" + v);
    VISTAS.forEach((x) => { if (x !== v) $("v-" + x).classList.remove("entra"); });
    vi.style.setProperty("--dx", (VISTAS.indexOf(v) >= VISTAS.indexOf(prev) ? 18 : -18) + "px");
    vi.classList.remove("entra"); void vi.offsetWidth; vi.classList.add("entra");
    clearTimeout(irA.t); irA.t = setTimeout(() => vi.classList.remove("entra"), 2400);
    if (prev !== v) {
      const ic = document.querySelector('.tabbar a[data-v="' + v + '"] .ti');
      if (ic && !sinMov()) { ic.classList.remove("bota"); void ic.getBoundingClientRect(); ic.classList.add("bota"); }
      contar(vi, true);
      if (v === "inicio" && HERO.p) animar($("ahora-precio"), 0, HERO.p, 1);
    }
    if (v === "inicio") cielo();
    document.title = "Hora Verde · " + (v === "huella" ? "Mi huella" : cap(v));
    if (location.hash && location.hash !== "#" + v && history.replaceState) { try { history.replaceState(null, "", "#" + v); } catch (e) { /* ignorado */ } }
    if (!quieto) window.scrollTo(0, 0);
    if (v === "huella" && H.fiesta) { H.fiesta = false; setTimeout(() => { if (S.vista === "huella") celebrar($("h-anillo")); }, 450); } // reto semanal recien cumplido
    ["g1", "g3"].forEach(dibujar);
    ["s1", "s3", "q-a-tira", "q-b-tira"].forEach(tira);
  }
  const vistaDeHash = () => { const h = (location.hash || "#inicio").replace("#", ""); return ALIAS[h] || h; };

  // ---------- COMPARAR (T21 / S25): dos franjas enfrentadas ----------
  // A a la izquierda y B a la derecha, con el mismo margen (duracion) para las dos. Por kWh o, si se elige un aparato, por uso
  // (kWh tipicos del aparato: SUPUESTOS de sostenibilidad.js y una tabla local para los que no estan alli).
  const Q = { len: 2, a: null, b: null, ap: "kwh", ref: null, vis: { a: null, b: null }, hoja: null }; // a/b null = valor por defecto
  const ORIENT = "orientativo, a verificar";
  const APAR_LOCAL = { // misma forma que SO.APARATOS: {nombre, kwh por uso, duracionH, nota}
    secadora: { nombre: "Secadora", kwh: 2.5, duracionH: 2, nota: ORIENT },
    horno: { nombre: "Horno", kwh: 1.2, duracionH: 1, nota: ORIENT },
    microondas: { nombre: "Microondas", kwh: 0.1, duracionH: 1, nota: ORIENT + "; un uso corto se redondea a 1 h" },
  };
  const IC = (d) => `<svg class="ti" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
  const ICONOS = {
    kwh: '<path d="M13 3 6 13.500h5L10 21l8-11h-5.500z"/>',
    lavadora: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M4 8h16M7.500 5.500h.01M10.500 5.500h.01"/><circle cx="12" cy="14.500" r="4"/>',
    lavavajillas: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M4 8h16M7.500 5.500h.01M10.500 5.500h.01M8.500 12v6M12 12v6M15.500 12v6"/>',
    secadora: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M4 8h16M7.500 5.500h.01M10.500 5.500h.01M9.500 14.500c.9-1.200 1.700-1.200 2.500 0s1.600 1.200 2.500 0"/><circle cx="12" cy="14.500" r="4"/>',
    horno: '<rect x="3.500" y="4" width="17" height="16" rx="2.500"/><path d="M3.500 8.500h17M7 6.300h.01M10 6.300h.01M17 6.300h.01"/><rect x="7" y="11.500" width="10" height="5.500" rx="1"/>',
    microondas: '<rect x="2.500" y="6" width="19" height="12" rx="2.500"/><rect x="5.500" y="9" width="9" height="6" rx="1"/><path d="M17.500 6v12M19.800 9.500h.01M19.800 12h.01M19.800 14.500h.01"/>',
    coche: '<path d="M3.500 16v-3.500l1.800-4A1.500 1.500 0 0 1 6.700 7.500h10.600a1.500 1.500 0 0 1 1.400.9l1.800 4.100V16z"/><circle cx="7.500" cy="17.300" r="1.500"/><circle cx="16.500" cy="17.300" r="1.500"/><path d="M12.500 9.500 11 12.200h2L11.500 15"/>',
    termo: '<rect x="6" y="3" width="12" height="18" rx="4"/><path d="M12 8.500c-2 2.500-3 3.700-3 5.200a3 3 0 0 0 6 0c0-1.500-1-2.700-3-5.200z"/>',
  };
  const APAR = [
    ["lavadora", "la lavadora", "Poner", "lavado"], ["lavavajillas", "el lavavajillas", "Poner", "lavado"], ["secadora", "la secadora", "Poner", "secado"],
    ["horno", "el horno", "Usar", "uso"], ["microondas", "el microondas", "Usar", "uso"], ["coche", "el coche eléctrico", "Cargar", "carga"], ["termo", "el termo", "Calentar", "calentado"],
  ].map(([id, art, verbo, uso]) => {
    const b = (SO && SO.APARATOS && SO.APARATOS.find((a) => a.id === id)) || APAR_LOCAL[id];
    return b ? { id, nombre: b.nombre, art, verbo, uso, kwh: b.kwh, h: b.duracionH, nota: b.nota, corto: id === "microondas" } : null;
  }).filter(Boolean);
  const qAp = () => APAR.find((a) => a.id === Q.ap) || null;
  const kwhTxt = (k) => fmtN(k, Number.isInteger(k) ? 0 : 1);

  // Una franja de len horas que empieza en el dia d (-1 ayer, 0 hoy, 1 mañana) a la hora h. null si falta algun precio.
  function qSlot(s, len) {
    const E = [];
    for (let k = 0; k < len; k++) {
      const t = s.h + k, f = C.fechaISO(s.d + Math.floor(t / 24)), h = t % 24, arr = S.mp[f], r = S.mr[f];
      if (!Array.isArray(arr) || arr.length !== 24 || typeof arr[h] !== "number") return null;
      E.push({ fecha: f, h, off: k, precio: arr[h], ren: Array.isArray(r) && typeof r[h] === "number" ? r[h] : null });
    }
    const fr = SO.referenciasVentana({ precios: E.map((e) => e.precio), ren: E.map((e) => e.ren), duracionH: len });
    if (!fr) return null;
    const pts = aPts(E), f0 = fr.franjas[0];
    return { d: s.d, h: s.h, len, pts, lv: nivelesPts(pts), c: f0.cKwh, g: f0.gKwh };
  }
  const qHayDia = (d) => { const a = S.mp[C.fechaISO(d)]; return Array.isArray(a) && a.length === 24; };
  // Si la franja no cabe (p. ej. 23 h con 2 h de margen sin mañana publicado) se adelanta la hora de inicio.
  function qAjusta(s) {
    if (!s) return null;
    for (let h = s.h; h >= 0; h--) if (qSlot({ d: s.d, h }, Q.len)) return { d: s.d, h };
    return null;
  }
  // Franjas "proximas": empiezan despues de ahora y terminan dentro de las proximas 12 h. Si no hay (mañana sin publicar a ultima hora), cualquiera de hoy.
  function qCandidatas(A) {
    const f12 = ventana(0, 11).entradas, out = [];
    for (let i = 1; i + Q.len <= f12.length; i++) {
      const s = qSlot({ d: f12[i].fecha === C.fechaISO(1) ? 1 : 0, h: f12[i].h }, Q.len);
      if (s) out.push(s);
    }
    if (out.length) return out;
    for (let h = 0; h < 24; h++) {
      if (A && A.d === 0 && A.h === h) continue;
      const s = qSlot({ d: 0, h }, Q.len);
      if (s) out.push(s);
    }
    return out;
  }
  const qMejor = (lista, k) => lista.filter((s) => s[k] !== null).reduce((b, s) => (b === null || s[k] < b[k] - 1e-9 ? s : b), null); // empate: la mas temprana

  // ---------- textos del resultado ----------
  const qPct = (d, base) => { if (!(base > 0)) return ""; const p = (d / base) * 100; return " (" + (p < 1 ? "menos de 1 %" : nCnt(Math.round(p), 0) + "&nbsp;%") + ")"; };
  const qEur = (e) => (e < 0.005 ? "<b>menos de 1 céntimo</b>" : `<b>${nCnt(e, 2)}&nbsp;€</b>`);
  const qGr = (g) => (g < 0.5 ? "<b>menos de 1 g</b>" : g >= 1000 ? `<b>${nCnt(g / 1000, 1)}&nbsp;kg</b>` : `<b>${nCnt(Math.round(g), 0)}&nbsp;g</b>`);
  const qCoche = (g) => (g >= 0.5 && SO.fraseCoche ? SO.fraseCoche(g / 1000) : null);

  // Titular: por kWh, o por uso del aparato. Nunca dice "ahorras" si es peor, y el caso mixto lo dice.
  function qFrase(A, B, ap) {
    if (A.d === B.d && A.h === B.h) return { html: "Estás comparando la misma franja: elige otra hora o día en una de las dos.", est: false };
    const dC = A.c - B.c, dG = A.g !== null && B.g !== null ? A.g - B.g : null;
    const sC = Math.abs(dC) < 0.05 ? 0 : dC > 0 ? 1 : -1; // 1: B mas barata
    const sG = dG === null ? null : Math.abs(dG) < 0.5 ? 0 : dG > 0 ? 1 : -1; // 1: B contamina menos
    const k = ap ? ap.kwh : 1, u = ap ? ` por ${ap.uso}` : " por kWh";
    const aC = Math.abs(dC), aG = dG === null ? 0 : Math.abs(dG);
    const pC = ap ? "" : qPct(aC, A.c), pG = ap || dG === null ? "" : qPct(aG, A.g);
    const cant = ap ? qEur((aC * k) / 100) : `<b>${nCnt(aC, 1)}&nbsp;c€</b>`;
    const gr = qGr(aG * k);
    const suj = ap ? `${ap.verbo} ${ap.art} en la franja B` : "la franja B";
    let t;
    if (sC === 0 && sG === 0) return { html: "Las dos franjas cuestan lo mismo y contaminan lo mismo.", est: true };
    if (sC === 1) t = ap ? `${suj} te ahorra ${cant}` : `Con la franja B ahorras ${cant}${u}${pC}`;
    else if (sC === -1) t = ap ? `${suj} te cuesta ${cant} más` : `La franja B cuesta ${cant} más${u}${pC}`;
    else t = ap ? `${suj} te cuesta lo mismo` : "Con la franja B pagas lo mismo";
    const vb = !ap && sC < 0 ? "contamina" : "contaminas";
    let est = false, eq = null;
    if (sG === null) t += `. CO₂ no disponible: solo se compara el precio`;
    else if (sG === 0) t += " y el CO₂ es el mismo";
    else {
      est = true; eq = qCoche(aG * k);
      const nCO = `${gr} de CO₂${u}${pG}`;
      if (sG === 1) t += sC === 1 ? ` y ${nCO}` : sC === 0 ? ` y ahorras ${nCO}` : `, pero ${vb} ${gr} menos de CO₂${u}${pG}`;
      else t += sC === -1 ? ` y ${vb} ${gr} más de CO₂${u}${pG}` : `, pero ${vb} ${gr} más de CO₂${u}${pG}`;
    }
    if (ap && eq) t += `: ${esc(eq)}`;
    return { html: t + ".", est };
  }

  // ---------- pintado ----------
  const setN = (el, v, d) => { el.dataset.v = String(v); el.dataset.d = String(d); el.textContent = fmtCnt(v, d); };
  // Valores a mostrar: por kWh o por uso. unidadKg: si algun CO2 por uso llega a 1000 g, los dos se dan en kg.
  function qVals(s, ap, kg) {
    const p = ap ? { v: (s.c * ap.kwh) / 100, d: 2, u: "€ por " + ap.uso, ur: "€" } : { v: s.c, d: 1, u: "c€/kWh", ur: "c€" };
    let g = null;
    if (s.g !== null) {
      if (!ap) g = { v: s.g, d: 0, u: "g/kWh", ur: "g" };
      else if (kg) g = { v: (s.g * ap.kwh) / 1000, d: 1, u: "kg por " + ap.uso, ur: "kg" };
      else g = { v: s.g * ap.kwh, d: 0, u: "g por " + ap.uso, ur: "g" };
    }
    return { p, g };
  }
  function pintarCol(X, s, ap, kg) {
    const r = $("q-" + X), up = X.toUpperCase();
    r.querySelectorAll(".q-dia button").forEach((b) => {
      const d = Number(b.dataset.d), hay = qHayDia(d);
      b.setAttribute("aria-pressed", String(d === s.d)); b.disabled = !hay;
      b.title = hay ? "" : d > 0 ? "Mañana se publica sobre las 20:15" : "Sin datos de ayer";
    });
    r.querySelector('[data-paso="-1"]').disabled = !(s.h > 0 && qSlot({ d: s.d, h: s.h - 1 }, Q.len));
    r.querySelector('[data-paso="1"]').disabled = !(s.h < 23 && qSlot({ d: s.d, h: s.h + 1 }, Q.len));
    const bh = r.querySelector(".q-h");
    bh.textContent = hh(s.h);
    bh.setAttribute("aria-label", `Franja ${up}: empieza a las ${hh(s.h)}. Elegir otra hora de inicio`);
    const t0 = s.d * 24 + s.h, ya = t0 <= ahora() && ahora() < t0 + Q.len; // la franja incluye la hora actual
    $("q-" + X + "-rango").innerHTML = `${hh(s.h)}–${hh(s.h + Q.len)}` + (s.h + Q.len > 24 ? " (+1 día)" : "") + (ya ? ' <em class="hl-ya">ahora</em>' : "");
    pintarTira("q-" + X + "-tira", { pts: s.pts, lv: s.lv, aria: `Horas de la franja ${up}, coloreadas por precio. ` });
    const v = qVals(s, ap, kg);
    setN($("q-" + X + "-c"), v.p.v, v.p.d); $("q-" + X + "-cu").textContent = v.p.u;
    $("q-" + X + "-gl").hidden = !v.g; $("q-" + X + "-nd").hidden = !!v.g; $("q-" + X + "-est").hidden = !v.g;
    if (v.g) { setN($("q-" + X + "-g"), v.g.v, v.g.d); $("q-" + X + "-gu").textContent = v.g.u; }
    contar($("q-" + X));
  }
  function pintarFila(id, v, frac, gana) {
    const f = $(id);
    setN(f.querySelector(".cnt"), v.v, v.d);
    f.querySelector(".q-vu").textContent = " " + v.ur;
    f.querySelector(".q-pista i").style.setProperty("--w", String(Math.max(0, Math.min(1, frac))));
    f.classList.toggle("gana", gana);
  }

  function renderComparar() {
    const ok = !!(SO && S.datos);
    $("q-todo").hidden = !ok; $("q-aviso").hidden = ok;
    if (!ok) { $("q-aviso").textContent = !SO ? "No se pudo cargar sostenibilidad.js." : "Aún no hay precios para comparar. Conéctate a internet para cargarlos."; return; }
    if (Q.ref !== C.fechaISO(0)) { Q.ref = C.fechaISO(0); Q.a = null; Q.b = null; } // dia nuevo: vuelven los valores por defecto
    const ap = qAp();
    const A = (Q.a && qAjusta(Q.a)) || qAjusta({ d: 0, h: ahora() });
    if (!A) { $("q-todo").hidden = true; $("q-aviso").hidden = false; $("q-aviso").textContent = "Aún no hay precios suficientes para comparar."; return; }
    const cands = qCandidatas(A), mBarata = qMejor(cands, "c"), mLimpia = qMejor(cands, "g");
    const mDef = mLimpia || mBarata; // por defecto, la franja mas limpia (si no hay CO2, la mas barata)
    const B = (Q.b && qAjusta(Q.b)) || (mDef ? { d: mDef.d, h: mDef.h } : A);
    Q.vis = { a: A, b: B };
    const sa = qSlot(A, Q.len), sb = qSlot(B, Q.len);

    // controles compartidos
    document.querySelectorAll("#q-dur button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.len) === Q.len)));
    document.querySelectorAll("#q-ap .q-apb").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ap === Q.ap)));
    $("q-ap-linea").textContent = ap
      ? `${ap.nombre}: ≈ ${kwhTxt(ap.kwh)} kWh por ${ap.uso}, ${ap.h} h · orientativo${ap.corto ? " (un uso corto cuenta como 1 h)" : ""}${Q.len !== ap.h ? `. Aquí comparas franjas de ${Q.len} h.` : ""}`
      : "Por kWh: cada franja se muestra por cada kWh que consumas.";
    const nota = $("q-nota");
    nota.hidden = qHayDia(1);
    if (!nota.hidden) nota.textContent = "Mañana aún no está publicado (sobre las 20:15): por ahora solo puedes comparar ayer y hoy.";
    document.querySelectorAll("#q-cols [data-chip]").forEach((b) => {
      const m = b.dataset.chip === "barata" ? mBarata : mLimpia;
      b.disabled = !m;
      b.setAttribute("aria-pressed", String(!!m && m.d === B.d && m.h === B.h));
      b.title = m ? "" : "CO₂ no disponible";
    });

    // columnas
    const kg = !!ap && [sa, sb].some((s) => s.g !== null && s.g * ap.kwh >= 1000);
    pintarCol("a", sa, ap, kg); pintarCol("b", sb, ap, kg);

    // resultado: titular
    const fr = qFrase(sa, sb, ap);
    $("q-titular").innerHTML = fr.html + (fr.est ? " " + EST : "");
    contar($("q-titular"));

    // medidores: dos barras proporcionales (A frente a B)
    const va = qVals(sa, ap, kg), vb = qVals(sb, ap, kg);
    const sC = Math.abs(sa.c - sb.c) < 0.05 ? 0 : sa.c > sb.c ? 1 : -1; // 1: gana B
    $("q-m-precio-u").textContent = ap ? "€ por " + ap.uso : "c€/kWh";
    const mp = Math.max(va.p.v, vb.p.v) || 1;
    pintarFila("q-p-a", va.p, va.p.v / mp, sC === -1); pintarFila("q-p-b", vb.p, vb.p.v / mp, sC === 1);
    $("q-p-gana").textContent = sC === 0 ? "Mismo precio en las dos franjas" : `Más barata: franja ${sC === 1 ? "B" : "A"}`;
    const hayG = !!(va.g && vb.g);
    $("q-co-filas").hidden = !hayG; $("q-co-nd").hidden = hayG; $("q-m-co2-est").hidden = !hayG;
    $("q-m-co2-u").textContent = ap ? (hayG && kg ? "kg" : "g") + " por " + ap.uso : "g/kWh";
    if (hayG) {
      const sG = Math.abs(sa.g - sb.g) < 0.5 ? 0 : sa.g > sb.g ? 1 : -1;
      const mg = Math.max(va.g.v, vb.g.v) || 1;
      pintarFila("q-g-a", va.g, va.g.v / mg, sG === -1); pintarFila("q-g-b", vb.g, vb.g.v / mg, sG === 1);
      $("q-g-gana").textContent = sG === 0 ? "Mismo CO₂ en las dos franjas" : `Menos CO₂: franja ${sG === 1 ? "B" : "A"}`;
    } else {
      $("q-co-nd").textContent = !va.g && !vb.g ? "CO₂ no disponible en ninguna de las dos franjas: solo se compara el precio."
        : `CO₂ no disponible en la franja ${!va.g ? "A" : "B"}: solo se compara el precio.`;
    }
    contar($("q-medidores"));
    pintarMarcar(sa, sb, ap);
    $("q-pie").textContent = ap ? `Cálculo con ≈ ${kwhTxt(ap.kwh)} kWh por ${ap.uso} (orientativo; no es tu consumo real).` : "Los porcentajes se calculan respecto a la franja A.";
  }

  // ---------- hora de inicio: lista de 24 horas ----------
  function abrirHoras(side) {
    const v = Q.vis[side], ap = qAp(), dlg = $("q-hoja");
    if (!v) return;
    Q.hoja = side;
    $("q-hoja-t").textContent = `Franja ${side.toUpperCase()}: hora de inicio`;
    $("q-hoja-s").textContent = `${cap(nombreDia(C.fechaISO(v.d)))} · franjas de ${Q.len} h`;
    const fil = [];
    for (let h = 0; h < 24; h++) fil.push({ h, s: qSlot({ d: v.d, h }, Q.len) });
    const buenas = fil.filter((x) => x.s), lv = buenas.length ? niveles(buenas.map((x) => x.s.c)) : [];
    buenas.forEach((x, i) => { x.n = lv[i]; });
    $("q-hoja-l").innerHTML = fil.map(({ h, s, n }) => {
      const rg = `${hh(h)}–${hh(h + Q.len)}`;
      if (!s) return `<button type="button" class="hl" role="option" aria-selected="false" disabled><span class="hl-h">${rg}</span><span class="hl-p">sin precio</span></button>`;
      const sel = h === v.h, ya = v.d === 0 && h === ahora();
      return `<button type="button" class="hl${sel ? " on" : ""}" role="option" aria-selected="${sel}" data-h="${h}"><span class="hl-h">${rg}${ya ? ' <em class="hl-ya">ahora</em>' : ""}</span>` +
        `<span class="hl-p">${ap ? fmtN((s.c * ap.kwh) / 100, 2) + " €" : fmtN(s.c, 1) + " c€/kWh"}</span><span class="pill n-${n}">${NV[n]}</span></button>`;
    }).join("");
    if (dlg.showModal) { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
    const lista = $("q-hoja-l"), on = lista.querySelector(".on");
    lista.scrollTop = on ? Math.max(0, on.offsetTop - (lista.clientHeight - on.offsetHeight) / 2) : 0;
  }
  function cerrarHoras() { const d = $("q-hoja"); if (d.close) d.close(); else d.removeAttribute("open"); }

  function elegirAparato(id) {
    Q.ap = id;
    const ap = qAp();
    if (ap) Q.len = Math.max(1, Math.min(4, Math.round(ap.h))); // el aparato fija su ciclo tipico; se puede cambiar despues
    renderComparar();
    const c = $("q-ap"), b = c.querySelector(`[data-ap="${id}"]`);
    if (b) c.scrollLeft = b.offsetLeft - (c.clientWidth - b.offsetWidth) / 2;
  }
  function construirAparatos() {
    $("q-ap").innerHTML = [{ id: "kwh", nombre: "Por kWh" }].concat(APAR).map((a) =>
      `<button type="button" class="q-apb" data-ap="${a.id}" aria-pressed="${a.id === Q.ap}">${IC(ICONOS[a.id])}<span>${esc(a.nombre)}</span></button>`).join("");
  }
  function iniciarComparar() {
    construirAparatos();
    $("q-ap").addEventListener("click", (e) => { const b = e.target.closest("[data-ap]"); if (b) elegirAparato(b.dataset.ap); });
    $("q-dur").addEventListener("click", (e) => {
      const b = e.target.closest("[data-len]");
      if (b && !b.disabled) { Q.len = Number(b.dataset.len); renderComparar(); }
    });
    $("q-cols").addEventListener("click", (e) => {
      const t = e.target.closest("button");
      if (!t || t.disabled) return;
      if (t.id === "q-swap") {
        Q.a = Q.vis.b; Q.b = Q.vis.a;
        const c = $("q-cols"); c.classList.remove("pop"); void c.offsetWidth; c.classList.add("pop");
        renderComparar();
        return;
      }
      if (t.dataset.chip) {
        const cands = qCandidatas(Q.vis.a), m = qMejor(cands, t.dataset.chip === "barata" ? "c" : "g");
        if (m) { Q.b = { d: m.d, h: m.h }; renderComparar(); }
        return;
      }
      const col = t.closest("[data-side]");
      if (!col) return;
      const X = col.dataset.side, v = Q.vis[X];
      if (t.closest(".q-dia")) {
        const n = qAjusta({ d: Number(t.dataset.d), h: v.h });
        if (n) { Q[X] = n; renderComparar(); }
      } else if (t.dataset.paso) {
        const h = v.h + Number(t.dataset.paso);
        if (h >= 0 && h <= 23 && qSlot({ d: v.d, h }, Q.len)) { Q[X] = { d: v.d, h }; renderComparar(); }
      } else if (t.hasAttribute("data-abrir")) abrirHoras(X);
    });
    $("q-hoja-l").addEventListener("click", (e) => {
      const b = e.target.closest("[data-h]");
      if (!b || !Q.hoja) return;
      Q[Q.hoja] = { d: Q.vis[Q.hoja].d, h: Number(b.dataset.h) };
      cerrarHoras(); renderComparar();
    });
    $("q-hoja-x").onclick = cerrarHoras;
    $("q-marcar").onclick = () => { const a = Q.vis.a && qSlot(Q.vis.a, Q.len), b = Q.vis.b && qSlot(Q.vis.b, Q.len); marcar(qAp(), a, b, $("q-marcar")); };
    $("q-hoja").addEventListener("click", (e) => { if (e.target === $("q-hoja")) cerrarHoras(); });
    ["q-a-tira", "q-b-tira"].forEach((id) => { if (window.ResizeObserver) new ResizeObserver(() => tira(id)).observe($(id)); });
  }

  // ---------- VERDE ----------
  // Una pregunta, una respuesta: cual es la hora mas limpia de las proximas 12 h. Mismo lenguaje visual que Inicio (tira de horas).
  const NVV = { g: "Limpia", m: "Media", r: "Sucia" };
  const tTxt = (kg) => (kg >= 1000 ? fmtN(kg / 1000, kg < 10000 ? 1 : 0) + " t" : miles(kg) + " kg");
  const hhR = (pts, a, b) => `${diaPre(pts[a])}${hh(pts[a].h)}–${hh(pts[b - 1].h + 1)}`;

  function verdeSinCo2() {
    const cargando = S.renEstado === "cargando";
    $("v-resp").innerHTML = `<h3 class="resp-nada">${cargando ? "Calculando la estimación…" : "Ahora no podemos estimar el CO₂"}</h3>` +
      (cargando ? "" : `<p class="mini">Hace falta la previsión de viento y sol. Inténtalo de nuevo con conexión.</p>`);
    $("v-grafica").hidden = true; $("v-eq").hidden = true;
    limpiarTira("s3"); $("g3").innerHTML = ""; S.verde = null;
    const sv = $("sup-verde"); if (sv) sv.hidden = true;
  }

  function renderVerde() {
    if (!SO) return;
    let pts = aPts(ventana(0, 11).entradas);
    const k = pts.findIndex((p) => p.g === null);
    if (k >= 0) pts = pts.slice(0, k);
    const N = pts.length;
    const r = N >= 3 ? SO.referenciasVentana({ precios: pts.map((p) => p.precio), ren: pts.map((p) => p.ren), duracionH: 2 }) : null;
    if (!r || !r.hayCo2 || !r.menosContamina || !r.masContaminante) return verdeSinCo2();
    $("v-grafica").hidden = false; $("v-eq").hidden = false;
    const b = r.menosContamina, c = r.masContaminante, gNow = pts[0].g, gB = b.gKwh;
    const rangoTxt = hhR(pts, b.inicio, b.fin);
    S.verde = { pts, b, rango: rangoTxt };

    // 1) respuesta
    const pct = gNow > 0 ? Math.round((1 - gB / gNow) * 100) : 0;
    let cmp;
    if (b.inicio === 0) cmp = "Es <b>ahora</b>: aprovecha esta franja.";
    else if (pct >= 1) cmp = `Un <b>${nCnt(pct, 0)}&nbsp;%</b> menos que ahora (≈ ${nCnt(Math.round(gNow), 0)} g).`;
    else cmp = "Parecida a la de ahora.";
    $("v-resp").innerHTML = `<p class="resp-q">La hora más limpia de las próximas ${N} h</p>` +
      `<p class="resp-a"><span>${esc(rangoTxt)}</span></p>` +
      `<p class="resp-g"><b>≈ ${nCnt(Math.round(gB), 0)} g</b> CO₂/kWh ${EST}</p><p class="resp-c">${cmp}</p>`;

    // 2) tira de CO2 (mismo estilo que Inicio)
    const gs = pts.map((p) => p.g), plano = Math.max(...gs) - Math.min(...gs) < 5;
    const lv = plano ? gs.map(() => "m") : niveles(gs);
    $("s3-vista").hidden = !simple(); $("g3-det").hidden = simple();
    pintarTira("s3", { pts, lv, nv: NVV, now: 0, sel: { a: b.inicio, b: b.fin, label: "Más limpia" }, aria: "Línea de tiempo del CO₂ estimado. " });
    $("s3-cap").textContent = `Limpia o sucia: tercio de estas ${N} h con menos o más CO₂. Estimación propia.`;

    // detalle: curva de 24 h
    const w = adelante(24, true), p24 = w.pts;
    if (p24.length >= 3 && p24.every((p) => p.g !== null)) {
      const f12 = p24.slice(w.base, w.base + 12);
      let banda = null;
      if (f12.length >= 2) {
        const rr = SO.referenciasVentana({ precios: f12.map((p) => p.precio), ren: f12.map((p) => p.ren), duracionH: 2 }), bb = rr.menosContamina;
        if (bb) banda = { a: bb.inicio + w.base, b: bb.fin + w.base, label: `Más limpia ${rango(f12, bb.inicio, bb.fin)} · ≈ ${Math.round(bb.gKwh)} g/kWh` };
      }
      pintarGraf("g3", { pts: p24, y: (p) => p.g, fmtY: fmtY(0), step: p24.length > 14 ? 4 : 2, now: w.now, dim: w.dim, banda, horizonte: !w.parcial && p24.length > 12 ? 12 : 0,
        color: "co2", lectura: "g3-lectura", texto: textoPunto, cur: w.now, reinicia: "g3|" + ahora() + "|" + w.parcial, vacio: "" });
      $("g3-cap").textContent = (w.parcial ? "CO₂ estimado hoy, por hora (g/kWh). " : `CO₂ estimado por hora (g/kWh), próximas ${p24.length} h. `) + "Estimación propia, no dato oficial.";
    } else { $("g3").innerHTML = ""; $("g3-lectura").textContent = ""; $("g3-cap").textContent = ""; }

    contar($("v-resp"));
    // 3) que significa
    renderEquivalencias(pts, b, c);
  }

  function renderEquivalencias(pts, b, c) {
    const el = $("v-eq"), sv = $("sup-verde");
    const im = SO.impactoPotencial({ precios: pts.map((p) => p.precio), ren: pts.map((p) => p.ren), duracionH: 2, kwh: 1, hogares: 1000, usosDia: 1 });
    const dg = c.gKwh - b.gKwh;
    if (!im || im.anual.co2Kg === null || dg < 5) {
      el.innerHTML = `<h3>Qué significa</h3><p class="eq-frase">Entre estas horas apenas cambia el CO₂: da casi igual cuándo uses la luz.</p>`;
      if (sv) sv.hidden = true;
      return;
    }
    const eq = SO.equivalenciasReales(im.ahorroCo2KgUso);
    const mm = SO.EQUIVALENCIAS_REALES.find((e) => e.id === "madrid_murcia").valor;
    const viajes = Math.round(im.anual.km / mm);
    const vTxt = viajes < 1 ? "menos de 1 viaje" : viajes === 1 ? "1 viaje" : miles(viajes) + " viajes";
    const lav = APAR.find((a) => a.id === "lavadora"), kgLav = lav ? (dg / 1000) * lav.kwh * 156 : 0; // 3 lavados/semana x 52
    const kgTxt = (kg) => (kg < 10 ? fmtN(kg, 1) : miles(kg)) + " kg";
    // un cochecito recorre una linea: el trayecto equivalente al CO₂ ahorrado
    const coche = '<div class="ruta" aria-hidden="true"><div class="carro"><svg class="coche" viewBox="0 0 44 22" focusable="false"><path d="M3 15v-3.500c0-1 .7-1.800 1.700-2l5-1.100 4.300-4.400c.5-.5 1.200-.8 1.900-.8h9.300c.8 0 1.500.4 2 1l3.800 4.200 5.800 1.100c1 .2 1.700 1 1.700 2V15c0 .8-.7 1.500-1.500 1.500H4.500C3.700 16.500 3 15.800 3 15Z" fill="#1a5738"/><path d="M15.300 6.600h5.400v4H11.300ZM23 6.600h4.700l3.300 4H23Z" fill="#ffd23f"/><circle cx="12.500" cy="16.500" r="3.300" fill="#10281a" stroke="#fff" stroke-width="1.200"/><circle cx="33" cy="16.500" r="3.300" fill="#10281a" stroke="#fff" stroke-width="1.200"/></svg></div></div>';
    el.innerHTML = `<h3>Qué significa ${EST}</h3>` +
      `<p class="eq-frase">Mover 1 kWh de la franja más sucia a la más limpia evita <b>≈ ${nCnt(Math.round(dg), 0)} g de CO₂</b>: <b>${ctTxt(SO.fraseCoche(dg / 1000))}</b>.</p>` + coche +
      (kgLav > 0 ? `<p class="eq-frase eq-2">Si pones la lavadora a la hora más limpia 3 veces por semana durante un año, evitas <b>≈ ${ctTxt(kgTxt(kgLav))} de CO₂</b>: <b>${esc(SO.fraseArbol(kgLav))}</b>.</p>` : "") +
      `<p class="eq-frase eq-2">Si ${miles(im.hogares)} hogares lo hicieran cada día durante un año: <b>≈ ${ctTxt(tTxt(im.anual.co2Kg))} de CO₂</b>, <b>${esc(SO.fraseArbol(im.anual.co2Kg))}</b>, o ${ctTxt(vTxt)} Madrid–Murcia en coche.</p>`;
    contar(el);
    if (sv) {
      sv.hidden = false;
      sv.innerHTML = `<b>Verde:</b> ahorro por kWh = CO₂ de la franja más sucia − CO₂ de la más limpia (próximas ${pts.length} h, franjas de 2 h) = ${Math.round(c.gKwh)} − ${Math.round(b.gKwh)} = ${Math.round(dg)} g. ` +
        `Al año: ${fmtN(dg / 1000, 3)} kg × ${miles(im.hogares)} hogares × ${im.usosAlAnio} días = ${tTxt(im.anual.co2Kg)}. Coche medio y Madrid–Murcia: ver los supuestos.`;
    }
  }

  const impactoHoy = () => (S.datos && SO ? SO.impactoPotencial({ precios: S.datos.hoy, ren: S.mr[C.fechaISO(0)] || null }) : null);


  // ---------- mensajito contextual ----------
  // Como mucho una vez por sesion y una vez cada 6 h (marca de tiempo en localStorage). Sin falsa urgencia.
  function evaluarMensaje() {
    if (S.msg) { pintarMensaje(); return; }
    if (S.msgDecidido || !S.datos || !SO || S.renEstado === "cargando") return;
    S.msgDecidido = true;
    if (sesion.get("eco-msg-sesion") || Date.now() - Number(store.get("eco-msg-ts", 0)) < SEIS_H) return;
    const f12 = aPts(ventana(0, 11).entradas);
    const m = SO.mensajeContextual({ precios: f12.map((p) => p.precio), ren: f12.map((p) => p.ren), horas: f12.map((p) => p.h), impacto: impactoHoy() });
    if (!m) return;
    S.msg = m;
    store.set("eco-msg-ts", Date.now());
    sesion.set("eco-msg-sesion", String(Date.now()));
    pintarMensaje();
  }
  function pintarMensaje() {
    const el = $("mensajito"), m = S.msg;
    if (!m || S.msgCerrado) { el.hidden = true; renderSabias(); return; }
    $("mensajito-txt").textContent = m.texto;
    $("mensajito-est").hidden = !m.estimado;
    el.hidden = false;
  }

  // ---------- Telegram ----------
  const TG_OK = /^https:\/\/(t|telegram)\.me\/\S+$/i;
  function renderTelegram() {
    const ok = TG_OK.test(TELEGRAM_URL);
    $("tg-on").hidden = !ok; $("tg-off").hidden = ok;
    if (ok) $("tg-on").href = TELEGRAM_URL;
    $("tg-nota").textContent = ok ? "Un mensaje al día con la mejor hora para poner la lavadora y un dato para pensar. Se abre en Telegram."
      : "Estamos preparando el bot: el botón se activará cuando esté listo.";
    $("tg-mini").innerHTML = ok ? `<a href="${esc(TELEGRAM_URL)}" target="_blank" rel="noopener noreferrer">Recibe la hora verde cada día en Telegram</a>`
      : "Telegram: pronto podrás recibir la hora verde cada día.";
  }

  // ---------- ¿Sabías que…? (T23 / S29) ----------
  // Mensajes con datos reales de hoy (precio oficial; CO₂ estimado) y consejos sin cifras. Rota solo cada 8 s (pausable, sin rotar con movimiento reducido).
  const SAB = { i: 0, id: null, clave: "", n: 0, pausa: false, sobre: false, t: 0 };
  const SAB_MS = 8000;
  const SAB_TIPS = [
    { id: "tip-frio", html: "Lavar en frío o a baja temperatura gasta mucha menos energía: casi todo lo que consume una lavadora es calentar el agua." },
    { id: "tip-eco", html: "El programa eco tarda más, pero gasta menos energía. Si no tienes prisa, es la mejor opción." },
    { id: "tip-diferido", html: "Usa el inicio diferido: carga la lavadora o el lavavajillas y programa que arranquen en la hora verde." },
  ];
  function mensajesSabias() {
    const d = S.datos, out = [];
    if (d && SO) {
      const vals = d.hoy, im = impactoHoy(), niv = niveles(vals), h0 = ahora();
      const mn = Math.min(...vals), mx = Math.max(...vals);
      if (mn > 0 && mx / mn >= 1.2) {
        out.push({ id: "precio", est: false, html: `Hoy la hora más cara (<b>${hh(vals.indexOf(mx))}</b>) cuesta <b>${fmtN(mx / mn, 1)} veces</b> la más barata (<b>${hh(vals.indexOf(mn))}</b>): ${fmtN(mx / 10, 1)} frente a ${fmtN(mn / 10, 1)} c€/kWh.` });
      }
      if (im && im.ahorroCo2KgUso !== null && im.ahorroCo2KgUso * 1000 >= 5) {
        const g = Math.round(im.ahorroCo2KgUso * 1000), eq = SO.equivalenciasReales(im.ahorroCo2KgUso);
        if (eq) out.push({ id: "mover", est: true, html: `Mover 1 kWh de la hora más sucia a la más limpia evita <b>≈ ${g} g de CO₂</b>: ${esc(SO.fraseCoche(im.ahorroCo2KgUso))}.` });
        if (im.anual.co2Kg > 0) out.push({ id: "hogares", est: true, html: `Si ${miles(im.hogares)} hogares lo hicieran cada día durante un año: <b>≈ ${esc(tTxt(im.anual.co2Kg))} de CO₂</b>, ${esc(SO.fraseArbol(im.anual.co2Kg))}.` });
      }
      if (im && im.ahorroEurUso * 100 >= 0.5) {
        out.push({ id: "ahorro-eur", est: false, html: `Hoy, poner 1 kWh (más o menos una lavadora) en la franja barata de 2 h en vez de la cara ahorra <b>≈ ${fmtN(im.ahorroEurUso * 100, 1)} c€</b>.` });
      }
      const f12 = aPts(ventana(0, 11).entradas);
      if (f12.length >= 3 && f12.every((p) => p.g !== null)) {
        let b = 0;
        f12.forEach((p, i) => { if (p.g < f12[b].g - 1e-9) b = i; });
        const gN = f12[0].g, gB = f12[b].g;
        if (b === 0) out.push({ id: "ahora-co2", est: true, html: `Ahora es la hora más limpia de las próximas ${f12.length} h: <b>≈ ${Math.round(gN)} g de CO₂</b> por kWh.` });
        else if (gN > 0 && gB <= gN * 0.9) {
          out.push({ id: "ahora-co2", est: true, html: `Ahora la luz emite <b>≈ ${Math.round(gN)} g de CO₂</b> por kWh; a las <b>${hh(f12[b].h)}</b>${f12[b].fecha !== C.fechaISO(0) ? " (mañana)" : ""} bajará a <b>≈ ${Math.round(gB)} g</b>, un ${Math.round((1 - gB / gN) * 100)} % menos.` });
        }
      }
      // contexto: si ahora la luz esta cara, lo primero es la diferencia de precio; si no, lo de ahora; si no, el dato de CO₂
      const orden = niv[h0] === "r" ? ["precio", "ahora-co2", "mover"] : ["ahora-co2", "mover", "precio"];
      out.sort((a, b2) => (orden.indexOf(a.id) + 1 || 9) - (orden.indexOf(b2.id) + 1 || 9));
    }
    const m = S.msg && !S.msgCerrado ? S.msg.id : null; // el mensajito de arriba no se repite en la tarjeta
    const excl = { dato: ["mover", "hogares"], "dato-precio": ["ahorro-eur"], ahora: ["ahora-co2"], "mejor-co2": ["ahora-co2"], "mejor-precio": ["precio"] }[m] || [];
    return out.concat(SAB_TIPS).filter((x) => !excl.includes(x.id));
  }
  function sabActivar(k) {
    const ps = document.querySelectorAll("#sab-cuerpo .sab-msg"), ds = document.querySelectorAll("#sab-puntos button");
    SAB.i = k; SAB.id = ps[k] ? ps[k].dataset.id : null;
    ps.forEach((p, j) => { p.classList.toggle("on", j === k); p.setAttribute("aria-hidden", String(j !== k)); });
    ds.forEach((b, j) => { if (j === k) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
  }
  function sabIr(k, manual) {
    if (SAB.n < 2) return;
    $("sab-cuerpo").setAttribute("aria-live", manual ? "polite" : "off");
    sabActivar(((k % SAB.n) + SAB.n) % SAB.n);
    if (manual) sabArmar();
  }
  function sabArmar() { clearTimeout(SAB.t); SAB.t = setTimeout(sabTick, SAB_MS); }
  function sabTick() {
    if (SAB.n > 1 && !sinMov() && !SAB.pausa && !SAB.sobre && !document.hidden && S.vista === "inicio") sabIr(SAB.i + 1, false);
    sabArmar();
  }
  function renderSabias() {
    const ms = mensajesSabias(), cuerpo = $("sab-cuerpo");
    SAB.n = ms.length;
    $("sab-pausa").hidden = sinMov() || ms.length < 2;
    $("sabias").hidden = !ms.length;
    const clave = ms.map((x) => x.id + "|" + x.html).join("\n");
    if (clave === SAB.clave) return;
    SAB.clave = clave;
    let k = ms.findIndex((x) => x.id === SAB.id);
    if (k < 0) k = 0;
    cuerpo.innerHTML = ms.map((x) => `<p class="sab-msg" data-id="${x.id}">${x.html}${x.est ? " " + EST : ""}</p>`).join("");
    $("sab-puntos").innerHTML = ms.length < 2 ? "" : ms.map((x, j) => `<button type="button" data-i="${j}" aria-label="Mensaje ${j + 1} de ${ms.length}"><i></i></button>`).join("");
    sabActivar(k);
  }
  function iniciarSabias() {
    $("sab-puntos").addEventListener("click", (e) => { const b = e.target.closest("[data-i]"); if (b) sabIr(Number(b.dataset.i), true); });
    $("sab-pausa").onclick = () => {
      SAB.pausa = !SAB.pausa;
      $("sab-pausa").setAttribute("aria-pressed", String(SAB.pausa));
      $("sab-pausa").setAttribute("aria-label", SAB.pausa ? "Reanudar la rotación de mensajes" : "Pausar la rotación de mensajes");
    };
    const sec = $("sabias");
    let x0 = null;
    sec.addEventListener("touchstart", (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
    sec.addEventListener("touchend", (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 40) sabIr(SAB.i + (dx < 0 ? 1 : -1), true);
    }, { passive: true });
    sec.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") SAB.sobre = true; });
    sec.addEventListener("pointerleave", () => { SAB.sobre = false; });
    sec.addEventListener("focusin", (e) => { SAB.sobre = e.target.matches(":focus-visible"); });
    sec.addEventListener("focusout", () => { SAB.sobre = false; });
    if (mq && mq.addEventListener) mq.addEventListener("change", renderSabias);
    sabArmar();
  }

  function abrirSupuestos() {
    const dlg = $("supuestos");
    if (!$("sup-lista").children.length && SO) {
      const usadas = ["factor_ciclo_combinado", "mezcla_ren", "kg_km_coche", "kg_arbol_anio", "lavadora_kwh"].concat(SO.EQUIVALENCIAS_REALES.map((e) => "eq_" + e.id));
      $("sup-lista").innerHTML = usadas.filter((k) => SO.SUPUESTOS[k]).map((k) => {
        const s = SO.SUPUESTOS[k];
        return `<div><dt>${esc(s.etiqueta)}</dt><dd><b>${esc(typeof s.valor === "number" ? fmtN(s.valor, Number.isInteger(s.valor) ? 0 : (s.valor < 0.1 ? 3 : 2)) : s.valor)}${s.unidad ? " " + esc(s.unidad) : ""}</b><br><small>${esc(s.nota)}</small></dd></div>`;
      }).join("") + `<div><dt>Aparatos de Comparar (por uso)</dt><dd><small>Cifras típicas, no tu consumo real.</small></dd></div>` + APAR.map((a) => `<div><dt>${esc(a.nombre)}</dt><dd><b>≈ ${kwhTxt(a.kwh)} kWh por ${a.uso}, ${a.h} h</b><br><small>${esc(a.nota)}</small></dd></div>`).join("") + `<div><dt>Fuente de las renovables</dt><dd><small>${esc(SO.FUENTE_RENOVABLES)}</small></dd></div>`;
    }
    if (dlg.showModal) { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
  }

  // ---------- init ----------
  function init() {
    ["g1", "g3"].forEach(conectarGraf);
    iniciarComparar();
    try { localStorage.removeItem("eco-recordatorios"); localStorage.removeItem("eco-ntfy"); } catch (e) { /* datos de versiones anteriores: ya no se usan */ }
    renderTelegram();
    iniciarSabias();
    document.addEventListener("click", (e) => { const b = e.target.closest("[data-modo]"); if (b) setModo(b.dataset.modo); });
    ["s1", "s3"].forEach((id) => { if (window.ResizeObserver) new ResizeObserver(() => tira(id)).observe($(id)); });
    $("mensajito-x").onclick = () => {
      S.msgCerrado = true;
      const m = $("mensajito");
      if (sinMov()) { pintarMensaje(); return; }
      m.classList.add("sale"); // sale hacia arriba y luego se oculta
      setTimeout(() => { m.classList.remove("sale"); pintarMensaje(); }, 230);
    };
    $("d-semana").addEventListener("toggle", () => { if ($("d-semana").open) dibujarSpark(S.sem); });
    document.addEventListener("click", (e) => { if (e.target.closest("[data-supuestos]")) abrirSupuestos(); });
    $("sup-cerrar").onclick = () => { const d = $("supuestos"); if (d.close) d.close(); else d.removeAttribute("open"); };
    $("supuestos").addEventListener("click", (e) => { if (e.target === $("supuestos") && e.target.close) e.target.close(); });
    $("h-resumen").addEventListener("click", (e) => {
      const b = e.target.closest("[data-hm]");
      if (b) { H.alc = b.dataset.hm === "total" ? "total" : "mes"; renderHuella(); }
    });
    $("h-ej-cargar").onclick = cargarEjemplo;
    $("h-ej-borrar").onclick = borrarEjemplo;

    window.addEventListener("hashchange", () => irA(vistaDeHash()));
    irA(vistaDeHash());
    requestAnimationFrame(() => requestAnimationFrame(() => { const nb = document.querySelector(".tabbar"); if (nb) nb.classList.add("lista"); })); // el indicador solo se desliza despues de colocarse
    window.addEventListener("resize", indicador);
    if (window.ResizeObserver && $("hero")) new ResizeObserver(() => cielo()).observe($("hero"));
    setInterval(cielo, 60000);

    // Instalacion
    let evt = null;
    window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); evt = e; $("instalar").hidden = false; });
    window.addEventListener("appinstalled", () => { $("instalar").hidden = true; evt = null; toast("App instalada."); });
    $("instalar").onclick = async () => {
      if (!evt) return;
      evt.prompt();
      try { await evt.userChoice; } catch (e) { /* ignorado */ }
      evt = null; $("instalar").hidden = true;
    };
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone && !window.matchMedia("(display-mode: standalone)").matches;
    $("ios-hint").hidden = !ios;

    // Service worker solo en http(s)
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register("sw.js").catch((e) => { if (window.console) console.warn("sw", e); });
    }

    // Primera pintura con lo sincronizado, luego en directo
    const loc = locales();
    if (loc) { S.datos = loc; S.origen = "sincronizado"; }
    render();
    actualizar();
    cargarRen();
    setInterval(actualizar, 5 * 60 * 1000);
    setInterval(cargarRen, 60 * 60 * 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) actualizar(); });
    window.addEventListener("online", () => { actualizar(); cargarRen(); });
    window.addEventListener("offline", () => { S.offline = true; render(); });
    let hAnt = ahora();
    setInterval(() => { if (ahora() !== hAnt) { hAnt = ahora(); render(); } }, 30000);
  }

  init();
})();
