// Comisión y reparto del bote (DISENO_JUEGO.md §4).
import { CONFIG } from "./config.js";

export function comisionDe(bote, apuestaBase, cfg = CONFIG) {
  return Math.min(Math.floor((bote * cfg.comisionPct) / 100), cfg.comisionTopeA * apuestaBase);
}

// ganador: 0, 1 o null (empate). Devuelve lo que recibe cada jugador y la comisión.
// En un empate, la ficha impar va al jugador 0.
export function repartir(bote, ganador, { cobrar, apuestaBase, cfg = CONFIG }) {
  const comision = cobrar ? comisionDe(bote, apuestaBase, cfg) : 0;
  const neto = bote - comision;
  if (ganador === null) {
    const mitad = Math.floor(neto / 2);
    return { pagos: [neto - mitad, mitad], comision };
  }
  const pagos = [0, 0];
  pagos[ganador] = neto;
  return { pagos, comision };
}
