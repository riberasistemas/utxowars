// Simulador del modelo matemático: juega muchas partidas por modo entre bots
// y saca la comisión efectiva, el bote medio, la duración y el reparto de resultados.
// Uso: node sim/simular.js [partidas por modo] [perfil A] [perfil B]
// Usa el mismo motor que el servidor; el azar se calcula con node:crypto
// (mismo algoritmo HMAC que public/motor/azar.js, pero síncrono y más rápido).
import { createHmac, randomBytes } from "node:crypto";
import { azarDesdeBloques, mensajeBloque } from "../public/motor/azar.js";
import { MODOS } from "../public/motor/modos.js";
import { decidir, PERFILES } from "../public/motor/bot.js";
import { CONFIG } from "../public/motor/config.js";

const N = Number(process.argv[2] ?? 100_000);
const perfiles = [PERFILES[process.argv[3] ?? "normal"], PERFILES[process.argv[4] ?? "normal"]];
const A = CONFIG.niveles[0]; // 1 ficha = 100 céntimos

function azarRapido(nonce) {
  const clave = randomBytes(32);
  const bloques = [];
  for (let i = 0; i < 32; i++) {
    bloques.push(new Uint8Array(createHmac("sha256", clave).update(mensajeBloque("a", "b", nonce, i)).digest()));
  }
  return azarDesdeBloques(bloques);
}

function simular(nombre) {
  const m = MODOS[nombre];
  const r = { partidas: 0, apostado: 0, comision: 0, bote: 0, enfrentamientos: 0, decisiones: 0, empates: 0, ganaA: 0, motivos: {} };
  for (let n = 0; n < N; n++) {
    let e = m.nuevoEstado(m.repartirMano(azarRapido(n)), A, CONFIG);
    while (!e.fin) {
      for (const j of [0, 1]) {
        if (e.fin) break;
        const accion = decidir(m.vista(e, j), Math.random, perfiles[j]);
        if (accion !== null) e = m.aplicar(e, j, accion);
      }
    }
    r.partidas++;
    r.apostado += e.fin.bote;
    r.comision += e.fin.comision;
    r.bote += e.fin.bote;
    r.decisiones += e.historial.length;
    if (e.fin.enfrentamiento) r.enfrentamientos++;
    if (e.fin.ganador === null) r.empates++;
    if (e.fin.ganador === 0) r.ganaA++;
    r.motivos[e.fin.motivo] = (r.motivos[e.fin.motivo] ?? 0) + 1;
  }
  return r;
}

const pct = (x) => `${(100 * x).toFixed(2)} %`;
console.log(`UTXO Wars — simulación: ${N.toLocaleString("es")} partidas por modo, apuesta base A = ${A}, comisión ${CONFIG.comisionPct} % con tope ${CONFIG.comisionTopeA}A`);
console.log(`Perfiles: ${process.argv[3] ?? "normal"} contra ${process.argv[4] ?? "normal"}\n`);
for (const nombre of Object.keys(MODOS)) {
  const r = simular(nombre);
  console.log(`== ${nombre}`);
  console.log(`  comisión efectiva sobre lo apostado: ${pct(r.comision / r.apostado)}`);
  console.log(`  comisión media por partida:          ${(r.comision / r.partidas / A).toFixed(3)} A`);
  console.log(`  bote medio:                          ${(r.bote / r.partidas / A).toFixed(2)} A`);
  console.log(`  partidas con enfrentamiento:         ${pct(r.enfrentamientos / r.partidas)}`);
  console.log(`  decisiones por partida (2 jugadores): ${(r.decisiones / r.partidas).toFixed(2)}`);
  console.log(`  gana jugador A / empates:            ${pct(r.ganaA / r.partidas)} / ${pct(r.empates / r.partidas)}`);
  console.log(`  cómo terminan:                       ${Object.entries(r.motivos).map(([k, v]) => `${k} ${pct(v / r.partidas)}`).join(" · ")}\n`);
}
