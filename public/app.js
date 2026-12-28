// UTXO Wars — cliente de la demo. Sin dependencias: módulos ES y el mismo motor que el servidor.
import { CONFIG } from "./motor/config.js";
import { semillaAlAzar } from "./motor/azar.js";
import { verificarPartida } from "./motor/verificar.js";
import { comparar, fuerza } from "./motor/utxo.js";
import { MESA_DEMO, mensajeAFirmar, compararReal, fuerzaReal, generarCriterioReal } from "./motor/real.js";
import { crearAzar, compromisoDe, sha256Hex } from "./motor/azar.js";
import { local, sesionTemporal } from "./ui/almacen.js";
import { CARTERAS, extensionesDisponibles, extension } from "./ui/carteras.js";
import { t, cambiarIdioma, idiomaActual, localeActual } from "./ui/textos.js";
import { sonar, alternarSonido, sonidoActivo } from "./ui/sonido.js";
import { contar, lluviaMonedas, destello, vibrar, aplicarMovimiento, alternarMovimiento, reducido } from "./ui/efectos.js";

const app = document.getElementById("app");

// ---------- formatos ----------
const num = (n) => n.toLocaleString(localeActual());
const f = (centimos) => (centimos / CONFIG.centimosPorFicha).toLocaleString(localeActual(), { maximumFractionDigits: 2 });
// «1 ficha», «5 fichas», «-1 ficha»
const fichasTxt = (centimos) => `${f(centimos)} ${t(Math.abs(centimos) === CONFIG.centimosPorFicha ? "ficha" : "fichas")}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function valorTexto(u, atributo) {
  switch (atributo) {
    case "valor": return `${num(u.valor)} sats`;
    case "antiguedad": return `${num(u.antiguedad)} ${t("bloques")}`;
    case "confirmaciones": return u.confirmaciones >= 6 ? "6+" : String(u.confirmaciones);
    case "comision": return `${num(u.comision)} sat/vB`;
    default: return u.script;
  }
}

function textoCriterio(c) {
  const base = t(c.sentido > 0 ? "criterio.mayor" : "criterio.menor", { atributo: t(`a.${c.atributo}`) });
  if (c.atributo !== "script") return base;
  const escala = c.real ? "Legacy &lt; P2SH &lt; SegWit &lt; Taproot" : "Legacy &lt; SegWit &lt; Taproot &lt; Coinbase";
  return `${base}<span class="escala">${escala}</span>`;
}


// ---------- barra superior y pie ----------
let fichas = local.leer("fichasCent", CONFIG.fichasIniciales);
const $fichas = document.getElementById("fichas");
// La cabecera enseña el saldo del producto en pantalla: fichas en el Clásico, sats de juego en Real.
let saldoReal = false;
const satsCorto = (n) => `${new Intl.NumberFormat(localeActual(), { notation: "compact", maximumFractionDigits: 2 }).format(n)} sats`;
const pintarFichas = () => ($fichas.textContent = saldoReal ? satsCorto(satsJuego) : f(fichas));
function usarSaldo(real) {
  if (saldoReal === real) return;
  saldoReal = real;
  pintarCromo();
}

function pintarCromo() {
  pintarFichas();
  document.getElementById("saldo").title = t(saldoReal ? "real.saldo.titulo" : "saldo.titulo");
  document.getElementById("txt-idioma").textContent = idiomaActual() === "es" ? "EN" : "ES";
  document.getElementById("btn-idioma").setAttribute("aria-label", t("aria.idioma"));
  const bs = document.getElementById("btn-sonido");
  bs.setAttribute("aria-label", t("aria.sonido"));
  bs.setAttribute("aria-pressed", String(sonidoActivo()));
  document.getElementById("ir-inicio").setAttribute("aria-label", t("aria.inicio"));
  document.getElementById("pie-texto").innerHTML = t("pie");
  document.getElementById("btn-mov").textContent = reducido() ? t("mas.mov") : t("menos.mov");
}

document.getElementById("btn-idioma").onclick = () => {
  cambiarIdioma();
  sonar.clic();
  pintarCromo();
  if (ultimo) pintarPartida(true);
  else if (enLobbyReal) pintarInicioReal();
  else pintarInicio();
};
document.getElementById("btn-sonido").onclick = () => {
  alternarSonido();
  pintarCromo();
};
document.getElementById("btn-mov").onclick = () => {
  alternarMovimiento();
  pintarCromo();
};
document.getElementById("ir-inicio").onclick = () => salir();

// ---------- iconos de los modos ----------
const ICONOS = {
  duelo: `<svg viewBox="0 0 32 32" fill="none" stroke="#ff9a1f" stroke-width="2.4" stroke-linecap="round"><path d="M5 5l15 15M27 5L12 20"/><path d="M17 23l-4-4M15 23l4-4"/><path d="M9 21l-4 4M23 21l4 4"/></svg>`,
  rondas: `<svg viewBox="0 0 32 32" fill="none" stroke-width="2.2"><rect x="3" y="8" width="10" height="16" rx="2" stroke="#22e4ff" transform="rotate(-10 8 16)"/><rect x="11" y="6" width="10" height="17" rx="2" stroke="#ff3fa4"/><rect x="19" y="8" width="10" height="16" rx="2" stroke="#ff9a1f" transform="rotate(10 24 16)"/></svg>`,
  poker: `<svg viewBox="0 0 32 32" fill="none" stroke-width="2.2"><ellipse cx="16" cy="22" rx="11" ry="4" stroke="#ff9a1f"/><ellipse cx="16" cy="17" rx="11" ry="4" stroke="#ff3fa4"/><ellipse cx="16" cy="12" rx="11" ry="4" stroke="#22e4ff"/><path d="M5 12v10M27 12v10" stroke="#ffffff55"/></svg>`,
};
const DURACION = { duelo: "< 30 s", rondas: "1–2 min", poker: "2–4 min" };

// ---------- API ----------
async function api(ruta, cuerpo) {
  const r = await fetch(ruta, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok || datos.error) throw new Error(datos.error || `error ${r.status}`);
  return datos;
}

// ---------- portada ----------
let eleccion = local.leer("eleccion", { modo: "duelo", nivel: CONFIG.niveles[0] });
if (!CONFIG.niveles.includes(eleccion.nivel) || !ICONOS[eleccion.modo]) eleccion = { modo: "duelo", nivel: CONFIG.niveles[0] };

function pintarInicio(error = "") {
  cerrarConexion();
  enLobbyReal = false;
  usarSaldo(false);
  app.innerHTML = `
    <section class="portada">
      <h1 class="titulo-neon">UTXO<span class="linea-2">Wars</span></h1>
      <p class="lema">${t("lema")}</p>
    </section>
    ${error ? `<div class="aviso" role="alert">${esc(error)}</div>` : ""}
    <button class="entrada-real" id="ir-real">
      <span class="sello">₿</span>
      <span><b>${t("real.titulo")}</b> <span class="dur">${t("real.chip")}</span><small>${t("real.portada")}</small></span>
    </button>
    <h2 class="seccion-tit">${t("elige.modo")}</h2>
    <div class="modos">
      ${Object.keys(ICONOS).map((k) => `
        <button class="modo" data-modo="${k}" aria-pressed="${eleccion.modo === k}">
          <span class="ico">${ICONOS[k]}</span>
          <span class="nom">${t(`modo.${k}`)} <span class="dur">${DURACION[k]}</span></span>
          <span class="txt">${t(`modo.${k}.txt`)}</span>
          ${eleccion.modo === k ? `<ol class="pasos">${[1, 2, 3].map((i) => `<li>${t(`modo.${k}.p${i}`)}</li>`).join("")}</ol>` : ""}
        </button>`).join("")}
    </div>
    <h2 class="seccion-tit">${t("apuesta.base")}</h2>
    <div class="fichas-nivel">
      ${CONFIG.niveles.map((n) => `<button class="ficha-nivel" data-nivel="${n}" aria-pressed="${eleccion.nivel === n}">${f(n)}<small>${t(n === CONFIG.centimosPorFicha ? "ficha" : "fichas")}</small></button>`).join("")}
    </div>
    <div class="botones">
      <button class="btn primario brillo" data-jugar="bot">${t("jugar.bot")}<small>${t("jugar.bot.sub")}</small></button>
      <button class="btn cian" data-jugar="persona">${t("jugar.persona")}<small>${t("jugar.persona.sub")}</small></button>
    </div>`;
  document.getElementById("ir-real").onclick = () => {
    sonar.clic();
    vibrar(15);
    pintarInicioReal();
  };
  app.querySelectorAll("[data-modo]").forEach((b) => (b.onclick = () => {
    if (eleccion.modo === b.dataset.modo) return;
    eleccion.modo = b.dataset.modo;
    local.guardar("eleccion", eleccion);
    sonar.clic();
    vibrar(10);
    pintarInicio();
  }));
  app.querySelectorAll("[data-nivel]").forEach((b) => (b.onclick = () => {
    eleccion.nivel = Number(b.dataset.nivel);
    local.guardar("eleccion", eleccion);
    sonar.moneda();
    vibrar(10);
    pintarInicio();
  }));
  app.querySelectorAll("[data-jugar]").forEach((b) => (b.onclick = () => {
    sonar.clic();
    vibrar(20);
    empezar(b.dataset.jugar === "bot");
  }));
}

async function empezar(contraBot) {
  cerrarConexion();
  app.innerHTML = `<div class="espera"><div class="radar"></div><p>${t("preparando")}</p></div>`;
  try {
    const plaza = await api("/api/jugar", { modo: eleccion.modo, nivel: eleccion.nivel, contraBot });
    sesion = { ...plaza, semilla: semillaAlAzar(16), creada: Date.now() };
    sesionTemporal.guardar("sesion", sesion);
    conectar();
  } catch (err) {
    pintarInicio(t("error.empezar", { msg: err.message }));
  }
}

// ---------- conexión ----------
let sesion = null; // { partida, asiento, token, compromiso, modo, nivel, semilla }
let ws = null;
let ultimo = null; // último mensaje de estado
let anterior = null; // vista anterior, para saber qué ha cambiado y animarlo
let desfase = 0;
let temporizador = null;
let ultimoSegundo = null;

function cerrarConexion() {
  if (ws) {
    ws.onclose = null;
    ws.close();
  }
  ws = null;
  ultimo = null;
  anterior = null;
  clearInterval(temporizador);
}

let reintentos = 0; // reconexiones seguidas sin recibir nada; se pone a 0 con cada mensaje

function conectar() {
  cerrarConexion();
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const q = new URLSearchParams({ asiento: sesion.asiento, token: sesion.token });
  ws = new WebSocket(`${proto}://${location.host}/api/${sesion.real ? "real" : "partida"}/${sesion.partida}/ws?${q}`);
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    reintentos = 0;
    if (msg.tipo === "error") return mostrarError(msg.mensaje);
    if (msg.tipo !== "estado") return;
    desfase = msg.ahora - Date.now();
    anterior = ultimo?.vista ?? null;
    ultimo = msg;
    // Una partida terminada no se recupera al recargar: se vuelve al inicio.
    if (msg.vista?.fin) sesionTemporal.guardar("sesion", null);
    if (msg.miSemilla === null) ws.send(JSON.stringify({ tipo: "semilla", semilla: sesion.semilla }));
    pintarPartida();
  };
  ws.onclose = () => {
    if (ultimo?.vista?.fin || !sesion) return;
    // Si la partida ya no existe (caducada o cerrada), no se reintenta para siempre: se vuelve al inicio.
    if (++reintentos > 5) {
      const real = sesion.real;
      sesion = null;
      reintentos = 0;
      sesionTemporal.guardar("sesion", null);
      return real ? pintarInicioReal(t("error.perdida")) : pintarInicio(t("error.perdida"));
    }
    setTimeout(() => sesion && conectar(), 1500);
  };
  temporizador = setInterval(pintarReloj, 200);
}

