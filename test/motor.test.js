import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, createHash } from "node:crypto";

import { crearAzar, azarDesdeBloques, compromisoDe, mensajeBloque, semillaAlAzar } from "../public/motor/azar.js";
import { generarUtxo, generarCriterios, comparar, fuerza, ATRIBUTOS } from "../public/motor/utxo.js";
import { comisionDe, repartir } from "../public/motor/comision.js";
import { MODOS, nuevaPartida } from "../public/motor/modos.js";
import { verificarPartida } from "../public/motor/verificar.js";
import { decidir } from "../public/motor/bot.js";
import { CONFIG } from "../public/motor/config.js";

const SEMILLA = "11".repeat(32);
const SEMILLAS = ["alicia", "bruno"];

// ---------- azar ----------

test("el azar es determinista y coincide con HMAC-SHA256 calculado por otra vía", async () => {
  const a = await crearAzar(SEMILLA, ...SEMILLAS, 7);
  const b = await crearAzar(SEMILLA, ...SEMILLAS, 7);
  const xa = Array.from({ length: 50 }, () => a.siguiente());
  const xb = Array.from({ length: 50 }, () => b.siguiente());
  assert.deepEqual(xa, xb);

  const bloques = [0, 1].map((i) =>
    new Uint8Array(createHmac("sha256", Buffer.from(SEMILLA, "hex")).update(mensajeBloque(...SEMILLAS, 7, i)).digest()),
  );
  const c = azarDesdeBloques(bloques);
  assert.deepEqual(Array.from({ length: 8 }, () => c.siguiente()), xa.slice(0, 8));
});

test("cambiar cualquier semilla o el nonce cambia el azar", async () => {
  const base = (await crearAzar(SEMILLA, ...SEMILLAS, 1)).siguiente();
  assert.notEqual((await crearAzar(SEMILLA, "x", "bruno", 1)).siguiente(), base);
  assert.notEqual((await crearAzar(SEMILLA, "alicia", "x", 1)).siguiente(), base);
  assert.notEqual((await crearAzar(SEMILLA, ...SEMILLAS, 2)).siguiente(), base);
  assert.notEqual((await crearAzar("22".repeat(32), ...SEMILLAS, 1)).siguiente(), base);
});

test("los números están en [0, 1) y se reparten de forma uniforme", async () => {
  const cubos = new Array(10).fill(0);
  for (let n = 0; n < 40; n++) {
    const azar = await crearAzar(semillaAlAzar(), "a", "b", n);
    for (let i = 0; i < 128; i++) {
      const x = azar.siguiente();
      assert.ok(x >= 0 && x < 1);
      cubos[Math.floor(x * 10)]++;
    }
  }
  for (const c of cubos) assert.ok(c > 400 && c < 630, `cubo desequilibrado: ${cubos}`);
});

test("el compromiso es el SHA-256 de los bytes de la semilla", async () => {
  assert.equal(await compromisoDe(SEMILLA), createHash("sha256").update(Buffer.from(SEMILLA, "hex")).digest("hex"));
});

// ---------- UTXOs ----------

const azarFijo = (valores) => {
  let i = 0;
  return { siguiente: () => valores[i++ % valores.length] };
};

test("los UTXOs generados están dentro de rango", async () => {
  const azar = await crearAzar(SEMILLA, ...SEMILLAS, 3);
  for (let i = 0; i < 30; i++) {
    const u = generarUtxo(azar);
    assert.ok(u.valor >= 1000 && u.valor < 1e8);
    assert.ok(u.antiguedad >= 0 && u.antiguedad <= 800_000);
    assert.ok(u.confirmaciones >= 1 && u.confirmaciones <= 6);
    assert.ok(["Legacy", "SegWit", "Taproot", "Coinbase"].includes(u.script));
  }
});

test("los criterios no repiten atributo", () => {
  const criterios = generarCriterios(azarFijo([0.99, 0.2, 0.99, 0.7, 0.99, 0.1]), 3);
  assert.equal(new Set(criterios.map((c) => c.atributo)).size, 3);
  for (const c of criterios) assert.ok(ATRIBUTOS.includes(c.atributo) && [1, -1].includes(c.sentido));
});

