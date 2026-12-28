// Lectura de UTXOs reales desde una API de la cadena con el formato de mempool.space / Esplora.
// En la demo: mempool.space (signet, testnet4 o mainnet). En producción: el nodo o proveedor del casino.

export const REDES = {
  mainnet: "https://mempool.space/api",
  testnet4: "https://mempool.space/testnet4/api",
  signet: "https://mempool.space/signet/api",
};

// Rango del tipo de script para el criterio «script» (más moderno = mayor).
const RANGO_SCRIPT = { p2pkh: 1, p2sh: 2, v0_p2wpkh: 3, v0_p2wsh: 3, v1_p2tr: 4 };
const NOMBRE_SCRIPT = { p2pkh: "Legacy", p2sh: "P2SH", v0_p2wpkh: "SegWit", v0_p2wsh: "SegWit", v1_p2tr: "Taproot" };

export function separarOutpoint(texto) {
  const m = String(texto).trim().match(/^([0-9a-fA-F]{64}):(\d{1,6})$/);
  if (!m) throw new Error("formato txid:vout no válido");
  return { txid: m[1].toLowerCase(), vout: Number(m[2]) };
}

// API de reserva si la principal tarda o falla (mismo formato Esplora).
const RESERVA = { [REDES.mainnet]: "https://blockstream.info/api" };
const PLAZO_MS = 6000;

// Segundos de caché en el borde de Cloudflare según lo que se pide (fuera de Workers se ignora).
function ttlPara(ruta) {
  if (ruta.includes("/outspend/")) return 5; // gastado o no: siempre fresco
  if (ruta.endsWith("/utxo")) return 15;
  if (ruta === "/blocks/tip/height") return 20;
  return 3600; // transacciones confirmadas y bloques: no cambian
}

