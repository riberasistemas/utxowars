import { test } from "node:test";
import assert from "node:assert/strict";
import { leerUtxo, REDES } from "../src/bitcoin/cadena.js";

const TXID = "ab".repeat(32);
const TX = {
  txid: TXID,
  vin: [{ is_coinbase: false }],
  vout: [{ value: 250_000, scriptpubkey_type: "v0_p2wpkh", scriptpubkey_address: "bc1qprueba" }],
  status: { confirmed: true, block_height: 900_000 },
  weight: 560,
  fee: 1_400,
};

// fetch simulado: responde según la URL y apunta a qué API se llamó.
function fetchFalso({ principalCaida = false, noExiste = false } = {}) {
  const llamadas = [];
  const fn = async (url) => {
    llamadas.push(url);
    const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
    if (principalCaida && url.startsWith(REDES.mainnet)) return new Response("caída", { status: 503 });
    if (noExiste) return new Response("Transaction not found", { status: 404 });
    if (url.endsWith("/blocks/tip/height")) return new Response("900100", { headers: { "content-type": "text/plain" } });
    if (url.includes("/outspend/")) return json({ spent: false });
    return json(TX);
  };
  return { fn, llamadas };
}

test("lee los atributos de juego de un UTXO", async () => {
  const { fn } = fetchFalso();
  const u = await leerUtxo(`${TXID}:0`, { red: "mainnet", fetchFn: fn });
  assert.equal(u.valor, 250_000);
  assert.equal(u.antiguedad, 100);
  assert.equal(u.comision, 10); // 1400 sats / 140 vB
  assert.equal(u.script, "SegWit");
});

test("si la API principal falla, usa la de reserva", async () => {
  const { fn, llamadas } = fetchFalso({ principalCaida: true });
  const u = await leerUtxo(`${TXID}:0`, { red: "mainnet", fetchFn: fn });
  assert.equal(u.valor, 250_000);
  assert.ok(llamadas.some((l) => l.startsWith("https://blockstream.info/api")));
});

test("un «no existe» no se reintenta en la API de reserva", async () => {
  const { fn, llamadas } = fetchFalso({ noExiste: true });
  await assert.rejects(leerUtxo(`${TXID}:0`, { red: "mainnet", fetchFn: fn }), /no existe/);
  assert.ok(!llamadas.some((l) => l.startsWith("https://blockstream.info/api")));
});

test("rechaza formatos de UTXO no válidos", async () => {
  const { fn } = fetchFalso();
  await assert.rejects(leerUtxo("hola", { red: "mainnet", fetchFn: fn }), /txid:vout/);
});

test("en partidas firmadas exige las confirmaciones mínimas", async () => {
  const { fn } = fetchFalso();
  // El bloque del UTXO es el 900000 y la punta el 900100: lleva 101 confirmaciones.
  await assert.rejects(leerUtxo(`${TXID}:0`, { red: "mainnet", fetchFn: fn, minConfirmaciones: 102 }), /necesita 102 confirmaciones y lleva 101/);
  const u = await leerUtxo(`${TXID}:0`, { red: "mainnet", fetchFn: fn, minConfirmaciones: 101 });
  assert.equal(u.valor, 250_000);
});