const U = (valor, antiguedad = 100, confirmaciones = 3, script = "SegWit") => ({ valor, antiguedad, confirmaciones, script });

test("comparar respeta el sentido y desempata en el orden fijo", () => {
  assert.equal(comparar(U(5000), U(4000), { atributo: "valor", sentido: 1 }), 1);
  assert.equal(comparar(U(5000), U(4000), { atributo: "valor", sentido: -1 }), -1);
  // Empate en script: decide el valor (primero del orden), en el mismo sentido.
  assert.equal(comparar(U(5000), U(4000), { atributo: "script", sentido: 1 }), 1);
  assert.equal(comparar(U(5000), U(4000), { atributo: "script", sentido: -1 }), -1);
  // Taproot > SegWit
  assert.equal(comparar(U(1, 1, 1, "Taproot"), U(9e7, 9, 6, "SegWit"), { atributo: "script", sentido: 1 }), 1);
  assert.equal(comparar(U(5000), U(5000), { atributo: "valor", sentido: 1 }), 0);
});

test("la fuerza va de 0 a 1 y se invierte con el sentido", () => {
  const u = U(10 ** 7, 600_000, 6, "Coinbase");
  for (const atributo of ATRIBUTOS) {
    const p = fuerza(u, { atributo, sentido: 1 });
    assert.ok(p > 0.5 && p <= 1, atributo);
    assert.ok(Math.abs(p + fuerza(u, { atributo, sentido: -1 }) - 1) < 1e-12);
  }
});

// ---------- comisión ----------

test("comisión: 5 % redondeado hacia abajo y con tope de 5A", () => {
  assert.equal(comisionDe(40, 10), 2);
  assert.equal(comisionDe(39, 10), 1);
  assert.equal(comisionDe(10_000, 10), 50);
  const r = repartir(41, null, { cobrar: true, apuestaBase: 10 });
  assert.deepEqual(r, { pagos: [20, 19], comision: 2 });
  assert.deepEqual(repartir(41, 1, { cobrar: false, apuestaBase: 10 }), { pagos: [0, 41], comision: 0 });
});

// ---------- modos ----------

const conservaFichas = (fin) => fin.pagos[0] + fin.pagos[1] + fin.comision === fin.bote;

function estadoDuelo(u0, u1, criterio, A = 10) {
  return MODOS.duelo.nuevoEstado({ utxos: [[u0], [u1]], criterios: [criterio] }, A, CONFIG);
}

test("duelo: guerra contra guerra va a enfrentamiento con comisión", () => {
  let e = estadoDuelo(U(9000), U(1000), { atributo: "valor", sentido: 1 });
  e = MODOS.duelo.aplicar(e, 1, "guerra");
  assert.equal(e.fin, null);
  assert.equal(MODOS.duelo.vista(e, 0).rivalHaDecidido, true);
  assert.equal(MODOS.duelo.vista(e, 0).rivalDecision, null);
  e = MODOS.duelo.aplicar(e, 0, "guerra");
  assert.equal(e.fin.ganador, 0);
  assert.equal(e.fin.bote, 40);
  assert.equal(e.fin.comision, 2);
  assert.deepEqual(e.fin.neto, [18, -20]);
  assert.ok(conservaFichas(e.fin));
});

test("duelo: la comisión con retirada se puede apagar en la configuración", () => {
  const reparto = { utxos: [[U(1000)], [U(9000)]], criterios: [{ atributo: "valor", sentido: 1 }] };
  let e = MODOS.duelo.nuevoEstado(reparto, 10, { ...CONFIG, dueloComisionConRetirada: false });
  e = MODOS.duelo.aplicar(e, 0, "guerra");
  e = MODOS.duelo.aplicar(e, 1, "retirada");
  assert.equal(e.fin.comision, 0);
  assert.deepEqual(e.fin.neto, [10, -10]);
});

