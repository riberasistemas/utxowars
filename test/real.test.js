import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../public/motor/real.js";
import { CONFIG } from "../public/motor/config.js";

const U = (outpoint, valor, antiguedad = 100, comision = 5, script = "SegWit", rangoScript = 3) =>
  ({ outpoint, direccion: "tb1q…", valor, antiguedad, comision, script, rangoScript });

const azarFijo = (valores) => {
  let i = 0;
  return { siguiente: () => valores[i++] };
};

function preparar(u0, u1, criterio) {
  let e = R.nuevoEstado(R.MESA_DEMO, CONFIG);
  e = R.comprometer(e, 0, { utxo: u0, compromiso: "c0", sal: "s0" });
  e = R.comprometer(e, 1, { utxo: u1, compromiso: "c1", sal: "s1" });
  e = R.fijarCriterio(e, azarFijo([R.ATRIBUTOS_REAL.indexOf(criterio.atributo) / 4 + 0.01, criterio.sentido === 1 ? 0.1 : 0.9]));
  assert.deepEqual(e.criterio, criterio);
  return e;
}

test("la apuesta es el % del UTXO, entre el mínimo y el máximo de la mesa", () => {
  assert.equal(R.apuestaPara(5_000_000, R.MESA_DEMO), 50_000);
  assert.equal(R.apuestaPara(10_000, R.MESA_DEMO), 1_000); // mínimo
  assert.equal(R.apuestaPara(900_000_000, R.MESA_DEMO), 100_000); // máximo
});

test("el rival no ve ni el UTXO ni la apuesta del otro hasta el final", () => {
  const e = preparar(U("a:0", 5_000_000), U("b:1", 2_000_000), { atributo: "valor", sentido: 1 });
  const v = R.vista(e, 0);
  assert.equal(v.rivalUtxo, null);
  assert.equal(v.rivalApuesta, null);
  assert.deepEqual(v.aportado, [50_000, null]);
  assert.equal(v.rivalCompromiso, "c1");
  assert.deepEqual(R.vista(e, 1).aportado, [null, 20_000]);
});

test("no se puede jugar el mismo UTXO dos veces ni cambiarlo tras el criterio", () => {
  let e = R.nuevoEstado();
  e = R.comprometer(e, 0, { utxo: U("a:0", 1e6), compromiso: "c", sal: "s" });
  assert.throws(() => R.comprometer(e, 1, { utxo: U("a:0", 1e6), compromiso: "c", sal: "s" }), /ya está en la mesa/);
  assert.throws(() => R.comprometer(e, 0, { utxo: U("z:0", 1e6), compromiso: "c", sal: "s" }), /ya te has comprometido/);
  assert.deepEqual(R.acciones(e, 0), []); // sin criterio no se decide
});

test("guerra contra guerra: se juega por la apuesta menor, gana el mejor UTXO y paga comisión", () => {
  let e = preparar(U("a:0", 5_000_000), U("b:1", 2_000_000), { atributo: "valor", sentido: 1 });
  e = R.aplicar(e, 0, "guerra");
  e = R.aplicar(e, 1, "guerra");
  assert.equal(e.fin.ganador, 0);
  assert.equal(e.fin.bote, 4 * 20_000); // apuestas 50 000 y 20 000 → se igualan a 20 000
  assert.equal(e.fin.comision, 4_000); // 5 % de 80 000
  assert.deepEqual(e.fin.neto, [80_000 - 4_000 - 40_000, -40_000]);
  assert.deepEqual(R.vista(e, 1).rivalUtxo.outpoint, "a:0");
});

test("criterio «menor antigüedad» con desempate", () => {
  let e = preparar(U("a:0", 3e6, 500), U("b:1", 2e6, 500), { atributo: "antiguedad", sentido: -1 });
  e = R.aplicar(e, 0, "guerra");
  e = R.aplicar(e, 1, "guerra");
  // Empate en antigüedad: decide el valor, también en sentido «menor» → gana b.
  assert.equal(e.fin.ganador, 1);
});

test("guerra contra retirada: gana sin destapar y paga comisión; doble retirada devuelve", () => {
  let e = preparar(U("a:0", 1e6), U("b:1", 9e6), { atributo: "valor", sentido: 1 });
  e = R.aplicar(e, 0, "guerra");
  e = R.aplicar(e, 1, "retirada");
  assert.equal(e.fin.ganador, 0);
  assert.equal(e.fin.enfrentamiento, false);
  assert.equal(R.vista(e, 0).rivalUtxo, null);
  assert.ok(e.fin.comision > 0);
  let d = preparar(U("a:0", 1e6), U("b:1", 9e6), { atributo: "valor", sentido: 1 });
  d = R.aplicar(d, 0, "retirada");
  d = R.aplicar(d, 1, "retirada");
  assert.deepEqual(d.fin.neto, [0, 0]);
  assert.equal(d.fin.comision, 0);
});

test("descalificar a quien gastó su UTXO y cancelar una mesa a medias", () => {
  const e = preparar(U("a:0", 1e6), U("b:1", 9e6), { atributo: "valor", sentido: 1 });
  const f = R.descalificar(e, 1);
  assert.equal(f.fin.ganador, 0);
  assert.equal(f.fin.motivo, "utxo-gastado");
  let m = R.nuevoEstado();
  m = R.comprometer(m, 0, { utxo: U("a:0", 1e6), compromiso: "c", sal: "s" });
  const c = R.cancelar(m);
  assert.deepEqual(c.fin.neto, [0, 0]);
});

test("el mensaje a firmar es corto, ASCII y está atado a la partida", () => {
  const m = R.mensajeAFirmar("9f3a1c2b7d4e8f60aabbccddeeff0011");
  assert.equal(m, "UTXO Wars - partida 9f3a1c2b7d4e8f60");
  assert.match(m, /^[ -~]+$/);
  assert.ok(m.length < 64);
});

test("empate total con apuestas distintas: se juega por la menor, mitad y mitad, y se conservan las fichas", () => {
  let e = preparar(U("a:0", 5_000_000), U("b:1", 5_000_000), { atributo: "valor", sentido: 1 });
  // mismos atributos en todo: empate. Forzamos apuestas distintas cambiando la mesa del segundo.
  e.jugadores[1].apuesta = 20_000;
  e.aportado[1] = 20_000;
  e = R.aplicar(e, 0, "guerra");
  e = R.aplicar(e, 1, "guerra");
  assert.equal(e.fin.ganador, null);
  const { pagos, comision, bote } = e.fin;
  assert.equal(pagos[0] + pagos[1] + comision, bote);
  assert.equal(bote, 4 * 20_000);
  assert.ok(Math.abs(pagos[0] - pagos[1]) <= 1);
});

test("ganar nunca deja un neto negativo, sea cual sea la diferencia entre UTXOs", () => {
  for (const [v0, v1] of [[7_281_502, 130_000], [100, 10e9], [5e6, 5e6], [3e8, 1e3]]) {
    for (const [d0, d1] of [["guerra", "guerra"], ["guerra", "retirada"], ["retirada", "guerra"]]) {
      let e = preparar(U("a:0", v0, 1), U("b:1", v1, 2), { atributo: "antiguedad", sentido: 1 });
      e = R.aplicar(e, 0, d0);
      e = R.aplicar(e, 1, d1);
      const g = e.fin.ganador;
      assert.ok(e.fin.neto[g] > 0, `${v0} vs ${v1} ${d0}/${d1}: neto ${e.fin.neto[g]}`);
      assert.equal(e.fin.neto[0] + e.fin.neto[1] + e.fin.comision, 0);
    }
  }
});