function enviar(accion) {
  ws?.send(JSON.stringify({ tipo: "accion", accion }));
}

function salir() {
  sesion = null;
  sesionTemporal.guardar("sesion", null);
  pintarInicio();
}

function mostrarError(texto) {
  const caja = document.getElementById("error-real");
  if (caja) {
    caja.textContent = texto;
    caja.hidden = false;
    document.getElementById("comprometer")?.removeAttribute("disabled");
    mostrarEstado("");
    return;
  }
  mostrarEstado(texto);
}

function mostrarEstado(texto) {
  const el = document.getElementById("estado-txt");
  if (el) el.textContent = texto;
}

// ---------- reloj ----------
const CIRC = 2 * Math.PI * 23;

function pintarReloj() {
  const caja = document.getElementById("reloj");
  if (!caja || !ultimo) return;
  const plazo = ultimo.plazo;
  if (!plazo || ultimo.vista?.fin) {
    caja.classList.add("oculto");
    ultimoSegundo = null;
    return;
  }
  const total = (ultimo.real && ultimo.vista?.fase === "compromiso" ? 300 : CONFIG.segundosPorDecision) * 1000;
  const queda = Math.max(0, plazo - (Date.now() + desfase));
  const seg = Math.ceil(queda / 1000);
  caja.classList.remove("oculto");
  caja.classList.toggle("urgente", queda < 5000);
  caja.querySelector(".arco").style.strokeDashoffset = String(CIRC * (1 - queda / total));
  caja.querySelector(".seg").textContent = seg >= 60 ? `${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, "0")}` : seg;
  if (seg !== ultimoSegundo && seg <= 5 && seg > 0) {
    sonar.tic();
    if (seg === 5) vibrar([30, 60, 30]);
  }
  ultimoSegundo = seg;
}

// ---------- piezas ----------
function valorCorto(u, atributo) {
  const corto = (n) => n.toLocaleString(localeActual(), { notation: "compact", maximumFractionDigits: 2 });
  if (atributo === "valor") return corto(u.valor);
  if (atributo === "antiguedad") return corto(u.antiguedad);
  return valorTexto(u, atributo);
}

const ATR_CLASICO = ["valor", "antiguedad", "confirmaciones", "script"];
const ATR_REAL = ["valor", "antiguedad", "comision", "script"];

function carta(u, { titulo = "", resaltar = [], clases = "", boton = null, retraso = 0, compacta = false, atributos = ATR_CLASICO } = {}) {
  const frente = u
    ? `${titulo ? `<div class="tit">${esc(titulo)}</div>` : ""}${atributos.map((a) =>
        `<div class="attr ${resaltar.includes(a) ? "clave" : ""}"><span>${t(`${compacta ? "k" : "c"}.${a}`)}</span><span>${compacta ? valorCorto(u, a) : valorTexto(u, a)}</span></div>`).join("")}`
    : "";
  const dorso = `<span class="b">₿</span><span class="q">${titulo ? esc(titulo) : t("oculto")}</span>`;
  const cuerpo = `<div class="carta-int"><div class="cara frente">${frente}</div><div class="cara dorso">${dorso}</div></div>`;
  const estilo = `style="--retraso:${retraso}s"`;
  const cls = `carta ${u ? "" : "boca-abajo"} ${titulo && !compacta ? "con-titulo" : ""} ${clases}`;
  if (boton) return `<button class="${cls}" ${estilo} data-accion="${boton.accion}">${cuerpo}</button>`;
  return `<div class="${cls}" ${estilo}>${cuerpo}</div>`;
}

function filaCartas(html, n, titulo = "") {
  return `${titulo ? `<p class="lado-tit">${titulo}</p>` : ""}<div class="fila-cartas ${n === 1 ? "una" : "compacta"}" style="--n:${n}">${html}</div>`;
}

function criterios(v, total, resultados = [], nuevos = new Set()) {
  const filas = [];
  for (let i = 0; i < total; i++) {
    const c = v.criterios[i];
    if (!c) {
      filas.push(`<div class="criterio oculto"><span class="n">${i + 1}</span>${t("criterio.oculto", { n: i + 1 })}</div>`);
      continue;
    }
    const r = resultados[i];
    const res = r === undefined ? "" : `<span class="res ${r}">${t(`res.${r}`)}</span>`;
    filas.push(`<div class="criterio ${nuevos.has(i) ? "nuevo" : ""}"><span class="n">${i + 1}</span><span>${textoCriterio(c)}</span>${res}</div>`);
  }
  return `<div class="criterios">${filas.join("")}</div>`;
}

function pila(bote, A, previo) {
  const fichasPila = (x) => Math.min(14, Math.max(1, Math.round(x / A)));
  const n = fichasPila(bote);
  const m = previo === null ? n : fichasPila(previo);
  return `<div class="pila">${Array.from({ length: n }, (_, i) => `<i class="${i >= m ? "nueva" : ""}"></i>`).join("")}</div>`;
}

