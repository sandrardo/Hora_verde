// Vigilante local: ejecuta la sincronizacion de forma periodica. Ctrl+C para parar.
// Cada 5 min; entre 20:00 y 23:30 (Madrid) cada 2 min hasta que aparezca mañana; con mañana presente, cada 15 min.
import { pathToFileURL } from "node:url";
import { sincronizar, horaMadrid } from "./sincronizar.mjs";

export function intervaloMs(ahora, manana) {
  const { h, m } = horaMadrid(ahora);
  const min = h * 60 + m;
  if (manana) return 15 * 60e3;
  if (min >= 20 * 60 && min <= 23 * 60 + 30) return 2 * 60e3;
  return 5 * 60e3;
}

async function main() {
  let parar = false, despertar = null;
  const salir = () => {
    if (parar) process.exit(0); // segundo Ctrl+C: salida inmediata
    parar = true;
    console.log("\nParando...");
    despertar?.();
  };
  process.on("SIGINT", salir);
  process.on("SIGTERM", salir);
  const dormir = (ms) => new Promise((r) => { const t = setTimeout(r, ms); despertar = () => { clearTimeout(t); r(); }; });
  const hora = () => new Date().toLocaleTimeString("es-ES", { timeZone: "Europe/Madrid" });
  let manana = false;
  console.log("Vigilante iniciado (Ctrl+C para parar).");
  while (!parar) {
    let linea;
    try {
      const out = await sincronizar({ log: () => {} });
      manana = out.datos.manana;
      linea = `OK · ${out.datos.dias.length} días · mañana ${manana ? "sí" : "no"}${out.nuevoManana ? " (¡nuevo!)" : ""} · ${out.escrito ? "escrito" : "sin cambios"}`;
    } catch (e) {
      linea = "ERROR · " + e.message;
    }
    const ms = intervaloMs(new Date(), manana);
    console.log(`[${hora()}] ${linea} · próxima en ${ms / 60e3} min`);
    if (!parar) await dormir(ms);
  }
  console.log("Vigilante detenido.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
