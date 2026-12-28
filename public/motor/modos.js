// Punto de entrada del motor: los tres modos con la misma interfaz
// (repartirMano, nuevoEstado, acciones, aplicar, porDefecto, vista).
import * as duelo from "./duelo.js";
import * as rondas from "./rondas.js";
import * as poker from "./poker.js";
import { crearAzar } from "./azar.js";
import { CONFIG } from "./config.js";

export const MODOS = { duelo, rondas, poker };

export function modo(nombre) {
  const m = MODOS[nombre];
  if (!m) throw new Error(`modo desconocido: ${nombre}`);
  return m;
}

// Crea el estado inicial de una partida a partir de las semillas.
export async function nuevaPartida({ modo: nombreModo, apuestaBase, semillaServidor, semillas, nonce, cfg = CONFIG }) {
  const m = modo(nombreModo);
  const azar = await crearAzar(semillaServidor, semillas[0], semillas[1], nonce);
  return m.nuevoEstado(m.repartirMano(azar), apuestaBase, cfg);
}