async function pedirUna(base, ruta, fetchFn) {
  const r = await fetchFn(`${base}${ruta}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(PLAZO_MS),
    cf: { cacheTtl: ttlPara(ruta), cacheEverything: true },
  });
  if (r.status === 404) throw Object.assign(new Error("no existe en la cadena"), { definitivo: true });
  if (r.status === 400) throw Object.assign(new Error("la API de la cadena respondió 400"), { definitivo: true });
  if (!r.ok) throw new Error(`la API de la cadena respondió ${r.status}`);
  const tipo = r.headers.get("content-type") ?? "";
  return tipo.includes("json") ? r.json() : r.text();
}

async function pedir(base, ruta, fetchFn) {
  try {
    return await pedirUna(base, ruta, fetchFn);
  } catch (err) {
    // Un 404/400 es una respuesta válida («no existe»): no se reintenta en otra API.
    if (err.definitivo || !RESERVA[base]) throw err;
    return pedirUna(RESERVA[base], ruta, fetchFn);
  }
}

// Confirmaciones mínimas en partidas firmadas: en mainnet, 3 para que una reorganización
// no cambie la antigüedad del UTXO a mitad de partida. En las redes de prueba basta con 1.
export const CONFIRMACIONES = { mainnet: 3, testnet4: 1, signet: 1 };

// Devuelve los atributos de juego de un UTXO, comprobando que existe, está confirmado y no está gastado.
export async function leerUtxo(outpoint, { red = "signet", fetchFn = fetch, base = REDES[red], minConfirmaciones = 1 } = {}) {
  const { txid, vout } = separarOutpoint(outpoint);
  const [tx, gasto, alturaTexto] = await Promise.all([
    pedir(base, `/tx/${txid}`, fetchFn),
    pedir(base, `/tx/${txid}/outspend/${vout}`, fetchFn),
    pedir(base, "/blocks/tip/height", fetchFn),
  ]);
  const salida = tx.vout?.[vout];
  if (!salida) throw new Error("esa salida no existe");
  if (!tx.status?.confirmed) throw new Error("la transacción aún no está confirmada");
  if (gasto.spent) throw new Error("ese UTXO ya está gastado");
  const tipo = salida.scriptpubkey_type;
  if (!RANGO_SCRIPT[tipo]) throw new Error(`tipo de salida no admitido: ${tipo}`);
  if (!salida.scriptpubkey_address) throw new Error("la salida no tiene dirección");
  const altura = Number(alturaTexto);
  const confirmaciones = altura - tx.status.block_height + 1;
  if (confirmaciones < minConfirmaciones) throw new Error(`ese UTXO necesita ${minConfirmaciones} confirmaciones y lleva ${confirmaciones}; espera unos minutos`);
  const vbytes = (tx.weight ?? 0) / 4;
  const esCoinbase = Boolean(tx.vin?.[0]?.is_coinbase);
  return {
    outpoint: `${txid}:${vout}`,
    direccion: salida.scriptpubkey_address,
    valor: salida.value,
    antiguedad: Math.max(0, altura - tx.status.block_height),
    comision: esCoinbase || !vbytes ? 0 : Math.round(((tx.fee ?? 0) / vbytes) * 10) / 10,
    script: NOMBRE_SCRIPT[tipo],
    rangoScript: RANGO_SCRIPT[tipo],
    alturaBloque: tx.status.block_height,
    alturaConsulta: altura,
  };
}

// Solo comprueba que sigue sin gastar (al destapar).
export async function sigueSinGastar(outpoint, { red = "signet", fetchFn = fetch, base = REDES[red] } = {}) {
  const { txid, vout } = separarOutpoint(outpoint);
  const gasto = await pedir(base, `/tx/${txid}/outspend/${vout}`, fetchFn);
  return !gasto.spent;
}

// Un UTXO real cualquiera de un bloque reciente (para el modo práctica contra el bot).
// Muchas salidas recientes ya están gastadas: se prueban varias de cada bloque, comprobando
// primero lo barato (si está gastada) y leyendo el UTXO completo solo cuando sigue vivo.
export async function utxoAlAzar({ red = "signet", fetchFn = fetch, base = REDES[red], azar = Math.random } = {}) {
  const altura = Number(await pedir(base, "/blocks/tip/height", fetchFn));
  for (let intento = 0; intento < 5; intento++) {
    // Bloques algo antiguos (y fijos durante un rato) para aprovechar la caché.
    const h = altura - 10 - Math.floor(azar() * 300);
    let txs;
    try {
      const hash = await pedir(base, `/block-height/${h}`, fetchFn);
      txs = await pedir(base, `/block/${hash}/txs/0`, fetchFn);
    } catch {
      continue;
    }
    const candidatas = txs
      .filter((tx) => !tx.vin?.[0]?.is_coinbase)
      .flatMap((tx) => tx.vout.map((s, vout) => ({ tx, s, vout })))
      .filter(({ s }) => RANGO_SCRIPT[s.scriptpubkey_type] && s.value >= 1000);
    // Barajado sencillo y hasta 6 candidatas por bloque.
    for (let i = candidatas.length - 1; i > 0; i--) {
      const j = Math.floor(azar() * (i + 1));
      [candidatas[i], candidatas[j]] = [candidatas[j], candidatas[i]];
    }
    for (const { tx, vout } of candidatas.slice(0, 6)) {
      try {
        const gasto = await pedir(base, `/tx/${tx.txid}/outspend/${vout}`, fetchFn);
        if (gasto.spent) continue;
        return await leerUtxo(`${tx.txid}:${vout}`, { base, fetchFn });
      } catch {
        // raro o fallo puntual: probamos otra
      }
    }
  }
  throw new Error("no se encontró un UTXO al azar");
}

// UTXOs confirmados de una dirección (para que el jugador elija uno sin saber su txid:vout).
export async function listarUtxosDireccion(direccion, { red = "signet", fetchFn = fetch, base = REDES[red] } = {}) {
  if (!/^[0-9a-zA-Z]{25,90}$/.test(direccion)) throw new Error("dirección no válida");
  let lista;
  try {
    lista = await pedir(base, `/address/${direccion}/utxo`, fetchFn);
  } catch (err) {
    throw new Error(err.message.includes("400") ? "dirección no válida para esta red" : err.message);
  }
  return lista
    .filter((u) => u.status?.confirmed)
    .sort((a, b) => b.value - a.value)
    .slice(0, 50)
    .map((u) => ({ txid: u.txid, vout: u.vout, value: u.value }));
}
