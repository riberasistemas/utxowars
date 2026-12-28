// Verificador público: con los datos que se publican al final de la partida,
// cualquiera puede comprobar que el servidor no hizo trampa.
// Es el mismo código que usa el servidor para jugar.
import { compromisoDe } from "./azar.js";
import { modo, nuevaPartida } from "./modos.js";

// datos: { modo, apuestaBase, semillaServidor, compromiso, semillas: [a, b], nonce, historial }
export async function verificarPartida(datos) {
  const errores = [];
  if ((await compromisoDe(datos.semillaServidor)) !== datos.compromiso) {
    errores.push("La semilla del servidor no coincide con el compromiso publicado antes de la partida.");
  }
  const m = modo(datos.modo);
  let estado = await nuevaPartida(datos);
  for (const { jugador, accion } of datos.historial) {
    try {
      estado = m.aplicar(estado, jugador, accion);
    } catch (err) {
      errores.push(`Acción imposible en el historial (${jugador}: ${accion}): ${err.message}`);
      break;
    }
  }
  return { valida: errores.length === 0, errores, reparto: estado.reparto, fin: estado.fin };
}