function reloj() {
  return `<div class="reloj oculto" id="reloj"><svg viewBox="0 0 54 54"><circle class="pista" cx="27" cy="27" r="23"/><circle class="arco" cx="27" cy="27" r="23" stroke-dasharray="${CIRC}" stroke-dashoffset="0"/></svg><span class="seg"></span></div>`;
}

function panelJugador({ yo, nombre, aportado, turno, estado, esBot, puestoTxt = null }) {
  return `
    <div class="jugador ${yo ? "yo" : ""} ${turno ? "turno" : ""}">
      <span class="avatar">${yo ? "₿" : esBot ? SVG_BOT : SVG_RIVAL}</span>
      <span class="nombre">${esc(nombre)}<small>${estado || "&nbsp;"}</small></span>
      <span class="puesto">${puestoTxt ?? f(aportado)}<small>${t("puesto")}</small></span>
    </div>`;
}

const pensando = `<span class="pensando"><i></i><i></i><i></i></span>`;
const SVG_BOT = `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 8V5M9.5 13h0M14.5 13h0M9.5 16.5h5"/><circle cx="12" cy="4" r="1"/></svg>`;
const SVG_RIVAL = `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 20c.8-3.7 3.9-6 7.5-6s6.7 2.3 7.5 6"/></svg>`;
const SVG_ESCUDO = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/></svg>`;

// ---------- pantalla de partida ----------
function pintarPartida(soloTexto = false) {
  const msg = ultimo;
  usarSaldo(Boolean(msg.real));
  if (msg.real) return pintarReal(soloTexto);
  if (!msg.vista) return pintarEspera(msg);
  const v = msg.vista;
  const prev = soloTexto ? v : anterior;
  const yo = msg.asiento;
  const rv = 1 - yo;
  const rivalNombre = msg.rivalEsBot ? t("bot") : t("rival");
  const de = msg.rivalEsBot ? t("del.bot") : t("del.rival");
  const bote = v.aportado[0] + v.aportado[1];
  const botePrevio = prev ? prev.aportado[0] + prev.aportado[1] : null;
  const primeraVez = !prev;
  const terminaAhora = Boolean(v.fin) && (!prev || !prev.fin) && !soloTexto;
  const nuevos = new Set();
  if (prev) v.criterios.forEach((_, i) => i >= prev.criterios.length && nuevos.add(i));

  // ¿De quién es el turno y qué hace el rival?
  const miTurno = v.acciones.length > 0;
  let rivalEstado = msg.rivalConectado ? "" : t("desconectado");
  let rivalTurno = false;
  if (!v.fin) {
    if (v.modo === "poker") rivalTurno = v.turno === rv;
    else if (v.modo === "duelo") rivalTurno = !v.rivalHaDecidido;
    else rivalTurno = !v.rivalHaElegido;
    if (msg.rivalConectado) rivalEstado = rivalTurno ? pensando : v.modo === "poker" ? "" : t("listo");
  }

  const ctx = { v, yo, rv, de, rivalNombre, prev, primeraVez, terminaAhora, nuevos };
  const partes = v.modo === "duelo" ? mesaDuelo(ctx) : v.modo === "rondas" ? mesaRondas(ctx) : mesaPoker(ctx);

  // Coreografía del final: destapar, comparar barras y, al final, el resultado.
  let retrasoResultado = 0;
  if (terminaAhora) retrasoResultado = v.fin.enfrentamiento ? 0.9 + partes.nPasos * 0.45 + 0.3 : 0.2;

  app.innerHTML = `
    <div class="mesa-cab"><span class="chip-modo">${t(`modo.${v.modo}`)} · ${fichasTxt(v.apuestaBase)}</span></div>
    ${panelJugador({ yo: false, nombre: rivalNombre, aportado: v.aportado[rv], turno: rivalTurno, estado: rivalEstado, esBot: msg.rivalEsBot })}
    ${partes.cartasRival}
    <div class="centro-mesa">
      <div class="bote-fila">
        ${pila(bote, v.apuestaBase, botePrevio)}
        <div class="bote"><div class="etq">${t("bote")}</div><div class="cifra">${f(bote)}</div></div>
        ${reloj()}
      </div>
      ${partes.criterios}
    </div>
    ${partes.cartasMias}
    ${panelJugador({ yo: true, nombre: t("tu"), aportado: v.aportado[yo], turno: miTurno, estado: "" })}
    ${partes.extra ?? ""}
    <p class="estado-txt" id="estado-txt">${textoEstado(v)}</p>
    ${partes.comparativa}
    ${v.fin ? resultado(v, yo, msg, retrasoResultado) : justoDurante(msg)}
    ${partes.acciones}`;

  app.querySelectorAll("[data-accion]").forEach((b) => (b.onclick = () => {
    sonar.clic();
    vibrar(15);
    app.querySelectorAll("[data-accion]").forEach((x) => (x.disabled = true));
    enviar(v.modo === "rondas" ? Number(b.dataset.accion) : b.dataset.accion);
  }));
  document.getElementById("otra")?.addEventListener("click", () => {
    sonar.clic();
    empezar(msg.rivalEsBot);
  });
  document.getElementById("cambiar")?.addEventListener("click", salir);
  document.getElementById("verificar")?.addEventListener("click", () => verificar(msg));
  pintarReloj();
  if (soloTexto) return;

  // Sonidos y efectos de lo que acaba de pasar.
  if (primeraVez && !v.fin) sonar.repartir();
  if (nuevos.size && !primeraVez && !v.fin) sonar.revelar();
  if (botePrevio !== null && bote > botePrevio && !v.fin) sonar.moneda();
  if (prev && !v.fin && rivalHaMovido(prev, v, rv)) sonar.rival();
  if (v.modo === "rondas" && prev && v.rondas.length > prev.rondas.length && !v.fin) avisoRonda(v, yo, rivalNombre);
  if (terminaAhora) celebrar(v, yo, retrasoResultado);
}

function rivalHaMovido(prev, v, rv) {
  if (v.modo === "duelo") return !prev.rivalHaDecidido && v.rivalHaDecidido;
  if (v.modo === "rondas") return !prev.rivalHaElegido && v.rivalHaElegido;
  return v.historial.length > prev.historial.length && v.historial.at(-1).jugador === rv;
}

function pintarEspera(msg) {
  const buscando = !msg.rivalSentado;
  app.innerHTML = `
    <div class="espera">
      <div class="radar"></div>
      <p><b>${t(`modo.${msg.modo}`)}</b> · ${fichasTxt(msg.nivel)}</p>
      <p class="suave">${buscando ? t("buscando") : t("repartiendo")}</p>
      ${buscando ? `<div class="botones"><button class="btn primario" id="vs-bot">${t("jugar.bot")}</button><button class="btn" id="salir">${t("salir")}</button></div>` : ""}
    </div>`;
  document.getElementById("vs-bot")?.addEventListener("click", () => {
    sonar.clic();
    api(`/api/partida/${sesion.partida}/bot`, { asiento: sesion.asiento, token: sesion.token }).catch((e) => mostrarEstado(e.message));
  });
  document.getElementById("salir")?.addEventListener("click", salir);
}

function textoEstado(v) {
  if (v.fin) return "";
  switch (v.modo) {
    case "duelo":
      if (v.miDecision) return t("est.duelo.elegido", { d: t(v.miDecision) });
      return v.rivalHaDecidido ? t("est.duelo.rival") : t("est.duelo");
    case "rondas":
      if (v.miEleccion !== null) return t("est.rondas.espera");
      return t("est.rondas", { n: v.ronda + 1 }) + (v.rivalHaElegido ? t("est.rondas.rival") : "");
    case "poker":
      return v.acciones.length ? t("est.poker.tu") : t("est.poker.rival");
  }
  return "";
}

const claseFin = (fin, j) => (fin?.enfrentamiento ? (fin.ganador === j ? "gana" : fin.ganador === null ? "" : "pierde") : "");

// --- Duelo ---
function mesaDuelo({ v, yo, rv, de, rivalNombre, primeraVez, terminaAhora }) {
  const resaltar = v.criterios.map((c) => c.atributo);
  const fin = v.fin;
  const destapaAhora = terminaAhora && fin.enfrentamiento;
  const mia = carta(v.misUtxos[0], { resaltar, clases: `${primeraVez ? "repartir" : ""} ${claseFin(fin, yo)}`, retraso: 0.1 });
  const suya = carta(v.rivalUtxos?.[0], { resaltar, clases: `${primeraVez ? "repartir" : ""} ${destapaAhora ? "voltear" : ""} ${claseFin(fin, rv)}`, retraso: destapaAhora ? 0.2 : 0.25 });
  return {
    criterios: criterios(v, 1),
    cartasRival: `${filaCartas(suya, 1, t("su.utxo", { de }) + (fin && !fin.enfrentamiento ? ` ${t("no.destapa")}` : ""))}`,
    cartasMias: filaCartas(mia, 1, t("tu.utxo")),
    acciones: v.acciones.length ? `
      <div class="acciones">
        <button class="btn primario brillo" data-accion="guerra">${t("guerra")}<small>${t("guerra.sub", { x: f(v.apuestaBase) })}</small></button>
        <button class="btn" data-accion="retirada">${t("retirada")}<small>${t("retirada.sub")}</small></button>
      </div>` : "",
    comparativa: fin?.enfrentamiento ? comparativaFilas(v.criterios.map((c) => ({ c, mio: v.misUtxos[0], suyo: v.rivalUtxos[0] })), terminaAhora, rivalNombre) : "",
    nPasos: 1,
  };
}

// --- Rondas ---
function mesaRondas({ v, yo, rv, de, rivalNombre, prev, primeraVez, terminaAhora, nuevos }) {
  const resultados = v.rondas.map((r) => (r.resultado === null ? "emp" : r.resultado === yo ? "yo" : "rival"));
  const elegibles = v.acciones.map(Number);
  const criterioActual = v.fin ? null : v.criterios[v.ronda];
  const mias = v.misUtxos.map((u, i) => {
    const usado = v.usados[yo].includes(i);
    const elegido = v.miEleccion === i;
    return carta(u, {
      titulo: usado ? t("jugado.ronda", { n: v.usados[yo].indexOf(i) + 1 }) : t("utxo.n", { n: i + 1 }),
      resaltar: criterioActual && !usado ? [criterioActual.atributo] : [],
      clases: `${primeraVez ? "repartir" : ""} ${elegido ? "elegido" : usado && !v.fin ? "usado" : elegibles.includes(i) ? "elegible" : ""}`,
      boton: elegibles.includes(i) ? { accion: i } : null,
      retraso: 0.1 + i * 0.08,
      compacta: true,
    });
  }).join("");
  const suyas = v.rivalUtxos.map((u, i) => {
    const usado = v.usados[rv].includes(i);
    const reciente = prev && u && !prev.rivalUtxos[i];
    return carta(u, {
      titulo: usado ? t("jugado.ronda", { n: v.usados[rv].indexOf(i) + 1 }) : t("utxo.n", { n: i + 1 }),
      clases: `${primeraVez ? "repartir" : ""} ${reciente ? "voltear" : ""} ${usado && !v.fin ? "usado" : ""}`,
      retraso: reciente ? 0.1 : 0.3 + i * 0.08,
      compacta: true,
    });
  }).join("");
  const filas = v.fin
    ? v.rondas.map((r, i) => ({ c: v.criterios[i], mio: v.misUtxos[r.jugados[yo]], suyo: v.rivalUtxos[r.jugados[rv]], etiqueta: t("jugado.ronda", { n: i + 1 }) }))
    : [];
  return {
    criterios: `<p class="estado-txt" style="margin:10px 0 0">${t("rondas.marcador", { a: v.ganadas[yo], rival: rivalNombre.toLowerCase(), b: v.ganadas[rv] })}</p>${criterios(v, 3, resultados, nuevos)}`,
    cartasRival: filaCartas(suyas, 3, t("sus.utxos", { de })),
    cartasMias: filaCartas(mias, 3, `${t("tus.utxos")} ${elegibles.length ? t("toca.uno") : ""}`),
    acciones: "",
    comparativa: v.fin ? comparativaFilas(filas, terminaAhora, rivalNombre) : "",
    nPasos: filas.length,
  };
}

// --- Póker ---
function mesaPoker({ v, yo, rv, de, rivalNombre, primeraVez, terminaAhora, nuevos }) {
  const fin = v.fin;
  const resaltar = v.criterios.map((c) => c.atributo);
  const destapaAhora = terminaAhora && fin.enfrentamiento;
  const resultados = fin?.enfrentamiento ? v.criterios.map((c) => {
    const r = comparar(v.misUtxos[0], v.rivalUtxos[0], c);
    return r === 0 ? "emp" : r === 1 ? "yo" : "rival";
  }) : [];
  const mia = carta(v.misUtxos[0], { resaltar, clases: `${primeraVez ? "repartir" : ""} ${claseFin(fin, yo)}`, retraso: 0.1 });
  const suya = carta(v.rivalUtxos?.[0], { resaltar, clases: `${primeraVez ? "repartir" : ""} ${destapaAhora ? "voltear" : ""} ${claseFin(fin, rv)}`, retraso: destapaAhora ? 0.2 : 0.25 });
  const debe = v.enCalle[rv] - v.enCalle[yo];
  const tam = v.tamanoApuesta;
  const sub = { apostar: `+${f(tam)}`, igualar: `+${f(debe)}`, subir: `+${f(debe + tam)}`, retirarse: t("retirarse.sub") };
  const clase = { pasar: "", igualar: "cian", apostar: "primario", subir: "primario", retirarse: "peligro" };
  const filas = fin?.enfrentamiento ? v.criterios.map((c) => ({ c, mio: v.misUtxos[0], suyo: v.rivalUtxos[0] })) : [];
  if (fin?.enfrentamiento && v.marcador && v.marcador[0] === v.marcador[1] && v.desempate) {
    filas.push({ c: v.desempate, mio: v.misUtxos[0], suyo: v.rivalUtxos[0], etiqueta: t("desempate", { atributo: t(`a.${v.desempate.atributo}`) }) });
  }
  const historial = v.historial.length
    ? `<ol class="historial">${v.historial.map((h) => `<li>${t("hist.calle", { n: h.calle + 1 })}: ${h.jugador === yo ? `${t("tu").toLowerCase()} ${t(`hist.yo.${h.accion}`)}` : `${rivalNombre.toLowerCase()} ${t(`hist.el.${h.accion}`)}`}</li>`).join("")}</ol>`
    : "";
  return {
    criterios: criterios(v, 3, resultados, nuevos),
    cartasRival: filaCartas(suya, 1, t("su.utxo", { de })),
    cartasMias: filaCartas(mia, 1, t("tu.utxo")),
    extra: `${historial}${fin?.enfrentamiento && v.marcador ? `<p class="estado-txt">${t("criterios.marcador", { a: v.marcador[yo], rival: rivalNombre.toLowerCase(), b: v.marcador[rv] })}</p>` : ""}`,
    acciones: v.acciones.length ? `
      <div class="acciones ${v.acciones.length === 3 ? "tres" : ""}">
        ${v.acciones.map((a) => `<button class="btn ${clase[a]}" data-accion="${a}">${t(a)}${sub[a] ? `<small>${sub[a]}</small>` : ""}</button>`).join("")}
      </div>` : "",
    comparativa: filas.length ? comparativaFilas(filas, terminaAhora, rivalNombre) : "",
    nPasos: filas.length,
  };
}

// Barras de comparación del enfrentamiento (longitud = percentil del valor).
function comparativaFilas(filas, animar, rivalNombre, { cmp = comparar, fz = fuerza } = {}) {
  return `<div class="comparativa"><h2 class="seccion-tit" style="margin-top:6px">${t("enfrentamiento")}</h2>${filas.map(({ c, mio, suyo, etiqueta }, i) => {
    const r = cmp(mio, suyo, c);
    const retraso = animar ? 0.9 + i * 0.45 : 0;
    const ancho = (u) => Math.max(4, Math.round(100 * fz(u, { atributo: c.atributo, sentido: 1 })));
    const fila = (u, quien, cls, gana) => `
      <div class="barra-comp ${cls} ${gana ? "gana" : ""}">
        <span class="quien">${quien}</span>
        <span class="pista"><span class="relleno" style="width:${ancho(u)}%;--retraso:${retraso + 0.1}s"></span></span>
        <span class="val">${valorTexto(u, c.atributo)}</span>
      </div>`;
    return `
      <div class="comp-fila" style="--retraso:${retraso}s">
        <div class="cab"><span>${etiqueta ? `${esc(etiqueta)} · ` : ""}${textoCriterio(c)}</span></div>
        ${fila(mio, t("tu"), "yo", r === 1)}
        ${fila(suyo, esc(rivalNombre), "rival", r === -1)}
      </div>`;
  }).join("")}</div>`;
}

function resultado(v, yo, msg, retraso) {
  const fin = v.fin;
  const neto = fin.neto[yo];
  const titulo = fin.ganador === yo ? t("victoria") : fin.ganador === null ? (fin.motivo === "retirada-doble" ? t("devuelto") : t("empate")) : t("derrota");
  const clase = fin.ganador === yo ? "gana" : fin.ganador === null ? "neutro" : "pierde";
  const bote = fin.comision ? t("bote.comision", { b: fichasTxt(fin.bote), c: fichasTxt(fin.comision) }) : t("bote.sin", { b: fichasTxt(fin.bote) });
  return `
    <div class="resultado ${clase}" style="--retraso:${retraso}s">
      <div class="grande">${titulo}</div>
      <div class="neto">${neto > 0 ? "+" : ""}${fichasTxt(neto)}</div>
      <div class="detalle">${t(v.modo === "poker" && fin.motivo === "retirada" ? "m.retirada.poker" : `m.${fin.motivo}`)} ${bote}.</div>
      <div class="botones">
        <button class="btn primario brillo" id="otra">${t("otra")}</button>
        <button class="btn" id="cambiar">${t("cambiar")}</button>
      </div>
    </div>
    <details class="justo">
      <summary>${SVG_ESCUDO}${t("justo")}</summary>
      <p class="peq suave">${t("justo.despues")}</p>
      <p class="mono">${t("justo.compromiso")}: ${esc(msg.revelacion.compromiso)}<br>${t("justo.semilla.servidor")}: ${esc(msg.revelacion.semillaServidor)}<br>${t("justo.semillas")}: ${msg.revelacion.semillas.map(esc).join(" · ")}<br>Nonce: ${esc(msg.revelacion.nonce)}</p>
      <button class="btn cian" id="verificar" style="width:100%">${t("verificar")}</button>
      <p id="verif" class="peq"></p>
    </details>`;
}

function justoDurante(msg) {
  return `
    <details class="justo">
      <summary>${SVG_ESCUDO}${t("justo")}</summary>
      <p class="peq suave">${t("justo.antes")}</p>
      <p class="mono">${t("justo.compromiso")}: ${esc(msg.compromiso)}<br>${t("justo.tu.semilla")}: ${esc(msg.miSemilla ?? "")}</p>
    </details>`;
}

// Resultado: sonido, monedas y saldo. El saldo se apunta una sola vez por partida y asiento.
function celebrar(v, yo, retraso, apuntar = apuntarResultado) {
  const fin = v.fin;
  const comportamiento = reducido() ? "auto" : "smooth";
  if (fin.enfrentamiento) sonar.redoble(retraso);
  const comp = document.querySelector(".comparativa");
  if (comp) setTimeout(() => comp.scrollIntoView({ behavior: comportamiento, block: "start" }), 700);
  setTimeout(() => {
    document.querySelector(".resultado")?.scrollIntoView({ behavior: comportamiento, block: "center" });
    if (fin.ganador === yo) {
      sonar.victoria();
      vibrar([40, 60, 40, 60, 120]);
      destello("gana");
      const r = document.querySelector(".resultado")?.getBoundingClientRect();
      lluviaMonedas(r ? { x: r.left + r.width / 2, y: r.top + 30 } : {});
    } else if (fin.ganador === null) {
      sonar.empate();
    } else {
      sonar.derrota();
      vibrar(200);
      destello("pierde");
      document.querySelector(".resultado")?.classList.add("vibra");
    }
    apuntar(fin.neto[yo]);
  }, retraso * 1000);
}

function apuntarResultado(neto) {
  if (!sesion) return;
  const hechas = local.leer("partidasApuntadas", []);
  const clavePartida = `${sesion.partida}:${sesion.asiento}`;
  if (hechas.includes(clavePartida)) return;
  const antes = fichas;
  fichas += neto;
  local.guardar("fichasCent", fichas);
  local.guardar("partidasApuntadas", [...hechas, clavePartida].slice(-200));
  contar($fichas, antes, fichas, 900, f);
}

function avisoRonda(v, yo, rivalNombre) {
  const r = v.rondas.at(-1).resultado;
  const n = v.rondas.length;
  const aviso = document.createElement("div");
  aviso.className = `aviso-ronda ${r === yo ? "gana" : r === null ? "" : "pierde"}`;
  aviso.textContent = r === yo ? t("ronda.gana", { n }) : r === null ? t("ronda.emp", { n }) : t("ronda.pierde", { n, rival: rivalNombre.toLowerCase() });
  document.body.appendChild(aviso);
  setTimeout(() => aviso.remove(), 1700);
  if (r === yo) {
    sonar.moneda();
    vibrar(40);
  } else {
    sonar.rival();
  }
}

async function verificar(msg) {
  const salida = document.getElementById("verif");
  salida.textContent = t("verificando");
  try {
    const r = await verificarPartida(msg.revelacion);
    const coincide = JSON.stringify(r.fin) === JSON.stringify(msg.vista.fin);
    if (r.valida && coincide) {
      salida.innerHTML = `<span class="verif-ok">${t("verif.ok")}</span>`;
      sonar.moneda();
    } else {
      salida.innerHTML = `<span class="verif-mal">${t("verif.mal")}</span> ${esc([...r.errores, coincide ? "" : t("verif.distinto")].filter(Boolean).join(" "))}`;
    }
  } catch (err) {
    salida.innerHTML = `<span class="verif-mal">${t("verif.mal")}</span> ${esc(err.message)}`;
  }
}

// =====================================================================
// UTXO Wars Real: UTXOs de verdad de la cadena (DISENO_REAL.md)
// =====================================================================
let enLobbyReal = false;
let satsJuego = local.leer("satsJuego", 1_000_000);
let eleccionReal = local.leer("eleccionReal", { red: "mainnet" });
const borrador = { entrada: "", outpoint: "", firma: "", info: null, lista: null, buscando: false, errorBusqueda: "", copiado: false, ext: null };
let carteraElegida = local.leer("cartera", "sparrow");
let autoAzar = false; // «Jugar ya»: en la práctica, coger un UTXO al azar sin preguntar
let modoRapido = false; // se entró con «Jugar ya»: «Otra partida» también reparte sola
const REDES_REAL = { mainnet: "Mainnet", signet: "Signet", testnet4: "Testnet4" };
const EXPLORADOR = { mainnet: "https://mempool.space", signet: "https://mempool.space/signet", testnet4: "https://mempool.space/testnet4" };
const sats = (n) => `${num(n)} sats`;
const criterioReal = (c) => (c ? { ...c, real: true } : c);

function pintarInicioReal(error = "") {
  cerrarConexion();
  enLobbyReal = true;
  usarSaldo(true);
  if (!REDES_REAL[eleccionReal.red]) eleccionReal = { red: "mainnet" };
  app.innerHTML = `
    <section class="portada">
      <p class="chip-modo" style="margin:0">${t("real.chip")}</p>
      <h1 class="titulo-neon" style="font-size:clamp(2.2rem,11vw,3.2rem)">UTXO<span class="linea-2">Wars Real</span></h1>
      <p class="lema">${t("real.portada")}</p>
    </section>
    ${error ? `<div class="aviso" role="alert">${esc(error)}</div>` : ""}
    <ol class="pasos" style="margin-top:18px">${[1, 2, 3].map((i) => `<li>${t(`real.p${i}`)}</li>`).join("")}</ol>
    <p class="estado-txt">${t("real.mesa", { pct: MESA_DEMO.pct, min: num(MESA_DEMO.minimo), max: num(MESA_DEMO.maximo) })}</p>
    <p class="estado-txt" style="margin-top:4px">${t("real.sats.juego")}: <b>${num(satsJuego)}</b></p>
    <h2 class="seccion-tit">${t("real.red")}</h2>
    <div class="selector-red">
      ${Object.entries(REDES_REAL).map(([k, n]) => `<button class="nivel-red" data-red="${k}" aria-pressed="${eleccionReal.red === k}">${n}</button>`).join("")}
    </div>
    <div class="botones">
      <button class="btn primario brillo" data-real="bot">${t("real.practica.bot")}<small>${t("real.practica.bot.sub")}</small></button>
      <button class="btn" data-real="practica">${t("real.practica.persona")}</button>
      <button class="btn cian" data-real="firmada">${t("real.firmada")}<small>${t("real.firmada.sub")}</small></button>
    </div>
    <p class="aviso-suave">${t("real.privacidad")}</p>
    <button class="enlace-volver" id="volver-clasico">${t("real.volver")}</button>`;
  app.querySelectorAll("[data-red]").forEach((b) => (b.onclick = () => {
    eleccionReal.red = b.dataset.red;
    local.guardar("eleccionReal", eleccionReal);
    sonar.clic();
    pintarInicioReal();
  }));
  app.querySelectorAll("[data-real]").forEach((b) => (b.onclick = () => {
    sonar.clic();
    vibrar(20);
    const tipo = b.dataset.real;
    empezarReal({ practica: tipo !== "firmada", contraBot: tipo === "bot" });
  }));
  document.getElementById("volver-clasico").onclick = () => pintarInicio();
}

async function empezarReal({ practica, contraBot }) {
  cerrarConexion();
  app.innerHTML = `<div class="espera"><div class="radar"></div><p>${t("preparando")}</p></div>`;
  try {
    const plaza = await api("/api/real/jugar", { red: eleccionReal.red, practica, contraBot });
    sesion = { ...plaza, real: true, contraBot, semilla: semillaAlAzar(16), creada: Date.now() };
    sesionTemporal.guardar("sesion", sesion);
    Object.assign(borrador, { entrada: "", outpoint: "", firma: "", info: null, lista: null, buscando: false, errorBusqueda: "", copiado: false, ext: null });
    conectar();
  } catch (err) {
    pintarInicioReal(t("error.empezar", { msg: err.message }));
  }
}

// Asistente para elegir y firmar el UTXO. Acepta un UTXO (txid:vout) o una dirección (lista sus UTXOs).
const RE_OUTPOINT = /^[0-9a-fA-F]{64}:\d{1,6}$/;
const pareceDireccion = (s) => /^(bc1|tb1|bcrt1)[0-9a-z]{20,90}$/i.test(s) || /^[123mn][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(s);

async function consultar(ruta) {
  const r = await fetch(ruta, { headers: { accept: "application/json" } });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok || datos.error) throw new Error(datos.error || `error ${r.status}`);
  return datos;
}

function paso(n, titulo, estado, cuerpo) {
  // estado: "hecho" | "activo" | "pendiente"
  return `<div class="paso-asistente ${estado}"><div class="paso-cab"><span class="paso-n">${estado === "hecho" ? "✓" : n}</span><b>${titulo}</b></div>${estado === "pendiente" ? "" : `<div class="paso-cuerpo">${cuerpo}</div>`}</div>`;
}

function formularioUtxo(msg) {
  const firmada = !msg.practica;
  const b = borrador;
  const elegido = Boolean(b.info && RE_OUTPOINT.test(b.outpoint.trim()));
  const mensaje = elegido ? (msg.mensajeBase ?? mensajeAFirmar(msg.partida)) : "";
  const firmaLista = b.firma.trim().length >= 60;

  const exts = firmada ? extensionesDisponibles() : [];
  const p1 = `
    ${exts.length ? `<div class="conectar-ext">${exts.map((e) => `<button class="btn cian" data-ext="${e.id}">${t("real.conectar", { nombre: e.nombre })}</button>`).join("")}</div>
      <p class="ayuda" style="text-align:center">${t("real.o.pega")}</p>` : ""}
    ${b.ext ? `<p class="ok-ext">${t("real.conectada", { nombre: extension(b.ext.id).nombre })}</p>` : ""}
    <p class="ayuda" style="margin-top:0">${t("real.paso1.ayuda")}</p>
    <input id="campo-outpoint" class="campo mono-campo" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${t("real.paso1.placeholder")}" value="${esc(b.entrada)}">
    ${b.buscando ? `<p class="ayuda">${t("real.comprobando")}</p>` : ""}
    ${b.errorBusqueda ? `<p class="aviso">${esc(b.errorBusqueda)}</p>` : ""}
    ${b.lista ? `<p class="etq-campo">${t("real.lista")}</p><div class="lista-utxos">${b.lista.length ? b.lista.map((u) => `
      <button class="item-utxo ${b.outpoint === `${u.txid}:${u.vout}` ? "sel" : ""}" data-outpoint="${u.txid}:${u.vout}">
        <span class="mono">${u.txid.slice(0, 10)}…:${u.vout}</span><b>${num(u.value)} sats</b>
      </button>`).join("") : `<p class="ayuda">${t("real.lista.vacia")}</p>`}</div>` : ""}
    ${elegido ? `<div class="ficha-utxo">
        <div><span>${t("real.utxo")}</span><b class="mono">${esc(b.outpoint.slice(0, 12))}…:${esc(b.outpoint.split(":")[1])}</b></div>
        <div><span>${t("c.valor")}</span><b>${num(b.info.valor)} sats</b></div>
        <div><span>${t("real.direccion")}</span><b class="mono">${esc(b.info.direccion)}</b></div>
      </div>` : ""}`;

  if (!firmada) {
    return `
      <div class="form-utxo">
        <h2 class="seccion-tit" style="margin-top:0">${t("real.elige")}</h2>
        ${p1}
        <p class="aviso" id="error-real" role="alert" hidden></p>
        <div class="botones" style="margin-top:12px">
          <button class="btn primario" id="comprometer" ${elegido ? "" : "disabled"}>${t("real.comprometer")}</button>
          <button class="btn" id="utxo-azar">${t("real.azar")}</button>
        </div>
      </div>`;
  }

  const conExt = Boolean(b.ext && b.info && b.ext.direccion === b.info.direccion);
  const p2 = `
    <div class="mensaje-firma" id="mensaje-firma">${esc(mensaje)}</div>
    <button class="btn" id="copiar-mensaje" type="button">${b.copiado ? t("real.copiado") : t("real.copiar")}</button>`;
  const cartera = CARTERAS.find((c) => c.id === carteraElegida) ?? CARTERAS[0];
  const p3 = conExt
    ? `<button class="btn primario" id="firmar-ext" type="button" style="width:100%">${t("real.firmar.con", { nombre: extension(b.ext.id).nombre })}</button>`
    : `
    <p class="etq-campo" style="margin-top:0">${t("real.tu.cartera")}</p>
    <div class="chips-cartera">${CARTERAS.map((c) => `<button class="chip-cartera" data-cartera="${c.id}" aria-pressed="${c.id === cartera.id}">${c.nombre}</button>`).join("")}</div>
    <div class="dir-firma"><span>${t("real.direccion")}</span><b class="mono resalte">${esc(b.info?.direccion ?? "")}</b><button class="btn mini" id="copiar-direccion" type="button">${t("real.copiar.dir")}</button></div>
    <ol class="mini-pasos">${Array.from({ length: cartera.pasos }, (_, i) => `<li>${t(`cartera.${cartera.id}.${i + 1}`)}</li>`).join("")}</ol>
    <p class="ayuda">${t("real.seguridad")}</p>`;
  const p4 = `
    <textarea id="campo-firma" class="campo mono-campo" rows="3" autocomplete="off" spellcheck="false" placeholder="${t("real.firma.placeholder")}">${esc(b.firma)}</textarea>`;

  return `
    <div class="form-utxo">
      <h2 class="seccion-tit" style="margin-top:0">${t("real.elige")}</h2>
      ${paso(1, t("real.paso1"), elegido ? "hecho" : "activo", p1)}
      ${conExt ? "" : paso(2, t("real.paso2"), !elegido ? "pendiente" : b.copiado ? "hecho" : "activo", p2)}
      ${paso(3, t("real.paso3"), !elegido ? "pendiente" : firmaLista ? "hecho" : "activo", p3)}
      ${paso(4, t("real.paso4"), !elegido ? "pendiente" : firmaLista ? "hecho" : "activo", p4)}
      <p class="aviso" id="error-real" role="alert" hidden></p>
      <button class="btn primario" id="comprometer" style="width:100%;margin-top:12px" ${elegido && firmaLista ? "" : "disabled"}>${t("real.comprometer")}</button>
    </div>`;
}

// Interpreta lo que pega el jugador: un UTXO se consulta; una dirección, se listan sus UTXOs.
async function interpretarEntrada(msg) {
  const b = borrador;
  const texto = b.entrada.trim();
  b.errorBusqueda = "";
  b.info = null;
  if (RE_OUTPOINT.test(texto)) {
    b.outpoint = texto;
    b.lista = null;
    await elegirUtxo(msg, texto);
    return;
  }
  if (pareceDireccion(texto)) {
    b.outpoint = "";
    b.buscando = true;
    pintarReal(true);
    try {
      const datos = await consultar(`/api/real/direccion?red=${msg.red}&direccion=${encodeURIComponent(texto)}`);
      b.lista = datos.utxos;
      if (datos.utxos.length === 1) await elegirUtxo(msg, `${datos.utxos[0].txid}:${datos.utxos[0].vout}`);
    } catch (err) {
      b.errorBusqueda = err.message;
    }
    b.buscando = false;
    pintarReal(true);
    return;
  }
  b.lista = null;
  b.outpoint = "";
  if (texto.length > 10) b.errorBusqueda = t("real.no.reconocido");
  pintarReal(true);
}

async function elegirUtxo(msg, outpoint) {
  const b = borrador;
  b.outpoint = outpoint;
  b.buscando = true;
  b.copiado = false;
  pintarReal(true);
  try {
    b.info = await consultar(`/api/real/utxo?red=${msg.red}&outpoint=${encodeURIComponent(outpoint)}`);
    b.errorBusqueda = "";
  } catch (err) {
    b.info = null;
    b.errorBusqueda = err.message;
  }
  b.buscando = false;
  pintarReal(true);
}

function enlazarFormulario(msg) {
  const entrada = document.getElementById("campo-outpoint");
  if (!entrada) return;
  let espera = null;
  entrada.oninput = () => {
    borrador.entrada = entrada.value;
    clearTimeout(espera);
    espera = setTimeout(() => interpretarEntrada(msg), 500);
  };
  app.querySelectorAll("[data-outpoint]").forEach((el) => (el.onclick = () => elegirUtxo(msg, el.dataset.outpoint)));
  app.querySelectorAll("[data-cartera]").forEach((el) => (el.onclick = () => {
    carteraElegida = el.dataset.cartera;
    local.guardar("cartera", carteraElegida);
    pintarReal(true);
  }));
  app.querySelectorAll("[data-ext]").forEach((el) => (el.onclick = async () => {
    const e = extension(el.dataset.ext);
    try {
      const conectada = await e.conectar();
      borrador.ext = { id: e.id, ...conectada };
      borrador.entrada = conectada.direccion;
      await interpretarEntrada(msg);
    } catch (err) {
      borrador.errorBusqueda = t("real.error.ext", { nombre: e.nombre, msg: err?.message ?? String(err) });
      pintarReal(true);
    }
  }));
  document.getElementById("firmar-ext")?.addEventListener("click", async () => {
    const e = extension(borrador.ext.id);
    try {
      const mensaje = msg.mensajeBase ?? mensajeAFirmar(msg.partida);
      const firma = await e.firmar(mensaje, borrador.info.direccion, borrador.ext);
      if (!firma) throw new Error("sin firma");
      borrador.firma = firma;
      sonar.moneda();
      pintarReal(true);
    } catch (err) {
      borrador.errorBusqueda = t("real.error.ext", { nombre: e.nombre, msg: err?.message ?? String(err) });
      pintarReal(true);
    }
  });
  const copiar = async (texto, boton, marcar) => {
    try {
      await navigator.clipboard.writeText(texto);
      boton.textContent = t("real.copiado");
      if (marcar) {
        borrador.copiado = true;
        setTimeout(() => pintarReal(true), 400);
      }
    } catch {
      // sin portapapeles: se puede copiar a mano
    }
  };
  document.getElementById("copiar-mensaje")?.addEventListener("click", (ev) => copiar(document.getElementById("mensaje-firma").textContent, ev.currentTarget, true));
  document.getElementById("copiar-direccion")?.addEventListener("click", (ev) => copiar(borrador.info?.direccion ?? "", ev.currentTarget, false));
  const firma = document.getElementById("campo-firma");
  if (firma) {
    firma.oninput = () => {
      const antes = borrador.firma.trim().length >= 60;
      borrador.firma = firma.value;
      const ahora = borrador.firma.trim().length >= 60;
      if (antes !== ahora) pintarReal(true);
      else document.getElementById("comprometer").disabled = !ahora;
    };
  }
  const enviarUtxo = (datos) => {
    document.getElementById("error-real").hidden = true;
    document.getElementById("comprometer").disabled = true;
    mostrarEstado(t("real.comprobando"));
    sonar.clic();
    ws?.send(JSON.stringify({ tipo: "utxo", ...datos }));
  };
  document.getElementById("comprometer").onclick = () =>
    enviarUtxo({ outpoint: borrador.outpoint.trim(), firma: borrador.firma.trim() || undefined });
  document.getElementById("utxo-azar")?.addEventListener("click", () => enviarUtxo({ azar: true }));
  if (autoAzar && msg.practica && document.getElementById("utxo-azar")) {
    autoAzar = false;
    enviarUtxo({ azar: true });
  }
}

function pintarReal(soloTexto = false) {
  const msg = ultimo;
  const v = msg.vista;
  const prev = soloTexto ? v : anterior;
  const yo = msg.asiento;
  const rv = 1 - yo;
  const rivalNombre = msg.rivalEsBot ? t("bot") : t("rival");
  const de = msg.rivalEsBot ? t("del.bot") : t("del.rival");
  const fin = v.fin;
  const terminaAhora = Boolean(fin) && (!prev || !prev.fin) && !soloTexto;
  const destapaAhora = terminaAhora && fin.enfrentamiento;
  const criterioNuevo = Boolean(v.criterio) && (!prev || !prev.criterio) && !soloTexto;
  const resaltar = v.criterio ? [v.criterio.atributo] : [];

  // Foco del formulario, para no perderlo si llega un mensaje mientras se escribe.
  const enfocado = document.activeElement?.id;

  let rivalEstado = msg.rivalConectado ? "" : t("desconectado");
  if (!msg.rivalSentado) rivalEstado = t("real.buscando");
  else if (!fin && v.fase === "compromiso") rivalEstado = v.rivalComprometido ? t("real.comprometido") : `${t("real.esperando.utxo")} ${pensando}`;
  else if (!fin && v.fase === "decidir") rivalEstado = v.rivalHaDecidido ? t("listo") : pensando;

  const cartaRival = carta(v.rivalUtxo, {
    atributos: ATR_REAL,
    resaltar,
    titulo: v.rivalCompromiso ? `#${v.rivalCompromiso.slice(0, 8)}` : t("real.esperando.utxo"),
    clases: `${destapaAhora ? "voltear" : ""} ${claseFin(fin, rv)}`,
    retraso: 0.2,
  });
  // Con la mesa ya cerrada no se enseña el formulario: solo el resultado.
  const miZona = v.miUtxo
    ? filaCartas(carta(v.miUtxo, { atributos: ATR_REAL, resaltar, titulo: `${v.miUtxo.outpoint.slice(0, 8)}…:${v.miUtxo.outpoint.split(":")[1]}`, clases: claseFin(fin, yo) }), 1, t("tu.utxo"))
    : fin ? "" : formularioUtxo(msg);

  const boteTxt = fin ? sats(fin.bote) : v.miApuesta !== null ? sats(v.miApuesta) : "—";
  const etqBote = fin ? t("bote") : t("real.tu.apuesta");
  const estado = fin ? "" : !v.miUtxo ? "" : v.fase === "compromiso" ? t("real.est.rival") : v.acciones.length ? t("est.duelo") : t("est.duelo.elegido", { d: t(v.miDecision ?? "guerra") });

  let comparativa = "";
  if (fin?.enfrentamiento && v.miUtxo && v.rivalUtxo) {
    comparativa = comparativaFilas([{ c: criterioReal(v.criterio), mio: v.miUtxo, suyo: v.rivalUtxo }], terminaAhora, rivalNombre, { cmp: compararReal, fz: fuerzaReal });
  }
  const retrasoResultado = terminaAhora ? (fin.enfrentamiento ? 0.9 + 0.45 + 0.3 : 0.2) : 0;

  app.innerHTML = `
    <div class="mesa-cab"><span class="chip-modo">${t("real.titulo")} · ${REDES_REAL[msg.red]} · ${t(msg.practica ? "real.etq.practica" : "real.etq.firmada")}</span></div>
    ${panelJugador({ yo: false, nombre: rivalNombre, aportado: 0, turno: !fin && !v.rivalHaDecidido && v.fase === "decidir", estado: rivalEstado, esBot: msg.rivalEsBot, puestoTxt: fin ? sats(v.aportado[rv]) : `<span class="suave">${t("real.oculta")}</span>` })}
    ${filaCartas(cartaRival, 1, t("su.utxo", { de }))}
    ${!msg.rivalSentado && !fin ? `<div class="botones" style="margin-top:8px"><button class="btn" id="real-vs-bot">${t("real.bot.rival")}</button></div>` : ""}
    <div class="centro-mesa">
      <div class="bote-fila">
        <div class="bote"><div class="etq">${etqBote}</div><div class="cifra" style="font-size:1.6rem">${boteTxt}</div>${!fin && v.miApuesta !== null ? `<div class="etq" style="text-transform:none;letter-spacing:0">${t("real.menor")}</div>` : ""}</div>
        ${reloj()}
      </div>
      ${v.criterio ? criterios({ criterios: [criterioReal(v.criterio)] }, 1, [], criterioNuevo ? new Set([0]) : new Set()) : `<div class="criterios"><div class="criterio oculto"><span class="n">?</span>${t("criterio.oculto", { n: 1 })}</div></div>`}
    </div>
    ${miZona}
    ${panelJugador({ yo: true, nombre: t("tu"), aportado: 0, turno: v.acciones.length > 0, estado: "", puestoTxt: v.miUtxo ? `${fin ? "" : "≤ "}${sats(v.aportado[yo])}` : "—" })}
    <p class="estado-txt" id="estado-txt">${estado}</p>
    ${comparativa}
    ${fin ? resultadoReal(v, yo, msg, retrasoResultado) : justoDurante(msg)}
    ${v.acciones.length ? `
      <div class="acciones">
        <button class="btn primario brillo" data-accion="guerra">${t("guerra")}<small>${t("real.guerra.sub", { x: sats(v.miApuesta) })}</small></button>
        <button class="btn" data-accion="retirada">${t("retirada")}<small>${t("retirada.sub")}</small></button>
      </div>` : ""}`;

  enlazarFormulario(msg);
  if (enfocado) document.getElementById(enfocado)?.focus();
  app.querySelectorAll("[data-accion]").forEach((b) => (b.onclick = () => {
    sonar.clic();
    vibrar(15);
    app.querySelectorAll("[data-accion]").forEach((x) => (x.disabled = true));
    enviar(b.dataset.accion);
  }));
  document.getElementById("otra")?.addEventListener("click", () => {
    sonar.clic();
    autoAzar = modoRapido && msg.practica;
    empezarReal({ practica: msg.practica, contraBot: Boolean(sesion?.contraBot) });
  });
  document.getElementById("cambiar")?.addEventListener("click", () => {
    sesion = null;
    modoRapido = false;
    sesionTemporal.guardar("sesion", null);
    pintarInicioReal();
  });
  document.getElementById("verificar")?.addEventListener("click", () => verificarReal(msg));
  document.getElementById("real-vs-bot")?.addEventListener("click", (ev) => {
    ev.currentTarget.disabled = true;
    sonar.clic();
    api(`/api/real/${sesion.partida}/bot`, { asiento: sesion.asiento, token: sesion.token }).catch((e) => mostrarEstado(e.message));
  });
  pintarReloj();
  if (soloTexto) return;

  if (v.miUtxo && (!prev || !prev.miUtxo)) {
    sonar.moneda();
    vibrar(30);
  }
  if (criterioNuevo) sonar.revelar();
  if (prev && !fin && !prev.rivalComprometido && v.rivalComprometido) sonar.rival();
  if (prev && !fin && !prev.rivalHaDecidido && v.rivalHaDecidido) sonar.rival();
  if (terminaAhora) celebrar(v, yo, retrasoResultado, apuntarSats);
}

