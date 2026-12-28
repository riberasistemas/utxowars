// Bot rival de la demo y estrategias de referencia del simulador.
// Solo usa lo que vería un jugador (la vista), nunca el UTXO del rival.
import { fuerza } from "./utxo.js";

// azarPropio: función que devuelve [0, 1). Es el azar del bot como jugador, no el de la partida.
export function decidir(vista, azarPropio = Math.random, perfil = PERFILES.normal) {
  if (!vista.acciones.length) return null;
  switch (vista.modo) {
    case "duelo": {
      const p = fuerza(vista.misUtxos[0], vista.criterios[0]);
      return p + (azarPropio() - 0.5) * perfil.ruido > perfil.umbralDuelo ? "guerra" : "retirada";
    }
    case "rondas": {
      // Juega el UTXO más fuerte para el criterio de esta ronda.
      const criterio = vista.criterios[vista.ronda];
      return vista.acciones.reduce((mejor, i) =>
        fuerza(vista.misUtxos[i], criterio) > fuerza(vista.misUtxos[mejor], criterio) ? i : mejor,
      );
    }
    case "poker": {
      const media = vista.criterios.reduce((s, c) => s + fuerza(vista.misUtxos[0], c), 0) / vista.criterios.length;
      const p = media + (azarPropio() - 0.5) * perfil.ruido;
      const puede = (a) => vista.acciones.includes(a);
      if (p > perfil.umbralSubir && puede("subir")) return "subir";
      if (p > perfil.umbralSubir && puede("apostar")) return "apostar";
      if (puede("pasar")) return azarPropio() < perfil.farol ? "apostar" : "pasar";
      return p > perfil.umbralIgualar ? "igualar" : "retirarse";
    }
  }
  throw new Error(`modo desconocido: ${vista.modo}`);
}

export const PERFILES = {
  normal: { ruido: 0.15, umbralDuelo: 0.45, umbralSubir: 0.68, umbralIgualar: 0.42, farol: 0.08 },
  prudente: { ruido: 0.05, umbralDuelo: 0.6, umbralSubir: 0.8, umbralIgualar: 0.55, farol: 0 },
  agresivo: { ruido: 0.25, umbralDuelo: 0.3, umbralSubir: 0.55, umbralIgualar: 0.3, farol: 0.2 },
};