test("duelo: guerra contra retirada gana sin destapar y paga comisión", () => {
  let e = estadoDuelo(U(1000), U(9000), { atributo: "valor", sentido: 1 });
  e = MODOS.duelo.aplicar(e, 0, "guerra");
  e = MODOS.duelo.aplicar(e, 1, "retirada");
  assert.equal(e.fin.ganador, 0);
  assert.equal(e.fin.bote, 30);
  assert.equal(e.fin.comision, 1); // 5 % de 30 = 1,5 -> 1
  assert.deepEqual(e.fin.neto, [9, -10]);
  assert.ok(conservaFichas(e.fin));
  assert.equal(MODOS.duelo.vista(e, 0).rivalUtxos, null);
});

test("duelo: doble retirada devuelve las entradas", () => {
  let e = estadoDuelo(U(1000), U(9000), { atributo: "valor", sentido: 1 });
  e = MODOS.duelo.aplicar(e, 0, "retirada");
  e = MODOS.duelo.aplicar(e, 1, "retirada");
  assert.deepEqual(e.fin.neto, [0, 0]);
  assert.equal(e.fin.comision, 0);
});

test("duelo: no se puede decidir dos veces", () => {
  const e = MODOS.duelo.aplicar(estadoDuelo(U(1), U(2), { atributo: "valor", sentido: 1 }), 0, "guerra");
  assert.throws(() => MODOS.duelo.aplicar(e, 0, "retirada"), /no permitida/);
});

test("rondas: tres rondas, cada UTXO una vez, gana quien más rondas gane", () => {
  const reparto = {
    utxos: [[U(9000), U(1000), U(5000)], [U(8000), U(2000), U(4000)]],
    criterios: [{ atributo: "valor", sentido: 1 }, { atributo: "antiguedad", sentido: 1 }, { atributo: "confirmaciones", sentido: 1 }],
  };
  let e = MODOS.rondas.nuevoEstado(reparto, 10, CONFIG);
  assert.equal(MODOS.rondas.vista(e, 0).criterios.length, 1);
  e = MODOS.rondas.aplicar(e, 0, 0); // 9000 vs 8000 -> gana 0
  e = MODOS.rondas.aplicar(e, 1, 0);
  assert.deepEqual(MODOS.rondas.acciones(e, 0), [1, 2]);
  assert.deepEqual(MODOS.rondas.vista(e, 0).rivalUtxos, [U(8000), null, null]);
  assert.throws(() => MODOS.rondas.aplicar(e, 0, 0), /no permitida/);
  e = MODOS.rondas.aplicar(e, 0, 1); // empate en antigüedad y confirmaciones; desempata valor: 1000 < 2000 -> gana 1
  e = MODOS.rondas.aplicar(e, 1, 1);
  e = MODOS.rondas.aplicar(e, 0, 2); // 5000 vs 4000 -> gana 0
  e = MODOS.rondas.aplicar(e, 1, 2);
  assert.deepEqual(e.ganadas, [2, 1]);
  assert.equal(e.fin.ganador, 0);
  assert.equal(e.fin.comision, 1); // 5 % de 20
  assert.ok(conservaFichas(e.fin));
});

function estadoPoker(u0, u1, A = 10) {
  const criterios = [{ atributo: "valor", sentido: 1 }, { atributo: "antiguedad", sentido: 1 }, { atributo: "confirmaciones", sentido: 1 }];
  return MODOS.poker.nuevoEstado({ utxos: [[u0], [u1]], criterios, desempate: { atributo: "script", sentido: 1 } }, A, CONFIG);
}

test("póker: pasar y pasar en las tres calles llega al enfrentamiento", () => {
  let e = estadoPoker(U(9000, 500, 6), U(1000, 100, 1));
  for (let calle = 0; calle < 3; calle++) {
    const abre = calle % 2;
    assert.equal(e.turno, abre);
    e = MODOS.poker.aplicar(e, abre, "pasar");
    e = MODOS.poker.aplicar(e, 1 - abre, "pasar");
  }
  assert.equal(e.fin.ganador, 0);
  assert.deepEqual(e.marcador, [3, 0]);
  assert.equal(e.fin.bote, 20);
  assert.equal(e.fin.comision, 1);
});

