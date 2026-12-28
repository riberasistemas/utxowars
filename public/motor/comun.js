// Piezas comunes a los tres modos. Los estados son objetos planos (se guardan
// tal cual en el Durable Object); cada función devuelve un estado nuevo.
import { CONFIG } from "./config.js";
import { repartir } from "./comision.js";

export function estadoBase(modo, reparto, apuestaBase, cfg = CONFIG) {
  return {
    modo,
    apuestaBase,
    cfg,
    reparto,
    aportado: [apuestaBase, apuestaBase], // las dos entradas
    historial: [], // [{ jugador, accion }] para reproducir y verificar la partida
    fin: null,
  };
}

export const otro = (j) => 1 - j;

export function copiar(estado) {
  return structuredClone(estado);
}

export function bote(estado) {
  return estado.aportado[0] + estado.aportado[1];
}

// ganador: 0, 1 o null (empate o devolución).
// Por defecto solo se cobra comisión si hay enfrentamiento; el modo puede decidir otra cosa.
// reparto (solo sin ganador): "igual" (empate con apuestas iguales), "proporcional" (empate con
// apuestas distintas: cada uno en proporción a lo que puso) o "devolver" (cada uno recupera lo suyo).
export function terminar(estado, ganador, { enfrentamiento, motivo, cobrar = enfrentamiento, reparto = "igual" }) {
  const total = bote(estado);
  let { pagos, comision } = repartir(total, ganador, {
    cobrar,
    apuestaBase: estado.apuestaBase,
    cfg: estado.cfg,
  });
  if (ganador === null && reparto === "devolver") {
    pagos = [...estado.aportado];
    comision = 0;
  } else if (ganador === null && reparto === "proporcional") {
    const neto = total - comision;
    const p0 = Math.floor((neto * estado.aportado[0]) / total);
    pagos = [p0, neto - p0];
  }
  estado.fin = {
    ganador,
    enfrentamiento,
    motivo,
    bote: total,
    pagos,
    comision,
    neto: [pagos[0] - estado.aportado[0], pagos[1] - estado.aportado[1]],
  };
  return estado;
}

export function comprobarAccion(modulo, estado, jugador, accion) {
  if (estado.fin) throw new Error("la partida ha terminado");
  if (!modulo.acciones(estado, jugador).map(String).includes(String(accion))) {
    throw new Error(`acción no permitida: ${accion}`);
  }
}
