// Modo Rondas (DISENO_JUEGO.md §3.2): 3 UTXOs cada uno, 3 criterios que se
// revelan de uno en uno; en cada ronda los dos juegan a la vez un UTXO sin usar.
import { generarUtxo, generarCriterios, comparar } from "./utxo.js";
import { estadoBase, copiar, terminar, comprobarAccion } from "./comun.js";

export const nombre = "rondas";
const N = 3;

export function repartirMano(azar) {
  const utxos = [[], []];
  for (const j of [0, 1]) for (let i = 0; i < N; i++) utxos[j].push(generarUtxo(azar));
  return { utxos, criterios: generarCriterios(azar, N) };
}

export function nuevoEstado(reparto, apuestaBase, cfg) {
  return {
    ...estadoBase(nombre, reparto, apuestaBase, cfg),
    ronda: 0,
    elecciones: [null, null],
    usados: [[], []],
    rondas: [], // [{ jugados: [i0, i1], resultado: 0 | 1 | null }]
    ganadas: [0, 0],
  };
}

export function acciones(estado, jugador) {
  if (estado.fin || estado.elecciones[jugador] !== null) return [];
  return [0, 1, 2].filter((i) => !estado.usados[jugador].includes(i));
}

export function porDefecto(estado, jugador) {
  return acciones(estado, jugador)[0];
}

export function aplicar(estadoPrevio, jugador, accion) {
  const indice = Number(accion);
  comprobarAccion({ acciones }, estadoPrevio, jugador, indice);
  const e = copiar(estadoPrevio);
  e.elecciones[jugador] = indice;
  e.historial.push({ jugador, accion: indice });
  if (e.elecciones.includes(null)) return e;

  const [i0, i1] = e.elecciones;
  const r = comparar(e.reparto.utxos[0][i0], e.reparto.utxos[1][i1], e.reparto.criterios[e.ronda]);
  const resultado = r === 0 ? null : r === 1 ? 0 : 1;
  if (resultado !== null) e.ganadas[resultado]++;
  e.rondas.push({ jugados: [i0, i1], resultado });
  e.usados[0].push(i0);
  e.usados[1].push(i1);
  e.elecciones = [null, null];
  e.ronda++;

  if (e.ronda < N) return e;
  const [g0, g1] = e.ganadas;
  return terminar(e, g0 === g1 ? null : g0 > g1 ? 0 : 1, { enfrentamiento: true, motivo: "enfrentamiento" });
}

export function vista(estado, jugador) {
  const rival = 1 - jugador;
  const rivalUtxos = estado.reparto.utxos[rival].map((u, i) =>
    estado.fin || estado.usados[rival].includes(i) ? u : null,
  );
  return {
    modo: nombre,
    apuestaBase: estado.apuestaBase,
    aportado: estado.aportado,
    ronda: estado.ronda,
    criterios: estado.reparto.criterios.slice(0, estado.fin ? N : estado.ronda + 1),
    misUtxos: estado.reparto.utxos[jugador],
    rivalUtxos,
    usados: estado.usados,
    rondas: estado.rondas,
    ganadas: estado.ganadas,
    miEleccion: estado.elecciones[jugador],
    rivalHaElegido: estado.elecciones[rival] !== null,
    acciones: acciones(estado, jugador),
    fin: estado.fin,
  };
}
