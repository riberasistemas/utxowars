// Prueba de propiedad de un UTXO: verificación de mensajes firmados.
// - BIP-322 «simple»: P2WPKH (SegWit nativo) y P2TR (Taproot, gasto por clave).
// - BIP-137 (firma clásica de «signmessage»): P2PKH, P2SH-P2WPKH y P2WPKH.
// Solo verifica; nunca toca claves privadas.
import { secp256k1, schnorr } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { base64, bech32, bech32m, createBase58check } from "@scure/base";

const base58check = createBase58check(sha256);
const enc = new TextEncoder();

// ---------- utilidades ----------
export const hash160 = (b) => ripemd160(sha256(b));
const dsha256 = (b) => sha256(sha256(b));

export function concatenar(...partes) {
  const total = partes.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let i = 0;
  for (const p of partes) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}

const iguales = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

function u32le(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
}

function u64le(n) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(n), true);
  return b;
}

export function varint(n) {
  if (n < 0xfd) return Uint8Array.of(n);
  if (n <= 0xffff) return Uint8Array.of(0xfd, n & 0xff, n >> 8);
  return concatenar(Uint8Array.of(0xfe), u32le(n));
}

const conLongitud = (b) => concatenar(varint(b.length), b);

export function hashEtiquetado(etiqueta, ...datos) {
  const h = sha256(enc.encode(etiqueta));
  return sha256(concatenar(h, h, ...datos));
}

// ---------- direcciones ----------
const RED = {
  bc: { p2pkh: 0x00, p2sh: 0x05 },
  tb: { p2pkh: 0x6f, p2sh: 0xc4 },
  bcrt: { p2pkh: 0x6f, p2sh: 0xc4 },
};

// Devuelve { tipo, programa, script, red } o lanza un error.
export function decodificarDireccion(direccion) {
  const minus = direccion.toLowerCase();
  const prefijo = Object.keys(RED).find((p) => minus.startsWith(`${p}1`));
  if (prefijo) {
    let d;
    let codificacion = "bech32";
    try {
      d = bech32.decode(minus, 120);
    } catch {
      d = bech32m.decode(minus, 120);
      codificacion = "bech32m";
    }
    const version = d.words[0];
    const programa = Uint8Array.from(bech32.fromWords(d.words.slice(1)));
    if (version === 0 && codificacion === "bech32") {
      if (programa.length === 20) return { tipo: "p2wpkh", programa, script: concatenar(Uint8Array.of(0x00, 0x14), programa), red: prefijo };
      if (programa.length === 32) return { tipo: "p2wsh", programa, script: concatenar(Uint8Array.of(0x00, 0x20), programa), red: prefijo };
    }
    if (version === 1 && codificacion === "bech32m" && programa.length === 32) {
      return { tipo: "p2tr", programa, script: concatenar(Uint8Array.of(0x51, 0x20), programa), red: prefijo };
    }
    throw new Error("dirección segwit no admitida");
  }
  const datos = base58check.decode(direccion);
  if (datos.length !== 21) throw new Error("dirección no válida");
  const [version] = datos;
  const programa = datos.slice(1);
  for (const [red, v] of Object.entries(RED)) {
    if (version === v.p2pkh) {
      return { tipo: "p2pkh", programa, script: concatenar(Uint8Array.of(0x76, 0xa9, 0x14), programa, Uint8Array.of(0x88, 0xac)), red };
    }
    if (version === v.p2sh) return { tipo: "p2sh", programa, script: concatenar(Uint8Array.of(0xa9, 0x14), programa, Uint8Array.of(0x87)), red };
  }
  throw new Error("dirección no válida");
}

// ---------- BIP-322 ----------
export const hashMensajeBip322 = (mensaje) => hashEtiquetado("BIP0322-signed-message", enc.encode(mensaje));

function serializarTx({ version, entradas, salidas, locktime }) {
  return concatenar(
    u32le(version),
    varint(entradas.length),
    ...entradas.map((e) => concatenar(e.txid, u32le(e.vout), conLongitud(e.scriptSig), u32le(e.secuencia))),
    varint(salidas.length),
    ...salidas.map((s) => concatenar(u64le(s.valor), conLongitud(s.script))),
    u32le(locktime),
  );
}

// Transacciones virtuales de BIP-322: to_spend (paga al script de la dirección) y to_sign (la gasta).
export function transaccionesBip322(script, mensaje) {
  const toSpend = {
    version: 0,
    entradas: [{ txid: new Uint8Array(32), vout: 0xffffffff, scriptSig: concatenar(Uint8Array.of(0x00, 0x20), hashMensajeBip322(mensaje)), secuencia: 0 }],
    salidas: [{ valor: 0, script }],
    locktime: 0,
  };
  const idToSpend = dsha256(serializarTx(toSpend)); // en orden interno (little-endian)
  const toSign = {
    version: 0,
    entradas: [{ txid: idToSpend, vout: 0, scriptSig: new Uint8Array(0), secuencia: 0 }],
    salidas: [{ valor: 0, script: Uint8Array.of(0x6a) }],
    locktime: 0,
  };
  return { toSpend, toSign, idToSpend };
}

// BIP-143 (SegWit v0), entrada 0, SIGHASH_ALL.
export function sighashSegwitV0(toSign, scriptCode, valor, tipoHash) {
  const e = toSign.entradas[0];
  const hashPrevouts = dsha256(concatenar(e.txid, u32le(e.vout)));
  const hashSecuencias = dsha256(u32le(e.secuencia));
  const hashSalidas = dsha256(concatenar(...toSign.salidas.map((s) => concatenar(u64le(s.valor), conLongitud(s.script)))));
  return dsha256(concatenar(
    u32le(toSign.version), hashPrevouts, hashSecuencias, e.txid, u32le(e.vout), conLongitud(scriptCode),
    u64le(valor), u32le(e.secuencia), hashSalidas, u32le(toSign.locktime), u32le(tipoHash),
  ));
}