function apuntarSats(neto) {
  if (!sesion) return;
  const hechas = local.leer("partidasApuntadas", []);
  const clavePartida = `${sesion.partida}:${sesion.asiento}`;
  if (hechas.includes(clavePartida)) return;
  const antes = satsJuego;
  satsJuego += neto;
  local.guardar("satsJuego", satsJuego);
  local.guardar("partidasApuntadas", [...hechas, clavePartida].slice(-200));
  contar($fichas, antes, satsJuego, 900, satsCorto);
}

function resultadoReal(v, yo, msg, retraso) {
  const fin = v.fin;
  const neto = fin.neto[yo];
  const titulo = fin.ganador === yo ? t("victoria") : fin.ganador === null ? (fin.motivo === "enfrentamiento" ? t("empate") : t("devuelto")) : t("derrota");
  const clase = fin.ganador === yo ? "gana" : fin.ganador === null ? "neutro" : "pierde";
  const bote = fin.comision ? t("bote.comision", { b: sats(fin.bote), c: sats(fin.comision) }) : t("bote.sin", { b: sats(fin.bote) });
  const r = msg.revelacion;
  const enlaces = fin.enfrentamiento
    ? r.jugadores.map((p, j) => {
        const [txid, vout] = p.outpoint.split(":");
        return `<a class="enlace-pie" style="margin:0" href="${EXPLORADOR[msg.red]}/tx/${txid}#vout=${vout}" target="_blank" rel="noopener noreferrer">${j === yo ? t("tu") : esc(msg.rivalEsBot ? t("bot") : t("rival"))}: ${t("real.explorador")} ↗</a>`;
      }).join("<br>")
    : "";
  return `
    <div class="resultado ${clase}" style="--retraso:${retraso}s">
      <div class="grande">${titulo}</div>
      <div class="neto">${neto > 0 ? "+" : ""}${sats(neto)}</div>
      <div class="detalle">${t(`m.${fin.motivo}`)} ${bote}.</div>
      ${enlaces ? `<p class="peq" style="margin:10px 0 0">${enlaces}</p>` : ""}
      <div class="botones">
        <button class="btn primario brillo" id="otra">${t("otra")}</button>
        <button class="btn" id="cambiar">${t("cambiar")}</button>
      </div>
    </div>
    <details class="justo">
      <summary>${SVG_ESCUDO}${t("justo")}</summary>
      <p class="peq suave">${t("justo.despues")}</p>
      <p class="mono">${t("justo.compromiso")}: ${esc(r.compromiso)}<br>${t("justo.semilla.servidor")}: ${esc(r.semillaServidor)}<br>${t("justo.semillas")}: ${r.semillas.map(esc).join(" · ")}<br>
      ${r.jugadores.map((p, j) => `${t("real.compromiso")} ${j + 1}: ${esc(p?.compromiso ?? "—")}${p?.outpoint ? `<br>UTXO ${j + 1}: ${esc(p.outpoint)} · sal ${esc(p.sal)}` : ""}`).join("<br>")}</p>
      <button class="btn cian" id="verificar" style="width:100%">${t("verificar")}</button>
      <p id="verif" class="peq"></p>
    </details>`;
}

