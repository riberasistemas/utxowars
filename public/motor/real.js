// UTXO Wars Real (DISENO_REAL.md): cada jugador trae un UTXO real suyo, oculto tras un compromiso,
// y apuesta un porcentaje de su valor. Duelo GUERRA / RETIRADA sobre un criterio al azar.
// Funciones puras: la lectura de la cadena y la verificación de firmas las hace el servidor antes.
import { CONFIG } from "./config.js";
import { copiar, terminar } from "./comun.js";

export const nombre = "real";
export const ATRIBUTOS_REAL = ["valor", "antiguedad", "comision", "script"];

// Mesa de la demo: 1 % del UTXO, entre 1 000 y 100 000 sats de juego.
export const MESA_DEMO = { pct: 1, minimo: 1_000, maximo: 100_000 };

export function apuestaPara(valor, mesa) {
  return Math.min(mesa.maximo, Math.max(mesa.minimo, Math.round((valor * mesa.pct) / 100)));
}

// Mensaje que firma el jugador. Corto, solo ASCII y sin símbolos raros, para que lo acepten
// las carteras de hardware (BitBox, Trezor, Ledger…), que lo muestran en su pantalla.
// Basta con atarlo a la partida: la firma prueba que controla la dirección del UTXO, y el
// identificador de partida (64 bits) impide reutilizarla en otra mesa.
export function mensajeAFirmar(partida) {
  return `UTXO Wars - partida ${partida.slice(0, 16)}`;
}

function valorNumerico(u, atributo) {
  return atributo === "script" ? u.rangoScript : u[atributo];
}

// 1 si gana a, -1 si gana b, 0 si empatan en todo (desempate en el mismo sentido y orden fijo).
export function compararReal(a, b, criterio) {
  const orden = [criterio.atributo, ...ATRIBUTOS_REAL.filter((x) => x !== criterio.atributo)];
  for (const atributo of orden) {
    const d = valorNumerico(a, atributo) - valorNumerico(b, atributo);
    if (d !== 0) return Math.sign(d) * criterio.sentido;
  }
  return 0;
}

export function generarCriterioReal(azar) {
  const atributo = ATRIBUTOS_REAL[Math.floor(azar.siguiente() * ATRIBUTOS_REAL.length)];
  return { atributo, sentido: azar.siguiente() < 0.5 ? 1 : -1 };
}

// Estimación de lo bueno que es un UTXO real para un criterio (0–1). Solo para el bot de práctica.
export function fuerzaReal(u, criterio) {
  const acotar = (x) => Math.min(1, Math.max(0, x));
  const p = {
    valor: acotar((Math.log10(Math.max(1, u.valor)) - 3) / 5),
    antiguedad: acotar(Math.log10(1 + u.antiguedad) / 5.5),
    comision: acotar(Math.log10(1 + u.comision) / 2.5),
    script: (u.rangoScript - 0.5) / 4,
  }[criterio.atributo];
  return criterio.sentido === 1 ? p : 1 - p;
}

export function nuevoEstado(mesa = MESA_DEMO, cfg = CONFIG) {
  return {
    modo: nombre,
    mesa,
    cfg,
    apuestaBase: mesa.maximo, // referencia para el tope de comisión
    jugadores: [null, null], // { utxo, compromiso, sal, apuesta, firma }
    criterio: null,
    decisiones: [null, null],
    aportado: [0, 0],
    historial: [],
    fin: null,
  };
}

export function fase(e) {
  if (e.fin) return "fin";
  if (!e.criterio) return "compromiso";
  return "decidir";
}

// El servidor llama a esto después de verificar el UTXO (y la firma, si la partida es firmada).
export function comprometer(estadoPrevio, jugador, { utxo, compromiso, sal, firma = null }) {
  if (fase(estadoPrevio) !== "compromiso") throw new Error("ya no se puede cambiar de UTXO");
  if (estadoPrevio.jugadores[jugador]) throw new Error("ya te has comprometido");
  const otro = estadoPrevio.jugadores[1 - jugador];
  if (otro && otro.utxo.outpoint === utxo.outpoint) throw new Error("ese UTXO ya está en la mesa");
  const e = copiar(estadoPrevio);
  const apuesta = apuestaPara(utxo.valor, e.mesa);
  e.jugadores[jugador] = { utxo, compromiso, sal, apuesta, firma };
  e.aportado[jugador] = apuesta;
  e.historial.push({ jugador, accion: "compromiso" });
  return e;
}

