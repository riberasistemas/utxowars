import { test } from "node:test";
import assert from "node:assert/strict";
import { secp256k1, schnorr } from "@noble/curves/secp256k1.js";
import { base64, bech32, bech32m, createBase58check } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";

import {
  verificarBip322, verificarBip137, verificarFirma, decodificarDireccion, hashMensajeBip322,
  transaccionesBip322, sighashSegwitV0, sighashTaproot, hashMensajeClasico, hash160, concatenar, varint, hashEtiquetado,
} from "../src/bitcoin/firma.js";

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

// ---------- vectores oficiales de BIP-322 ----------
const DIR_P2WPKH = "bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l";

test("BIP-322: hash del mensaje según los vectores oficiales", () => {
  assert.equal(hex(hashMensajeBip322("")), "c90c269c4f8fcbe6880f72a721ddfbf1914268a794cbb21cfafee13770ae19f1");
  assert.equal(hex(hashMensajeBip322("Hello World")), "f0eb03b1a75ac6d9847f55c624a99169b5dccba2a31f5b23bea77ba270de0a7a");
});

test("BIP-322: firmas P2WPKH de los vectores oficiales", () => {
  const vacio = "AkcwRAIgM2gBAQqvZX15ZiysmKmQpDrG83avLIT492QBzLnQIxYCIBaTpOaD20qRlEylyxFSeEA2ba9YOixpX8z46TSDtS40ASECx/EgAxlkQpQ9hYjgGu6EBCPMVPwVIVJqO4XCsMvViHI=";
  const hola = "AkcwRAIgZRfIY3p7/DoVTty6YZbWS71bc5Vct9p9Fia83eRmw2QCICK/ENGfwLtptFluMGs2KsqoNSk89pO7F29zJLUx9a/sASECx/EgAxlkQpQ9hYjgGu6EBCPMVPwVIVJqO4XCsMvViHI=";
  assert.equal(verificarBip322(DIR_P2WPKH, "", vacio), true);
  assert.equal(verificarBip322(DIR_P2WPKH, "Hello World", hola), true);
  // Cruzadas: firma de un mensaje con el otro.
  assert.equal(verificarBip322(DIR_P2WPKH, "Hello World", vacio), false);
  assert.equal(verificarBip322(DIR_P2WPKH, "", hola), false);
});

test("BIP-322: firma Taproot del vector oficial", () => {
  const dir = "bc1ppv609nr0vr25u07u95waq5lucwfm6tde4nydujnu8npg4q75mr5sxq8lt3";
  const firma = "AUHd69PrJQEv+oKTfZ8l+WROBHuy9HKrbFCJu7U1iK2iiEy1vMU5EfMtjc+VSHM7aU0SDbak5IUZRVno2P5mjSafAQ==";
  assert.equal(verificarBip322(dir, "Hello World", firma), true);
  assert.equal(verificarBip322(dir, "Hello World!", firma), false);
});

// ---------- firmas generadas aquí (ida y vuelta) ----------
function testigo(...elementos) {
  return base64.encode(concatenar(varint(elementos.length), ...elementos.flatMap((e) => [varint(e.length), e])));
}

function firmarP2wpkh(privada, mensaje, hrp = "tb") {
  const clave = secp256k1.getPublicKey(privada, true);
  const direccion = bech32.encode(hrp, [0, ...bech32.toWords(hash160(clave))]);
  const { script } = decodificarDireccion(direccion);
  const { toSign } = transaccionesBip322(script, mensaje);
  const scriptCode = concatenar(Uint8Array.of(0x76, 0xa9, 0x14), hash160(clave), Uint8Array.of(0x88, 0xac));
  const h = sighashSegwitV0(toSign, scriptCode, 0, 1);
  const der = secp256k1.sign(h, privada, { prehash: false, format: "der" });
  return { direccion, firma: testigo(concatenar(der, Uint8Array.of(1)), clave) };
}

