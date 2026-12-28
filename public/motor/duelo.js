// Modo Duelo (DISENO_JUEGO.md §3.1): un UTXO cada uno, un criterio,
// decisión simultánea GUERRA / RETIRADA.
import { generarUtxo, generarCriterios, comparar } from "./utxo.js";
import { estadoBase, copiar, terminar, comprobarAccion } from "./comun.js";

export const nombre = "duelo";

export function repartirMano(azar) {
  const utxos = [[generarUtxo(azar)], [generarUtxo(azar)]];
  return { utxos, criterios: generarCriterios(azar, 1) };
}

export function nuevoEstado(reparto, apuestaBase, cfg) {
  return { ...estadoBase(nombre, reparto, apuestaBase, cfg), decisiones: [null, null] };
}

export function acciones(estado, jugador) {
  if (estado.fin || estado.decisiones[jugador] !== null) return [];
  return ["guerra", "retirada"];
}

export function porDefecto() {
  return "retirada";
}

export function aplicar(estadoPrevio, jugador, accion) {
  comprobarAccion({ acciones }, estadoPrevio, jugador, accion);
  const e = copiar(estadoPrevio);
  e.decisiones[jugador] = accion;
  e.historial.push({ jugador, accion });
  if (e.decisiones.includes(null)) return e;

  const A = e.apuestaBase;
  const [d0, d1] = e.decisiones;
  if (d0 === "retirada" && d1 === "retirada") {
    return terminar(e, null, { enfrentamiento: false, motivo: "retirada-doble" });
  }
  if (d0 === "guerra" && d1 === "guerra") {
    e.aportado = [2 * A, 2 * A];
    const r = comparar(e.reparto.utxos[0][0], e.reparto.utxos[1][0], e.reparto.criterios[0]);
    return terminar(e, r === 0 ? null : r === 1 ? 0 : 1, { enfrentamiento: true, motivo: "enfrentamiento" });
  }
  const valiente = d0 === "guerra" ? 0 : 1;
  e.aportado[valiente] += A;
  return terminar(e, valiente, { enfrentamiento: false, motivo: "retirada", cobrar: e.cfg.dueloComisionConRetirada });
}

// Lo que puede ver cada jugador: su UTXO y el criterio; el del rival solo al destapar.
export function vista(estado, jugador) {
  const destapado = estado.fin?.enfrentamiento;
  return {
    modo: nombre,
    apuestaBase: estado.apuestaBase,
    aportado: estado.aportado,
    criterios: estado.reparto.criterios,
    misUtxos: estado.reparto.utxos[jugador],
    rivalUtxos: destapado ? estado.reparto.utxos[1 - jugador] : null,
    miDecision: estado.decisiones[jugador],
    rivalHaDecidido: estado.decisiones[1 - jugador] !== null,
    rivalDecision: estado.fin ? estado.decisiones[1 - jugador] : null,
    acciones: acciones(estado, jugador),
    fin: estado.fin,
  };
}
