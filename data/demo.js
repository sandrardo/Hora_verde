// Hora Verde / Hora verde - datos de DEMOSTRACION (todo SIMULADO, no son datos reales de REE).
// window.DEMO (y module.exports en Node). Pensado para usarse con sostenibilidad.js (EcoSost):
//   DEMO.diaContraste   dia ilustrativo donde la hora MAS BARATA (03:00-05:00, poca renovable) y la MAS LIMPIA
//                       (13:00-15:00, mucha renovable) son distintas: al mover el deslizador salta la recomendacion.
//                       precios24 en EUR/MWh; ren24 en % (= prediccion); ren24Prediccion vs ren24Real para la grafica.
//   DEMO.usosMes        usos de ejemplo del mes con ahorro calculado con recomendarConPeso (peso 0,5, kwh/duracion de
//                       EcoSost.APARATOS) frente a la hora habitual "hora" del uso. Formato de resumenMensual/habitoDe.
//   DEMO.portales       5 portales del barrio (panelBarrio).   DEMO.clases  4 clases (modoCole).
(function (root) {
  "use strict";
  const DEMO = {
    simulado: true,
    nota: "Datos simulados con fines ilustrativos: no son datos reales de Red Eléctrica ni mediciones de nadie.",
    diaContraste: {
      simulado: true,
      nota: "Día ilustrativo inventado: la hora más barata (de madrugada) y la más limpia (a mediodía) no coinciden.",
      etiqueta: "Día de contraste (simulado)",
      precios24: [95, 80, 65, 55, 55, 62, 85, 100, 105, 100, 105, 118, 138, 168, 172, 165, 175, 210, 250, 270, 275, 240, 160, 115],
      ren24: [28, 27, 26, 25, 26, 28, 32, 38, 48, 58, 66, 72, 78, 82, 83, 79, 70, 55, 40, 30, 26, 24, 25, 27],
      ren24Prediccion: [28, 27, 26, 25, 26, 28, 32, 38, 48, 58, 66, 72, 78, 82, 83, 79, 70, 55, 40, 30, 26, 24, 25, 27],
      ren24Real: [29, 26, 26, 26, 26, 27, 34, 39, 46, 55, 68, 75, 82, 84, 82, 76, 66, 56, 43, 32, 26, 23, 26, 27],
      masBaratas: "03:00-05:00",
      masLimpias: "13:00-15:00",
    },
    usosMes: [
      { "aparatoId": "lavadora", "fecha": "2026-12-01", "hora": 19, "ahorroEur": 0.145, "ahorroCo2Kg": 0.174 },
      { "aparatoId": "lavadora", "fecha": "2026-12-02", "hora": 20, "ahorroEur": 0.13, "ahorroCo2Kg": 0.185 },
      { "aparatoId": "lavadora", "fecha": "2026-12-04", "hora": 19, "ahorroEur": 0.145, "ahorroCo2Kg": 0.174 },
      { "aparatoId": "lavadora", "fecha": "2026-12-05", "hora": 19, "ahorroEur": 0.145, "ahorroCo2Kg": 0.174 },
      { "aparatoId": "lavadora", "fecha": "2026-12-07", "hora": 20, "ahorroEur": 0.13, "ahorroCo2Kg": 0.185 },
      { "aparatoId": "lavadora", "fecha": "2026-12-08", "hora": 19, "ahorroEur": 0.145, "ahorroCo2Kg": 0.174 },
      { "aparatoId": "lavadora", "fecha": "2026-12-10", "hora": 20, "ahorroEur": 0.13, "ahorroCo2Kg": 0.185 },
      { "aparatoId": "lavadora", "fecha": "2026-12-11", "hora": 19, "ahorroEur": 0.145, "ahorroCo2Kg": 0.174 },
      { "aparatoId": "lavadora", "fecha": "2026-12-13", "hora": 21, "ahorroEur": 0.072, "ahorroCo2Kg": 0.187 },
      { "aparatoId": "lavadora", "fecha": "2026-12-14", "hora": 19, "ahorroEur": 0.145, "ahorroCo2Kg": 0.174 },
      { "aparatoId": "lavavajillas", "fecha": "2026-12-01", "hora": 21, "ahorroEur": 0.086, "ahorroCo2Kg": 0.224 },
      { "aparatoId": "lavavajillas", "fecha": "2026-12-03", "hora": 22, "ahorroEur": 0.011, "ahorroCo2Kg": 0.218 },
      { "aparatoId": "lavavajillas", "fecha": "2026-12-05", "hora": 21, "ahorroEur": 0.086, "ahorroCo2Kg": 0.224 },
      { "aparatoId": "lavavajillas", "fecha": "2026-12-08", "hora": 21, "ahorroEur": 0.086, "ahorroCo2Kg": 0.224 },
      { "aparatoId": "lavavajillas", "fecha": "2026-12-10", "hora": 22, "ahorroEur": 0.011, "ahorroCo2Kg": 0.218 },
      { "aparatoId": "lavavajillas", "fecha": "2026-12-12", "hora": 21, "ahorroEur": 0.086, "ahorroCo2Kg": 0.224 },
      { "aparatoId": "coche", "fecha": "2026-12-06", "hora": 20, "ahorroEur": 0.457, "ahorroCo2Kg": 1.269 },
      { "aparatoId": "coche", "fecha": "2026-12-09", "hora": 19, "ahorroEur": 0.728, "ahorroCo2Kg": 1.25 },
      { "aparatoId": "coche", "fecha": "2026-12-13", "hora": 20, "ahorroEur": 0.457, "ahorroCo2Kg": 1.269 },
      { "aparatoId": "termo", "fecha": "2026-12-03", "hora": 22, "ahorroEur": 0.028, "ahorroCo2Kg": 0.544 },
      { "aparatoId": "termo", "fecha": "2026-12-11", "hora": 21, "ahorroEur": 0.216, "ahorroCo2Kg": 0.561 },
    ],
    portales: [
      { portal: "Portal 1", ahorroEur: 6.4, ahorroCo2Kg: 11.2, usos: 52 },
      { portal: "Portal 3", ahorroEur: 5.1, ahorroCo2Kg: 9.8, usos: 47 },
      { portal: "Portal 5", ahorroEur: 7.2, ahorroCo2Kg: 8.9, usos: 39 },
      { portal: "Portal 7", ahorroEur: 3.8, ahorroCo2Kg: 6.1, usos: 31 },
      { portal: "Portal 9", ahorroEur: 2.9, ahorroCo2Kg: 4.7, usos: 24 },
    ],
    clases: [
      { clase: "1º A", usosDesplazados: 14 },
      { clase: "2º B", usosDesplazados: 19 },
      { clase: "3º A", usosDesplazados: 11 },
      { clase: "4º C", usosDesplazados: 17 },
    ],
  };
  if (root) root.DEMO = DEMO;
  if (typeof module !== "undefined" && module.exports) module.exports = DEMO;
})(typeof window !== "undefined" ? window : null);
