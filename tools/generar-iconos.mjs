// Hora Verde: genera icons/icon-192.png, icons/icon-512.png e icons/icon-maskable-512.png sin dependencias (PNG con node:zlib).
// Uso: node tools/generar-iconos.mjs
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const FONDO = [16, 40, 26], VERDE = [31, 157, 85], AMARILLO = [255, 210, 63];

// Logo de Hora Verde (brand/logo-mark.svg) dibujado con primitivas. Coordenadas del SVG: centro (0,0) = (256,240) de 512.
const BOMBILLA = [[-100, 56], [100, 56], [74, 124], [-74, 124]]; // cuello (el cuerpo es un circulo de radio 140 en (0,-20))
const RAYOS = [[0, -205, 0, -175], [-150, -140, -128, -118], [150, -140, 128, -118], [-190, -20, -160, -20], [190, -20, 160, -20]];

function dentroPoligono(x, y, p) {
  let d = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}
const distSegmento = (x, y, x1, y1, x2, y2) => {
  const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
};
const enRect = (x, y, x0, y0, w, h, r) => {
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r), cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  return x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h && (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
function enBombilla(x, y, grosor) {
  if ((x) ** 2 + (y + 20) ** 2 <= (140 + grosor) ** 2) return true;
  const q = BOMBILLA.map(([a, b]) => [a + Math.sign(a) * grosor, b + (b > 100 ? grosor : 0)]);
  return dentroPoligono(x, y, q);
}
// Euro: arco abierto a la derecha (anillo r 44..64 en (8,-12)) y dos barras horizontales.
function enEuro(x, y) {
  const dx = x - 8, dy = y + 12, r = Math.hypot(dx, dy);
  if (r >= 44 && r <= 64 && !(dx > 0 && Math.abs(dy) < 0.75 * dx)) return true;
  return x >= -70 && x <= 40 && ((y >= -34 && y <= -20) || (y >= -6 && y <= 8));
}

// Devuelve el color en (x,y) con x,y en 0..1, o null (transparente). maskable: fondo a sangre y logo reducido a la zona segura.
function pixel(x, y, maskable) {
  if (!maskable) {
    const r = 0.22, cx = Math.min(Math.max(x, r), 1 - r), cy = Math.min(Math.max(y, r), 1 - r);
    if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return null;
  }
  const k = maskable ? 0.74 : 0.95;
  const X = (x * 512 - 256) / k, Y = (y * 512 - 256) / k + 16;
  if (enEuro(X, Y)) return AMARILLO;
  if (enBombilla(X, Y, 0)) return VERDE;
  if (enBombilla(X, Y, 5)) return AMARILLO; // contorno
  if (enRect(X, Y, -62, 138, 124, 22, 11) || enRect(X, Y, -40, 170, 80, 20, 10)) return AMARILLO;
  if (RAYOS.some(([a, b, c, d]) => distSegmento(X, Y, a, b, c, d) <= 8)) return AMARILLO;
  return FONDO;
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(tipo, datos) {
  const len = Buffer.alloc(4); len.writeUInt32BE(datos.length);
  const td = Buffer.concat([Buffer.from(tipo, "ascii"), datos]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

export function crearPNG(tam, maskable) {
  const SS = 3; // supermuestreo SSxSS para bordes suaves
  const fila = tam * 4 + 1;
  const raw = Buffer.alloc(fila * tam);
  for (let y = 0; y < tam; y++) {
    raw[y * fila] = 0;
    for (let x = 0; x < tam; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const p = pixel((x + (sx + 0.5) / SS) / tam, (y + (sy + 0.5) / SS) / tam, maskable);
        if (p) { r += p[0]; g += p[1]; b += p[2]; a++; }
      }
      const o = y * fila + 1 + x * 4, n = SS * SS;
      raw[o] = a ? Math.round(r / a) : 0; raw[o + 1] = a ? Math.round(g / a) : 0; raw[o + 2] = a ? Math.round(b / a) : 0;
      raw[o + 3] = Math.round((a / n) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(tam, 0); ihdr.writeUInt32BE(tam, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 bits, RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = join(RAIZ, "icons");
  mkdirSync(dir, { recursive: true });
  for (const [nombre, tam, m] of [["icon-192.png", 192, false], ["icon-512.png", 512, false], ["icon-maskable-512.png", 512, true]]) {
    const buf = crearPNG(tam, m);
    writeFileSync(join(dir, nombre), buf);
    console.log(`icons/${nombre} ${tam}x${tam} ${buf.length} bytes`);
  }
}
