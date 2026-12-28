// Escaparate de las páginas comerciales: una partida de Duelo entre dos bots que se juega sola en bucle,
// para entender el juego en 10 segundos sin leer nada. Usa el motor de verdad (UTXOs, criterio,
// decisiones del bot y comisión); el azar es local porque aquí no hay nada en juego.
// Uso: <div id="escaparate" data-tipo="clasico|real"></div> + <script type="module" src="/ui/escaparate.js">
import { generarUtxo, generarCriterios, comparar, fuerza } from "../motor/utxo.js";
import { compararReal, fuerzaReal, apuestaPara, MESA_DEMO } from "../motor/real.js";
import { comisionDe } from "../motor/comision.js";
import { PERFILES } from "../motor/bot.js";
import { CONFIG } from "../motor/config.js";

const caja = document.getElementById("escaparate");
const real = caja?.dataset.tipo === "real";
const azar = { siguiente: Math.random };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const quieto = matchMedia("(prefers-reduced-motion: reduce)").matches;

const TXT = {
  es: {
    titulo: "Así se juega", jugadorA: "Jugador A", jugadorB: "Jugador B", oculto: "oculto",
    criterio: "Criterio", sorteando: "Sorteando criterio…", mayor: "gana el MAYOR", menor: "gana el MENOR",
    valor: "Valor", antiguedad: "Antigüedad", confirmaciones: "Confirmaciones", script: "Script", comision: "Tasa",
    decidiendo: "Cada jugador ve solo su UTXO y decide…", guerra: "GUERRA", retirada: "RETIRADA",
    gana: "gana", empate: "Empate: se reparte el bote", dobleRetirada: "Los dos se retiran: se devuelven las entradas",
    seRetira: "se retira: el otro se lleva el bote", bote: "Bote", casa: "Comisión de la casa", jugada: "partida", jugadas: "partidas",
    casaTotal: "comisión acumulada", bloques: "bloques", satvb: "sat/vB",
  },
  en: {
    titulo: "How it plays", jugadorA: "Player A", jugadorB: "Player B", oculto: "hidden",
    criterio: "Criterion", sorteando: "Drawing the criterion…", mayor: "HIGHEST wins", menor: "LOWEST wins",
    valor: "Value", antiguedad: "Age", confirmaciones: "Confirmations", script: "Script", comision: "Fee rate",
    decidiendo: "Each player sees only their own UTXO and decides…", guerra: "WAR", retirada: "RETREAT",
    gana: "wins", empate: "Tie: the pot is split", dobleRetirada: "Both retreat: entries are returned",
    seRetira: "retreats: the other takes the pot", bote: "Pot", casa: "House rake", jugada: "game", jugadas: "games",
    casaTotal: "rake collected", bloques: "blocks", satvb: "sat/vB",
  },
};
const idioma = () => (document.documentElement.lang === "es" ? "es" : "en");
const t = (k) => TXT[idioma()][k];
const loc = () => (idioma() === "es" ? "es-ES" : "en-GB");

// ---------- reglas de cada versión ----------
const SCRIPTS_REAL = [["Legacy", 1], ["P2SH", 2], ["SegWit", 3], ["Taproot", 4]];
function utxoReal() {
  const [script, rangoScript] = SCRIPTS_REAL[Math.floor(Math.random() * SCRIPTS_REAL.length)];
  return {
    valor: Math.floor(10 ** (4 + 4 * Math.random())),
    antiguedad: Math.floor(Math.random() ** 2 * 400_000),
    comision: Math.round((1 + Math.random() ** 2 * 80) * 10) / 10,
    script, rangoScript,
  };
}
const ATR = real ? ["valor", "antiguedad", "comision", "script"] : ["valor", "antiguedad", "confirmaciones", "script"];

function nuevaMano() {
  if (real) {
    const utxos = [utxoReal(), utxoReal()];
    const criterio = { atributo: ATR[Math.floor(Math.random() * 4)], sentido: Math.random() < 0.5 ? 1 : -1 };
    // En Real cada uno apuesta un % de su UTXO y se juega por la menor de las dos apuestas.
    const apuesta = Math.min(...utxos.map((u) => apuestaPara(u.valor, MESA_DEMO)));
    return { utxos, criterio, A: apuesta, cmp: compararReal, fz: fuerzaReal };
  }
  return { utxos: [generarUtxo(azar), generarUtxo(azar)], criterio: generarCriterios(azar, 1)[0], A: CONFIG.niveles[1], cmp: comparar, fz: fuerza };
}

function decide(mano, j) {
  const p = mano.fz(mano.utxos[j], mano.criterio) + (Math.random() - 0.5) * PERFILES.normal.ruido;
  return p > PERFILES.normal.umbralDuelo ? "guerra" : "retirada";
}

// Mismo reparto que el motor (duelo.js): guerra-guerra se enfrenta; una retirada da el bote
// al valiente (con comisión); la doble retirada devuelve las entradas.
function resolver(mano, d) {
  const A = mano.A;
  if (d[0] === "retirada" && d[1] === "retirada") return { ganador: null, bote: 2 * A, comision: 0, motivo: "doble" };
  if (d[0] === "guerra" && d[1] === "guerra") {
    const r = mano.cmp(mano.utxos[0], mano.utxos[1], mano.criterio);
    const bote = 4 * A;
    return { ganador: r === 0 ? null : r === 1 ? 0 : 1, bote, comision: comisionDe(bote, A), motivo: "duelo" };
  }
  const bote = 3 * A;
  return { ganador: d[0] === "guerra" ? 0 : 1, bote, comision: CONFIG.dueloComisionConRetirada ? comisionDe(bote, A) : 0, motivo: "retirada" };
}