export function fijarCriterio(estadoPrevio, azar) {
  if (estadoPrevio.jugadores.includes(null) || estadoPrevio.criterio) throw new Error("no toca fijar el criterio");
  const e = copiar(estadoPrevio);
  e.criterio = generarCriterioReal(azar);
  return e;
}

export function acciones(estado, jugador) {
  if (fase(estado) !== "decidir" || estado.decisiones[jugador] !== null) return [];
  return ["guerra", "retirada"];
}

export function porDefecto() {
  return "retirada";
}

export function aplicar(estadoPrevio, jugador, accion) {
  if (!acciones(estadoPrevio, jugador).includes(accion)) throw new Error(`acción no permitida: ${accion}`);
  const e = copiar(estadoPrevio);
  e.decisiones[jugador] = accion;
  e.historial.push({ jugador, accion });
  if (e.decisiones.includes(null)) return e;

  const [d0, d1] = e.decisiones;
  if (d0 === "retirada" && d1 === "retirada") return terminar(e, null, { enfrentamiento: false, motivo: "retirada-doble", reparto: "devolver" });
  // Se juega por la apuesta menor de las dos (como un all-in en el póker); lo que sobra se devuelve.
  const ig = igualada(e);
  if (d0 === "guerra" && d1 === "guerra") {
    e.aportado = [2 * ig, 2 * ig];
    const r = compararReal(e.jugadores[0].utxo, e.jugadores[1].utxo, e.criterio);
    return terminar(e, r === 0 ? null : r === 1 ? 0 : 1, { enfrentamiento: true, motivo: "enfrentamiento", reparto: "proporcional" });
  }
  const valiente = d0 === "guerra" ? 0 : 1;
  e.aportado = [ig, ig];
  e.aportado[valiente] += ig;
  return terminar(e, valiente, { enfrentamiento: false, motivo: "retirada", cobrar: e.cfg.dueloComisionConRetirada });
}

export function igualada(e) {
  return Math.min(e.jugadores[0].apuesta, e.jugadores[1].apuesta);
}

// Si al destapar un UTXO ya está gastado, su dueño pierde la partida.
export function descalificar(estadoPrevio, jugador) {
  const e = copiar(estadoPrevio);
  const ig = igualada(e);
  e.aportado = [ig, ig];
  return terminar(e, 1 - jugador, { enfrentamiento: false, motivo: "utxo-gastado", cobrar: true });
}

// Antes del compromiso de los dos, si alguien no aparece: se devuelve todo.
// También si al destapar no se puede comprobar la cadena (motivo «sin-comprobar»).
export function cancelar(estadoPrevio, motivo = "cancelada") {
  const e = copiar(estadoPrevio);
  return terminar(e, null, { enfrentamiento: false, motivo, reparto: "devolver" });
}

// Lo que ve cada jugador. Del rival, nada de su UTXO ni de su apuesta (delataría el valor) hasta el final.
export function vista(estado, jugador) {
  const yo = estado.jugadores[jugador];
  const rival = estado.jugadores[1 - jugador];
  const destapado = Boolean(estado.fin?.enfrentamiento);
  return {
    modo: nombre,
    fase: fase(estado),
    mesa: estado.mesa,
    criterio: estado.criterio,
    miUtxo: yo?.utxo ?? null,
    miApuesta: yo?.apuesta ?? null,
    miCompromiso: yo?.compromiso ?? null,
    rivalComprometido: Boolean(rival),
    rivalCompromiso: rival?.compromiso ?? null,
    rivalUtxo: destapado ? rival.utxo : null,
    rivalApuesta: estado.fin ? (rival?.apuesta ?? null) : null,
    aportado: estado.fin ? estado.aportado : [jugador === 0 ? estado.aportado[0] : null, jugador === 1 ? estado.aportado[1] : null],
    miDecision: estado.decisiones[jugador],
    rivalHaDecidido: estado.decisiones[1 - jugador] !== null,
    rivalDecision: estado.fin ? estado.decisiones[1 - jugador] : null,
    acciones: acciones(estado, jugador),
    fin: estado.fin,
  };
}
