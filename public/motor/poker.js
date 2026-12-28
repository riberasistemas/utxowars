// Modo Póker (DISENO_JUEGO.md §3.3): un UTXO privado cada uno, 3 criterios
// comunitarios que se revelan calle a calle, apuestas de límite fijo.
import { ATRIBUTOS, generarUtxo, generarCriterios, comparar } from "./utxo.js";
import { estadoBase, copiar, terminar, comprobarAccion, otro } from "./comun.js";

export const nombre = "poker";
const CALLES = 3;
const abridor = (calle) => calle % 2; // A abre la 1 y la 3, B la 2

export function repartirMano(azar) {
  const utxos = [[generarUtxo(azar)], [generarUtxo(azar)]];
  const criterios = generarCriterios(azar, CALLES);
  const cuarto = ATRIBUTOS.find((a) => !criterios.some((c) => c.atributo === a));
  return { utxos, criterios, desempate: { atributo: cuarto, sentido: 1 } };
}

export function nuevoEstado(reparto, apuestaBase, cfg) {
  const e = estadoBase(nombre, reparto, apuestaBase, cfg);
  return { ...e, calle: 0, enCalle: [0, 0], subidas: 0, pases: 0, turno: abridor(0) };
}

const tamano = (e) => e.cfg.pokerApuestaA[e.calle] * e.apuestaBase;

export function acciones(estado, jugador) {
  if (estado.fin || estado.turno !== jugador) return [];
  const debe = estado.enCalle[otro(jugador)] - estado.enCalle[jugador];
  if (debe === 0) return ["pasar", "apostar"];
  const lista = ["igualar", "retirarse"];
  if (estado.subidas < estado.cfg.pokerMaxSubidas) lista.push("subir");
  return lista;
}

export function porDefecto(estado, jugador) {
  return acciones(estado, jugador).includes("pasar") ? "pasar" : "retirarse";
}

function poner(e, j, fichas) {
  e.enCalle[j] += fichas;
  e.aportado[j] += fichas;
}

function cerrarCalle(e) {
  e.calle++;
  if (e.calle === CALLES) return enfrentamiento(e);
  e.enCalle = [0, 0];
  e.subidas = 0;
  e.pases = 0;
  e.turno = abridor(e.calle);
  return e;
}

export function ganadorEnfrentamiento(reparto) {
  const [a, b] = [reparto.utxos[0][0], reparto.utxos[1][0]];
  const marcador = [0, 0];
  for (const c of reparto.criterios) {
    const r = comparar(a, b, c);
    if (r === 1) marcador[0]++;
    else if (r === -1) marcador[1]++;
  }
  if (marcador[0] !== marcador[1]) return { ganador: marcador[0] > marcador[1] ? 0 : 1, marcador };
  const r = comparar(a, b, reparto.desempate);
  return { ganador: r === 0 ? null : r === 1 ? 0 : 1, marcador, porDesempate: true };
}

function enfrentamiento(e) {
  const { ganador, marcador } = ganadorEnfrentamiento(e.reparto);
  e.marcador = marcador;
  return terminar(e, ganador, { enfrentamiento: true, motivo: "enfrentamiento" });
}

export function aplicar(estadoPrevio, jugador, accion) {
  comprobarAccion({ acciones }, estadoPrevio, jugador, accion);
  const e = copiar(estadoPrevio);
  e.historial.push({ jugador, accion, calle: e.calle });
  const rival = otro(jugador);
  switch (accion) {
    case "pasar":
      e.pases++;
      if (e.pases === 2) return cerrarCalle(e);
      e.turno = rival;
      return e;
    case "apostar":
      poner(e, jugador, tamano(e));
      e.turno = rival;
      return e;
    case "subir":
      poner(e, jugador, e.enCalle[rival] - e.enCalle[jugador] + tamano(e));
      e.subidas++;
      e.turno = rival;
      return e;
    case "igualar":
      poner(e, jugador, e.enCalle[rival] - e.enCalle[jugador]);
      return cerrarCalle(e);
    case "retirarse":
      return terminar(e, rival, { enfrentamiento: false, motivo: "retirada" });
  }
  throw new Error(`acción desconocida: ${accion}`);
}

export function vista(estado, jugador) {
  const destapado = estado.fin?.enfrentamiento;
  return {
    modo: nombre,
    apuestaBase: estado.apuestaBase,
    aportado: estado.aportado,
    calle: estado.calle,
    criterios: estado.reparto.criterios.slice(0, estado.fin ? CALLES : estado.calle + 1),
    desempate: estado.fin ? estado.reparto.desempate : null,
    misUtxos: estado.reparto.utxos[jugador],
    rivalUtxos: destapado ? estado.reparto.utxos[otro(jugador)] : null,
    enCalle: estado.enCalle,
    turno: estado.turno,
    tamanoApuesta: estado.fin ? null : tamano(estado),
    subidas: estado.subidas,
    marcador: estado.marcador ?? null,
    historial: estado.historial,
    acciones: acciones(estado, jugador),
    fin: estado.fin,
  };
}