// ---------- formato ----------
const n = (x, dec = 0) => x.toLocaleString(loc(), { maximumFractionDigits: dec });
function dinero(cent) {
  if (real) return `${n(cent)} sats`;
  return (cent / 100).toLocaleString(loc(), { style: "currency", currency: "EUR" });
}
function valor(u, a) {
  if (a === "valor") return `${n(u.valor)} sats`;
  if (a === "antiguedad") return `${n(u.antiguedad)} ${t("bloques")}`;
  if (a === "comision") return `${n(u.comision, 1)} ${t("satvb")}`;
  if (a === "confirmaciones") return u.confirmaciones >= 6 ? "6+" : String(u.confirmaciones);
  return u.script;
}

// ---------- pintado ----------
function carta(u, { tapada, resalta, clase = "" }) {
  const filas = ATR.map((a) => `<div class="esc-fila ${a === resalta ? "on" : ""}"><span>${t(a)}</span><b>${tapada ? "?" : valor(u, a)}</b></div>`).join("");
  return `<div class="esc-carta ${tapada ? "tapada" : ""} ${clase}"><div class="esc-sello">₿</div>${filas}</div>`;
}

const marcador = { partidas: 0, comision: 0 };

function pintar(estado) {
  const { mano, fase, d, res } = estado;
  const c = mano.criterio;
  const crit = fase === "inicio" ? `<span class="esc-pend">${t("sorteando")}</span>`
    : `<b>${t(c.atributo)}</b> · ${t(c.sentido === 1 ? "mayor" : "menor")}`;
  const decision = (j) => (d?.[j] ? `<span class="esc-dec ${d[j]}">${t(d[j])}</span>` : fase === "decidir" ? `<span class="esc-dec pensando">…</span>` : "");
  const destapa = fase === "fin" && res.motivo === "duelo";
  const clase = (j) => (fase === "fin" && res.ganador !== null ? (res.ganador === j ? "gana" : "pierde") : "");
  let linea = fase === "decidir" ? t("decidiendo") : "";
  if (fase === "fin") {
    const nom = (j) => t(j === 0 ? "jugadorA" : "jugadorB");
    if (res.motivo === "doble") linea = t("dobleRetirada");
    else if (res.motivo === "retirada") linea = `${nom(1 - res.ganador)} ${t("seRetira")}`;
    else linea = res.ganador === null ? t("empate") : `${nom(res.ganador)} ${t("gana")}`;
  }
  caja.innerHTML = `
    <div class="esc-cab"><span class="esc-vivo"></span>${t("titulo")}</div>
    <div class="esc-criterio">${t("criterio")}: ${crit}</div>
    <div class="esc-mesa">
      <div class="esc-lado"><div class="esc-nom">${t("jugadorA")} ${decision(0)}</div>${carta(mano.utxos[0], { tapada: false, resalta: fase !== "inicio" && c.atributo, clase: clase(0) })}</div>
      <div class="esc-vs">VS</div>
      <div class="esc-lado"><div class="esc-nom">${t("jugadorB")} ${decision(1)}</div>${carta(mano.utxos[1], { tapada: !destapa, resalta: fase !== "inicio" && c.atributo, clase: clase(1) })}</div>
    </div>
    <div class="esc-linea">${linea || "&nbsp;"}</div>
    <div class="esc-pie">
      <span>${t("bote")}: <b>${fase === "fin" ? dinero(res.bote) : dinero(2 * mano.A)}</b></span>
      <span>${t("casa")}: <b class="esc-casa">${fase === "fin" ? dinero(res.comision) : "—"}</b></span>
      <span>${n(marcador.partidas)} ${t(marcador.partidas === 1 ? "jugada" : "jugadas")} · ${t("casaTotal")}: <b class="esc-casa">${dinero(marcador.comision)}</b></span>
    </div>`;
}

async function bucle() {
  for (;;) {
    const mano = nuevaMano();
    pintar({ mano, fase: "inicio" });
    await esperar(1400);
    pintar({ mano, fase: "decidir", d: [null, null] });
    await esperar(1300);
    const d = [decide(mano, 0), null];
    pintar({ mano, fase: "decidir", d });
    await esperar(900);
    d[1] = decide(mano, 1);
    pintar({ mano, fase: "decidir", d });
    await esperar(1000);
    const res = resolver(mano, d);
    marcador.partidas++;
    marcador.comision += res.comision;
    pintar({ mano, fase: "fin", d, res });
    await esperar(3600);
  }
}

if (caja) {
  if (quieto) {
    // Sin animaciones: una partida terminada, fija.
    const mano = nuevaMano();
    const d = [decide(mano, 0), decide(mano, 1)];
    const res = resolver(mano, d);
    marcador.partidas = 1;
    marcador.comision = res.comision;
    pintar({ mano, fase: "fin", d, res });
  } else bucle();
}