test("póker: apuestas, subidas con tope y retirada sin comisión", () => {
  let e = estadoPoker(U(1000), U(9000));
  e = MODOS.poker.aplicar(e, 0, "apostar"); // 10
  e = MODOS.poker.aplicar(e, 1, "subir"); // 20
  e = MODOS.poker.aplicar(e, 0, "subir"); // 30
  e = MODOS.poker.aplicar(e, 1, "subir"); // 40
  assert.deepEqual(MODOS.poker.acciones(e, 0), ["igualar", "retirarse"]); // 3 subidas: tope
  e = MODOS.poker.aplicar(e, 0, "igualar");
  assert.equal(e.calle, 1);
  assert.deepEqual(e.aportado, [50, 50]);
  assert.equal(e.turno, 1);
  e = MODOS.poker.aplicar(e, 1, "apostar");
  e = MODOS.poker.aplicar(e, 0, "retirarse");
  assert.equal(e.fin.ganador, 1);
  assert.equal(e.fin.comision, 0);
  assert.deepEqual(e.fin.neto, [-50, 50]);
  assert.equal(MODOS.poker.vista(e, 1).rivalUtxos, null);
});

test("póker: la tercera calle apuesta el doble", () => {
  let e = estadoPoker(U(1000), U(9000));
  for (const calle of [0, 1]) {
    e = MODOS.poker.aplicar(e, calle % 2, "pasar");
    e = MODOS.poker.aplicar(e, 1 - (calle % 2), "pasar");
  }
  e = MODOS.poker.aplicar(e, 0, "apostar");
  assert.deepEqual(e.aportado, [30, 10]);
});

test("póker: la vista solo muestra los criterios ya revelados", () => {
  let e = estadoPoker(U(1000), U(9000));
  assert.equal(MODOS.poker.vista(e, 0).criterios.length, 1);
  e = MODOS.poker.aplicar(e, 0, "pasar");
  e = MODOS.poker.aplicar(e, 1, "pasar");
  assert.equal(MODOS.poker.vista(e, 1).criterios.length, 2);
  assert.equal(MODOS.poker.vista(e, 1).rivalUtxos, null);
});

// ---------- partidas completas, bot y verificador ----------

async function jugarConBots(nombreModo, nonce) {
  const m = MODOS[nombreModo];
  const semillaServidor = semillaAlAzar();
  const datos = { modo: nombreModo, apuestaBase: 5, semillaServidor, semillas: ["c1", "c2"], nonce };
  let e = await nuevaPartida(datos);
  for (let pasos = 0; !e.fin; pasos++) {
    assert.ok(pasos < 50, "la partida no termina");
    for (const j of [0, 1]) {
      const accion = decidir(m.vista(e, j));
      if (accion !== null && !e.fin) e = m.aplicar(e, j, accion);
    }
  }
  return { e, datos: { ...datos, compromiso: await compromisoDe(semillaServidor), historial: e.historial } };
}

for (const nombreModo of Object.keys(MODOS)) {
  test(`${nombreModo}: partidas entre bots terminan, conservan fichas y se verifican`, async () => {
    for (let n = 0; n < 60; n++) {
      const { e, datos } = await jugarConBots(nombreModo, n);
      assert.ok(conservaFichas(e.fin));
      assert.equal(e.fin.neto[0] + e.fin.neto[1] + e.fin.comision, 0);
      const v = await verificarPartida(datos);
      assert.ok(v.valida, v.errores.join("; "));
      assert.deepEqual(v.fin, e.fin);
    }
  });
}

test("el verificador detecta una semilla cambiada", async () => {
  const { datos } = await jugarConBots("duelo", 1);
  const v = await verificarPartida({ ...datos, semillaServidor: semillaAlAzar() });
  assert.equal(v.valida, false);
});

test("porDefecto devuelve siempre una acción válida", async () => {
  for (const nombreModo of Object.keys(MODOS)) {
    const m = MODOS[nombreModo];
    let e = await nuevaPartida({ modo: nombreModo, apuestaBase: 1, semillaServidor: SEMILLA, semillas: SEMILLAS, nonce: 0 });
    while (!e.fin) {
      for (const j of [0, 1]) {
        if (!e.fin && m.acciones(e, j).length) e = m.aplicar(e, j, m.porDefecto(e, j));
      }
    }
  }
});