function firmarP2tr(privada, mensaje, hrp = "tb") {
  // Clave de salida = clave interna ajustada sin árbol de scripts (BIP-86).
  const interna = schnorr.getPublicKey(privada);
  const ajuste = hashEtiquetado("TapTweak", interna);
  const n = secp256k1.Point.Fn.ORDER;
  const P = secp256k1.Point.fromBytes(concatenar(Uint8Array.of(0x02), interna));
  let d = BigInt(`0x${hex(privada)}`);
  const Pfull = secp256k1.Point.BASE.multiply(d);
  if (Pfull.y % 2n === 1n) d = n - d;
  const t = BigInt(`0x${hex(ajuste)}`);
  const dAjustada = (d + t) % n;
  const Q = P.add(secp256k1.Point.BASE.multiply(t));
  const salida = Q.toBytes(true).slice(1);
  const direccion = bech32m.encode(hrp, [1, ...bech32m.toWords(salida)]);
  const { script } = decodificarDireccion(direccion);
  const { toSign } = transaccionesBip322(script, mensaje);
  const h = sighashTaproot(toSign, script, 0, 0);
  const privAjustada = Uint8Array.from(dAjustada.toString(16).padStart(64, "0").match(/../g), (x) => parseInt(x, 16));
  const sig = schnorr.sign(h, privAjustada);
  return { direccion, firma: testigo(sig) };
}

test("BIP-322: firmas P2WPKH y P2TR generadas aquí se verifican, y fallan si cambia algo", () => {
  for (let i = 0; i < 5; i++) {
    const priv = secp256k1.utils.randomSecretKey();
    const msg = `UTXO Wars | partida ${i} | abcd:0`;
    const w = firmarP2wpkh(priv, msg);
    assert.equal(verificarBip322(w.direccion, msg, w.firma), true);
    assert.equal(verificarBip322(w.direccion, `${msg}x`, w.firma), false);
    const t = firmarP2tr(priv, msg);
    assert.equal(verificarBip322(t.direccion, msg, t.firma), true, "taproot");
    assert.equal(verificarBip322(t.direccion, `${msg}x`, t.firma), false);
    // Firma válida, pero de otra dirección.
    const otra = firmarP2wpkh(secp256k1.utils.randomSecretKey(), msg);
    assert.equal(verificarBip322(w.direccion, msg, otra.firma), false);
  }
});

function firmarClasico(privada, mensaje, tipo) {
  const clave = secp256k1.getPublicKey(privada, true);
  const sig = secp256k1.sign(hashMensajeClasico(mensaje), privada, { prehash: false, format: "recovered" });
  const rec = sig[0];
  const base = { p2pkh: 31, p2sh: 35, p2wpkh: 39 }[tipo];
  const firma = base64.encode(concatenar(Uint8Array.of(base + rec), sig.slice(1)));
  const b58 = createBase58check(sha256);
  const direccion = {
    p2pkh: () => b58.encode(concatenar(Uint8Array.of(0x6f), hash160(clave))),
    p2sh: () => b58.encode(concatenar(Uint8Array.of(0xc4), hash160(concatenar(Uint8Array.of(0x00, 0x14), hash160(clave))))),
    p2wpkh: () => bech32.encode("tb", [0, ...bech32.toWords(hash160(clave))]),
  }[tipo]();
  return { direccion, firma };
}

test("BIP-137: firmas clásicas P2PKH, P2SH-P2WPKH y P2WPKH", () => {
  for (const tipo of ["p2pkh", "p2sh", "p2wpkh"]) {
    for (let i = 0; i < 4; i++) {
      const priv = secp256k1.utils.randomSecretKey();
      const { direccion, firma } = firmarClasico(priv, "hola UTXO Wars", tipo);
      assert.equal(verificarBip137(direccion, "hola UTXO Wars", firma), true, tipo);
      assert.equal(verificarBip137(direccion, "otra cosa", firma), false, tipo);
      assert.equal(verificarFirma(direccion, "hola UTXO Wars", firma), true, `${tipo} por verificarFirma`);
    }
  }
});

test("verificarFirma nunca lanza: entradas basura devuelven false", () => {
  assert.equal(verificarFirma("no-es-una-direccion", "m", "AAAA"), false);
  assert.equal(verificarFirma(DIR_P2WPKH, "m", "%%%"), false);
  assert.equal(verificarFirma(DIR_P2WPKH, "m", ""), false);
});

test("decodificar direcciones de mainnet, testnet y signet", () => {
  assert.equal(decodificarDireccion(DIR_P2WPKH).tipo, "p2wpkh");
  assert.equal(decodificarDireccion("bc1ppv609nr0vr25u07u95waq5lucwfm6tde4nydujnu8npg4q75mr5sxq8lt3").tipo, "p2tr");
  assert.equal(decodificarDireccion("1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2").tipo, "p2pkh");
  assert.equal(decodificarDireccion("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy").tipo, "p2sh");
  assert.equal(decodificarDireccion("tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx").red, "tb");
  assert.throws(() => decodificarDireccion("1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN3"));
});