// BIP-341 (Taproot), gasto por clave, entrada 0, SIGHASH_DEFAULT o SIGHASH_ALL.
export function sighashTaproot(toSign, scriptPrevio, valorPrevio, tipoHash) {
  const e = toSign.entradas[0];
  const msg = concatenar(
    Uint8Array.of(tipoHash), u32le(toSign.version), u32le(toSign.locktime),
    sha256(concatenar(e.txid, u32le(e.vout))),
    sha256(u64le(valorPrevio)),
    sha256(conLongitud(scriptPrevio)),
    sha256(u32le(e.secuencia)),
    sha256(concatenar(...toSign.salidas.map((s) => concatenar(u64le(s.valor), conLongitud(s.script))))),
    Uint8Array.of(0x00), // spend_type: gasto por clave, sin annex
    u32le(0), // índice de la entrada
  );
  return hashEtiquetado("TapSighash", Uint8Array.of(0x00), msg);
}

function leerPilaTestigos(bytes) {
  let i = 0;
  const leerVarint = () => {
    const p = bytes[i++];
    if (p < 0xfd) return p;
    if (p === 0xfd) { const n = bytes[i] | (bytes[i + 1] << 8); i += 2; return n; }
    throw new Error("testigo demasiado grande");
  };
  const n = leerVarint();
  const pila = [];
  for (let k = 0; k < n; k++) {
    const largo = leerVarint();
    if (i + largo > bytes.length) throw new Error("testigo truncado");
    pila.push(bytes.slice(i, i + largo));
    i += largo;
  }
  if (i !== bytes.length) throw new Error("bytes de más en el testigo");
  return pila;
}

export function verificarBip322(direccion, mensaje, firmaBase64) {
  const dir = decodificarDireccion(direccion);
  const pila = leerPilaTestigos(base64.decode(firmaBase64));
  const { toSign } = transaccionesBip322(dir.script, mensaje);

  if (dir.tipo === "p2wpkh") {
    if (pila.length !== 2) return false;
    const [firma, clave] = pila;
    if (clave.length !== 33 || !iguales(hash160(clave), dir.programa)) return false;
    const tipoHash = firma[firma.length - 1];
    if (tipoHash !== 0x01) return false;
    const scriptCode = concatenar(Uint8Array.of(0x76, 0xa9, 0x14), dir.programa, Uint8Array.of(0x88, 0xac));
    const h = sighashSegwitV0(toSign, scriptCode, 0, tipoHash);
    return secp256k1.verify(firma.slice(0, -1), h, clave, { prehash: false, format: "der", lowS: false });
  }

  if (dir.tipo === "p2tr") {
    if (pila.length !== 1) return false;
    const [firma] = pila;
    let tipoHash = 0x00;
    let sig = firma;
    if (firma.length === 65) {
      tipoHash = firma[64];
      sig = firma.slice(0, 64);
      if (tipoHash !== 0x01) return false;
    } else if (firma.length !== 64) {
      return false;
    }
    const h = sighashTaproot(toSign, dir.script, 0, tipoHash);
    return schnorr.verify(sig, h, dir.programa);
  }

  throw new Error(`BIP-322 no admitido para direcciones ${dir.tipo}`);
}

// ---------- BIP-137 (firma clásica) ----------
export function hashMensajeClasico(mensaje) {
  const prefijo = enc.encode("\x18Bitcoin Signed Message:\n");
  const m = enc.encode(mensaje);
  return dsha256(concatenar(prefijo, varint(m.length), m));
}

export function verificarBip137(direccion, mensaje, firmaBase64) {
  const dir = decodificarDireccion(direccion);
  const firma = base64.decode(firmaBase64);
  if (firma.length !== 65) return false;
  const cabecera = firma[0];
  if (cabecera < 27 || cabecera > 42) return false;
  const recuperacion = (cabecera - 27) & 3;
  const comprimida = cabecera >= 31;
  const sig = secp256k1.Signature.fromBytes(firma.slice(1), "compact").addRecoveryBit(recuperacion);
  let clave;
  try {
    clave = sig.recoverPublicKey(hashMensajeClasico(mensaje)).toBytes(comprimida);
  } catch {
    return false;
  }
  const h = hash160(clave);
  switch (dir.tipo) {
    case "p2pkh":
      return iguales(h, dir.programa);
    case "p2sh":
      // P2SH-P2WPKH: el script de canje es 0014<hash160(clave)>
      return comprimida && iguales(hash160(concatenar(Uint8Array.of(0x00, 0x14), h)), dir.programa);
    case "p2wpkh":
      return comprimida && iguales(h, dir.programa);
    default:
      return false;
  }
}

// Punto de entrada: decide el formato por la propia firma.
export function verificarFirma(direccion, mensaje, firmaBase64) {
  try {
    const bytes = base64.decode(firmaBase64.trim());
    const tipo = decodificarDireccion(direccion).tipo;
    // Una firma BIP-137 son 65 bytes con cabecera 27–42; un testigo BIP-322 empieza por el número de elementos (1 o 2).
    if (bytes.length === 65 && bytes[0] >= 27 && bytes[0] <= 42) return verificarBip137(direccion, mensaje, firmaBase64.trim());
    if (tipo === "p2wpkh" || tipo === "p2tr") return verificarBip322(direccion, mensaje, firmaBase64.trim());
    return false;
  } catch {
    return false;
  }
}
