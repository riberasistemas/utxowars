// UTXOs de tema, criterios y comparación (DISENO_JUEGO.md §2).

export const ATRIBUTOS = ["valor", "antiguedad", "confirmaciones", "script"];

export const SCRIPTS = [
  { nombre: "Legacy", rango: 1, peso: 0.30 },
  { nombre: "SegWit", rango: 2, peso: 0.35 },
  { nombre: "Taproot", rango: 3, peso: 0.25 },
  { nombre: "Coinbase", rango: 4, peso: 0.10 },
];

const VALOR_MIN_EXP = 3; // 1 000 sats
const VALOR_RANGO_EXP = 5; // hasta 100 000 000 sats
const ANTIGUEDAD_MAX = 800_000;
const CONFIRMACIONES_MAX = 6; // 6 = «6+»

export function generarUtxo(azar) {
  const valor = Math.floor(10 ** (VALOR_MIN_EXP + VALOR_RANGO_EXP * azar.siguiente()));
  const antiguedad = Math.floor(azar.siguiente() * (ANTIGUEDAD_MAX + 1));
  const confirmaciones = 1 + Math.floor(azar.siguiente() * CONFIRMACIONES_MAX);
  const u = azar.siguiente();
  let acumulado = 0;
  let script = SCRIPTS[SCRIPTS.length - 1].nombre;
  for (const s of SCRIPTS) {
    acumulado += s.peso;
    if (u < acumulado) { script = s.nombre; break; }
  }
  return { valor, antiguedad, confirmaciones, script };
}

// Criterios con atributos distintos entre sí. sentido: 1 = gana el mayor, -1 = gana el menor.
export function generarCriterios(azar, n) {
  const libres = [...ATRIBUTOS];
  const criterios = [];
  for (let i = 0; i < n; i++) {
    const atributo = libres.splice(Math.floor(azar.siguiente() * libres.length), 1)[0];
    const sentido = azar.siguiente() < 0.5 ? 1 : -1;
    criterios.push({ atributo, sentido });
  }
  return criterios;
}

export function valorNumerico(utxo, atributo) {
  if (atributo === "script") return SCRIPTS.find((s) => s.nombre === utxo.script).rango;
  return utxo[atributo];
}

// 1 si gana a, -1 si gana b, 0 si empatan en todo.
// Desempate: los demás atributos en el mismo sentido y en el orden de ATRIBUTOS.
export function comparar(a, b, criterio) {
  const orden = [criterio.atributo, ...ATRIBUTOS.filter((x) => x !== criterio.atributo)];
  for (const atributo of orden) {
    const d = valorNumerico(a, atributo) - valorNumerico(b, atributo);
    if (d !== 0) return Math.sign(d) * criterio.sentido;
  }
  return 0;
}

// Probabilidad aproximada de que este UTXO gane a uno al azar con ese criterio
// (solo el atributo principal, empates a medias). La usan el bot y las pistas.
export function fuerza(utxo, criterio) {
  let p;
  switch (criterio.atributo) {
    case "valor":
      p = (Math.log10(utxo.valor) - VALOR_MIN_EXP) / VALOR_RANGO_EXP;
      break;
    case "antiguedad":
      p = utxo.antiguedad / ANTIGUEDAD_MAX;
      break;
    case "confirmaciones":
      p = (utxo.confirmaciones - 1) / CONFIRMACIONES_MAX + 0.5 / CONFIRMACIONES_MAX;
      break;
    case "script": {
      let menores = 0;
      let iguales = 0;
      const rango = valorNumerico(utxo, "script");
      for (const s of SCRIPTS) {
        if (s.rango < rango) menores += s.peso;
        else if (s.rango === rango) iguales += s.peso;
      }
      p = menores + iguales / 2;
      break;
    }
    default:
      throw new Error(`atributo desconocido: ${criterio.atributo}`);
  }
  p = Math.min(1, Math.max(0, p));
  return criterio.sentido === 1 ? p : 1 - p;
}