// Comprueba el compromiso del servidor, el criterio sorteado y los compromisos de los UTXOs destapados.
async function verificarReal(msg) {
  const salida = document.getElementById("verif");
  salida.textContent = t("verificando");
  const r = msg.revelacion;
  try {
    const errores = [];
    if ((await compromisoDe(r.semillaServidor)) !== r.compromiso) errores.push("semilla");
    const azar = await crearAzar(r.semillaServidor, r.semillas[0], r.semillas[1], r.nonce);
    const c = generarCriterioReal(azar);
    if (r.criterio && (c.atributo !== r.criterio.atributo || c.sentido !== r.criterio.sentido)) errores.push("criterio");
    for (const p of r.jugadores) {
      if (p?.outpoint && (await sha256Hex(`${p.outpoint}:${p.sal}`)) !== p.compromiso) errores.push(`UTXO ${p.outpoint}`);
    }
    salida.innerHTML = errores.length
      ? `<span class="verif-mal">${t("verif.mal")}</span> ${esc(errores.join(", "))}`
      : `<span class="verif-ok">${t("real.verif.compromisos")}</span>`;
    if (!errores.length) sonar.moneda();
  } catch (err) {
    salida.innerHTML = `<span class="verif-mal">${t("verif.mal")}</span> ${esc(err.message)}`;
  }
}

// ---------- arranque ----------
aplicarMovimiento();
pintarCromo();
// «Jugar ya» desde las páginas comerciales: /?jugar=real o /?jugar=clasico entra directo contra el bot.
const jugarYa = new URLSearchParams(location.search).get("jugar");
if (jugarYa) history.replaceState(null, "", location.pathname);
sesion = sesionTemporal.leer("sesion");
if (jugarYa === "real") {
  eleccionReal = { red: "mainnet" };
  autoAzar = modoRapido = true;
  empezarReal({ practica: true, contraBot: true });
} else if (jugarYa === "clasico") {
  eleccion = { modo: "duelo", nivel: CONFIG.niveles[0] };
  empezar(true);
} else if (sesion && Date.now() - (sesion.creada ?? 0) < 30 * 60 * 1000) conectar();
else pintarInicio();
