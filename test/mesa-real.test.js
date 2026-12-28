// Seguridad de la mesa real fuera de Cloudflare: candado de UTXOs y destape sin cadena.
// «cloudflare:workers» no existe en Node: se sustituye por una clase mínima.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import * as R from "../public/motor/real.js";
import { CONFIG } from "../public/motor/config.js";

registerHooks({
  resolve: (especificador, contexto, siguiente) =>
    especificador === "cloudflare:workers" ? { url: "data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }", shortCircuit: true } : siguiente(especificador, contexto),
});
const { MesaReal } = await import("../src/mesa-real.js");
const { Candados } = await import("../src/candados.js");

function almacen() {
  const m = new Map();
  return { get: async (k) => m.get(k), put: async (k, v) => m.set(k, v), delete: async (k) => m.delete(k), deleteAlarm: async () => {}, setAlarm: async () => {} };
}

const candados = new Candados({ storage: almacen() }, {});
const env = { CANDADOS: { idFromName: () => "utxos", get: () => candados } };
const OP0 = `${"aa".repeat(32)}:0`;
const OP1 = `${"bb".repeat(32)}:1`;

test("un UTXO solo puede estar en una partida a la vez y se libera al soltarlo", async () => {
  assert.equal(await candados.tomar(OP0, "partida-1"), true);
  assert.equal(await candados.tomar(OP0, "partida-1"), true); // la misma partida puede volver a pedirlo
  assert.equal(await candados.tomar(OP0, "partida-2"), false);
  await candados.soltar(OP0, "partida-2"); // otra partida no puede soltarlo
  assert.equal(await candados.tomar(OP0, "partida-2"), false);
  await candados.soltar(OP0, "partida-1");
  assert.equal(await candados.tomar(OP0, "partida-2"), true);
  await candados.soltar(OP0, "partida-2");
});

// Mesa firmada con los dos UTXOs comprometidos, criterio fijado y el jugador 0 ya en GUERRA.
function mesaEnDecision() {
  const U = (outpoint, valor) => ({ outpoint, direccion: "tb1q…", valor, antiguedad: 100, comision: 5, script: "SegWit", rangoScript: 3 });
  let e = R.nuevoEstado(R.MESA_DEMO, CONFIG);
  e = R.comprometer(e, 0, { utxo: U(OP0, 5_000_000), compromiso: "c0", sal: "s0" });
  e = R.comprometer(e, 1, { utxo: U(OP1, 2_000_000), compromiso: "c1", sal: "s1" });
  let i = 0;
  e = R.fijarCriterio(e, { siguiente: () => [0.01, 0.1][i++] });
  e = R.aplicar(e, 0, "guerra");
  const mesa = new MesaReal({ id: { toString: () => "partida-x" }, storage: almacen() }, env);
  mesa.meta = { red: "signet", practica: false, plazos: [null, null], candados: [OP0, OP1] };
  mesa.juego = e;
  return mesa;
}

test("si la cadena no responde al destapar, la partida se anula y se devuelve todo", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("caída", { status: 503 }));
  const mesa = mesaEnDecision();
  const aportado = [...mesa.juego.aportado];
  await mesa.aplicar(1, "guerra");
  assert.equal(mesa.juego.fin.motivo, "sin-comprobar");
  assert.equal(mesa.juego.fin.enfrentamiento, false);
  assert.deepEqual(mesa.juego.fin.pagos, aportado);
  assert.equal(mesa.juego.fin.comision, 0);
});

test("si la cadena confirma que siguen sin gastar, se destapa con normalidad", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ spent: false }), { headers: { "content-type": "application/json" } }));
  const mesa = mesaEnDecision();
  await mesa.aplicar(1, "guerra");
  assert.equal(mesa.juego.fin.motivo, "enfrentamiento");
});

test("al terminar, la mesa suelta sus candados", async () => {
  const mesa = mesaEnDecision();
  for (const o of mesa.meta.candados) await candados.tomar(o, "partida-x");
  mesa.juego = R.cancelar(mesa.juego);
  await mesa.programar();
  assert.deepEqual(mesa.meta.candados, []);
  assert.equal(await candados.tomar(OP0, "otra"), true);
  assert.equal(await candados.tomar(OP1, "otra"), true);
});
