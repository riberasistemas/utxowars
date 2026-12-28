// Durable Object de una partida de UTXO Wars Real.
// - Lee cada UTXO de la cadena y, en partidas firmadas, comprueba la firma del dueño.
// - Oculta el UTXO de cada jugador tras un compromiso hasta el final.
// - Criterio con azar comprobable; plazos; bot solo en el modo práctica.
import { DurableObject } from "cloudflare:workers";
import * as R from "../public/motor/real.js";
import { crearAzar, compromisoDe, semillaAlAzar, sha256Hex } from "../public/motor/azar.js";
import { CONFIG } from "../public/motor/config.js";
import { CONFIRMACIONES, leerUtxo, sigueSinGastar, utxoAlAzar } from "./bitcoin/cadena.js";
import { verificarFirma } from "./bitcoin/firma.js";
import { borrarSiCaduco, caducaEn } from "./caducidad.js";

const SEGUNDOS_COMPROMISO = 300; // tiempo para elegir UTXO y firmar con la cartera
const RETRASO_BOT_MS = 1500;

export class MesaReal extends DurableObject {
  async cargar() {
    this.meta ??= await this.ctx.storage.get("meta");
    if (this.juego === undefined) this.juego = (await this.ctx.storage.get("juego")) ?? null;
  }

  async guardar() {
    await this.ctx.storage.put({ meta: this.meta, juego: this.juego });
  }

  get id() {
    return this.ctx.id.toString();
  }

  async preparar({ red, practica, contraBot }) {
    const semillaServidor = semillaAlAzar();
    this.meta = {
      red,
      practica,
      tokens: [null, null],
      bot: null,
      semillaServidor,
      compromiso: await compromisoDe(semillaServidor),
      nonce: 0,
      semillas: [null, null],
      plazos: [null, null],
      botEn: null,
      candados: [],
      creada: Date.now(),
    };
    this.juego = R.nuevoEstado(R.MESA_DEMO, CONFIG);
    if (contraBot) this.sentarBot(1);
    await this.ctx.storage.setAlarm(caducaEn(this.env, this.meta));
    await this.guardar();
  }

  // El bot se sienta al momento; su UTXO lo elige en segundo plano (alarma inmediata),
  // para que abrir la mesa no espere a la API de la cadena.
  sentarBot(asiento) {
    this.meta.bot = asiento;
    this.meta.tokens[asiento] = "bot";
    this.meta.semillas[asiento] = semillaAlAzar(16);
    this.meta.botUtxoPendiente = true;
  }

  async comprometerBot() {
    this.meta.botUtxoPendiente = false;
    for (let intento = 0; intento < 3; intento++) {
      try {
        const utxo = await utxoAlAzar({ red: this.meta.red });
        await this.comprometerUtxo(this.meta.bot, utxo, null);
        return;
      } catch {
        // la API de la cadena falló: se reintenta
      }
    }
    this.juego = R.cancelar(this.juego);
  }

  async reservar() {
    await this.cargar();
    const asiento = this.meta.tokens.indexOf(null);
    if (asiento === -1) return { error: "partida llena" };
    const token = semillaAlAzar(16);
    this.meta.tokens[asiento] = token;
    await this.programar();
    await this.guardar();
    await this.difundir();
    return { asiento, token, compromiso: this.meta.compromiso, red: this.meta.red, practica: this.meta.practica };
  }

  async rellenarConBot(asiento, token) {
    await this.cargar();
    if (!this.autorizado(asiento, token)) return { error: "no autorizado" };
    const libre = this.meta.tokens.indexOf(null);
    if (libre === -1) return { ok: true, yaHabiaRival: true };
    this.sentarBot(libre);
    await this.intentarCriterio();
    await this.programar();
    await this.guardar();
    await this.difundir();
    return { ok: true };
  }

  autorizado(asiento, token) {
    return (asiento === 0 || asiento === 1) && typeof token === "string" && this.meta?.tokens[asiento] === token && token !== "bot";
  }

  // ---------- WebSocket ----------
  async fetch(request) {
    await this.cargar();
    if (!this.meta) return new Response("partida no encontrada", { status: 404 });
    const url = new URL(request.url);
    const asiento = Number(url.searchParams.get("asiento"));
    if (!this.autorizado(asiento, url.searchParams.get("token"))) return new Response("no autorizado", { status: 401 });
    if (request.headers.get("upgrade") !== "websocket") return new Response("se esperaba WebSocket", { status: 426 });
    const { 0: cliente, 1: servidor } = new WebSocketPair();
    for (const viejo of this.ctx.getWebSockets(String(asiento))) viejo.close(4000, "otra conexión");
    this.ctx.acceptWebSocket(servidor, [String(asiento)]);
    await this.difundir();
    return new Response(null, { status: 101, webSocket: cliente });
  }

  async webSocketMessage(ws, mensaje) {
    await this.cargar();
    const asiento = Number(this.ctx.getTags(ws)[0]);
    let datos;
    try {
      datos = JSON.parse(mensaje);
    } catch {
      return;
    }
    try {
      if (datos.tipo === "semilla" && this.meta.semillas[asiento] === null) {
        this.meta.semillas[asiento] = String(datos.semilla ?? "").slice(0, 64) || semillaAlAzar(16);
      } else if (datos.tipo === "utxo" && R.fase(this.juego) === "compromiso" && !this.juego.jugadores[asiento]) {
        await this.recibirUtxo(asiento, datos);
      } else if (datos.tipo === "accion" && R.fase(this.juego) === "decidir") {
        await this.aplicar(asiento, datos.accion);
      } else {
        return;
      }
      await this.intentarCriterio();
    } catch (err) {
      ws.send(JSON.stringify({ tipo: "error", mensaje: err.message }));
      return;
    }
    await this.programar();
    await this.guardar();
    await this.difundir();
  }

  async webSocketClose() {
    await this.difundir();
  }

  // ---------- compromiso ----------
  async recibirUtxo(asiento, { outpoint, firma, azar }) {
    let utxo;
    if (azar) {
      if (!this.meta.practica) throw new Error("en una partida firmada tienes que traer tu propio UTXO");
      utxo = await utxoAlAzar({ red: this.meta.red });
    } else {
      const minConfirmaciones = this.meta.practica ? 1 : CONFIRMACIONES[this.meta.red];
      utxo = await leerUtxo(outpoint, { red: this.meta.red, minConfirmaciones });
    }
    if (!this.meta.practica) {
      const mensaje = R.mensajeAFirmar(this.id);
      if (!verificarFirma(utxo.direccion, mensaje, String(firma ?? ""))) {
        throw new Error(`la firma no es válida para la dirección ${utxo.direccion} y el mensaje «${mensaje}». Firma exactamente ese mensaje, sin espacios ni saltos de línea de más.`);
      }
      if (!(await this.candados().tomar(utxo.outpoint, this.id))) {
        throw new Error("ese UTXO ya se está jugando en otra partida; espera a que termine o trae otro");
      }
      (this.meta.candados ??= []).push(utxo.outpoint);
    }
    await this.comprometerUtxo(asiento, utxo, firma ?? null);
  }

  async comprometerUtxo(asiento, utxo, firma) {
    const sal = semillaAlAzar(16);
    const compromiso = await sha256Hex(`${utxo.outpoint}:${sal}`);
    this.juego = R.comprometer(this.juego, asiento, { utxo, compromiso, sal, firma });
    this.meta.plazos[asiento] = null;
  }

  async intentarCriterio() {
    const listos = !this.juego.jugadores.includes(null) && !this.meta.semillas.includes(null) && !this.juego.criterio;
    if (!listos) return;
    const azar = await crearAzar(this.meta.semillaServidor, this.meta.semillas[0], this.meta.semillas[1], this.meta.nonce);
    this.juego = R.fijarCriterio(this.juego, azar);
  }

  // ---------- decisiones ----------
  async aplicar(asiento, accion) {
    const previo = this.juego;
    const nuevo = R.aplicar(previo, asiento, accion);
    this.meta.plazos[asiento] = null;
    // Al destapar en una partida firmada: los dos UTXOs tienen que seguir sin gastar.
    // Si la cadena no responde, no se da por bueno: se anula la partida y se devuelve todo.
    if (nuevo.fin?.enfrentamiento && !this.meta.practica) {
      for (const j of [0, 1]) {
        const vivo = await this.comprobarSinGastar(previo.jugadores[j].utxo.outpoint);
        if (vivo === null) {
          this.juego = R.cancelar(previo, "sin-comprobar");
          return;
        }
        if (!vivo) {
          this.juego = R.descalificar(previo, j);
          return;
        }
      }
    }
    this.juego = nuevo;
  }

  // true/false según la cadena; null si no se pudo comprobar tras varios intentos.
  async comprobarSinGastar(outpoint) {
    for (let intento = 0; intento < 3; intento++) {
      try {
        return await sigueSinGastar(outpoint, { red: this.meta.red });
      } catch {
        // la API de la cadena falló: se reintenta
      }
    }
    return null;
  }

  candados() {
    return this.env.CANDADOS.get(this.env.CANDADOS.idFromName("utxos"));
  }

  async soltarCandados() {
    const lista = this.meta.candados ?? [];
    this.meta.candados = [];
    // Si falla, el candado caduca solo.
    await Promise.all(lista.map((o) => this.candados().soltar(o, this.id).catch(() => {})));
  }

  async programar() {
    const fase = R.fase(this.juego);
    if (fase === "fin") {
      await this.soltarCandados();
      this.meta.plazos = [null, null];
      this.meta.botEn = null;
      await this.ctx.storage.setAlarm(caducaEn(this.env, this.meta)); // la siguiente alarma la borra
      return;
    }
    for (const j of [0, 1]) {
      const humano = j !== this.meta.bot && this.meta.tokens[j] !== null;
      const pendiente = humano && (fase === "compromiso" ? !this.juego.jugadores[j] : R.acciones(this.juego, j).length > 0);
      if (!pendiente) this.meta.plazos[j] = null;
      else this.meta.plazos[j] ??= Date.now() + (fase === "compromiso" ? SEGUNDOS_COMPROMISO : CONFIG.segundosPorDecision) * 1000;
    }
    const botPendiente = this.meta.bot !== null && R.acciones(this.juego, this.meta.bot).length > 0;
    if (!botPendiente) this.meta.botEn = null;
    else this.meta.botEn ??= Date.now() + RETRASO_BOT_MS;
    const proxima = Math.min(...this.meta.plazos.map((p) => p ?? Infinity), this.meta.botEn ?? Infinity, this.meta.botUtxoPendiente ? Date.now() : Infinity);
    await this.ctx.storage.setAlarm(Math.min(proxima, caducaEn(this.env, this.meta)));
  }

  async alarm() {
    await this.cargar();
    if (await borrarSiCaduco(this)) return;
    if (!this.juego || R.fase(this.juego) === "fin") {
      await this.ctx.storage.setAlarm(caducaEn(this.env, this.meta));
      return;
    }
    const ahora = Date.now();
    if (this.meta.botUtxoPendiente) {
      await this.comprometerBot();
      await this.intentarCriterio();
    }
    if (this.meta.botEn && ahora >= this.meta.botEn - 50) {
      this.meta.botEn = null;
      const b = this.meta.bot;
      const p = R.fuerzaReal(this.juego.jugadores[b].utxo, this.juego.criterio) + (Math.random() - 0.5) * 0.2;
      if (R.acciones(this.juego, b).length) await this.aplicar(b, p > 0.45 ? "guerra" : "retirada");
    }
    for (const j of [0, 1]) {
      const plazo = this.meta.plazos[j];
      if (!plazo || ahora < plazo - 50 || R.fase(this.juego) === "fin") continue;
      if (R.fase(this.juego) === "compromiso") this.juego = R.cancelar(this.juego);
      else if (R.acciones(this.juego, j).length) await this.aplicar(j, R.porDefecto());
      this.meta.plazos[j] = null;
    }
    await this.programar();
    await this.guardar();
    await this.difundir();
  }

  // ---------- estado para cada jugador ----------
  mensajePara(asiento) {
    const conectado = (j) => j === this.meta.bot || this.ctx.getWebSockets(String(j)).length > 0;
    const base = {
      tipo: "estado",
      real: true,
      asiento,
      partida: this.id,
      red: this.meta.red,
      practica: this.meta.practica,
      compromiso: this.meta.compromiso,
      mensajeBase: R.mensajeAFirmar(this.id),
      rivalEsBot: this.meta.bot === 1 - asiento,
      rivalSentado: this.meta.tokens[1 - asiento] !== null,
      rivalConectado: conectado(1 - asiento),
      miSemilla: this.meta.semillas[asiento],
      plazo: this.meta.plazos[asiento],
      ahora: Date.now(),
      vista: R.vista(this.juego, asiento),
    };
    if (this.juego.fin) {
      base.revelacion = {
        semillaServidor: this.meta.semillaServidor,
        compromiso: this.meta.compromiso,
        semillas: this.meta.semillas,
        nonce: this.meta.nonce,
        criterio: this.juego.criterio,
        // Sin enfrentamiento no se destapa nada: solo los compromisos.
        jugadores: this.juego.jugadores.map((p) => {
          if (!p) return null;
          return this.juego.fin.enfrentamiento ? { outpoint: p.utxo.outpoint, sal: p.sal, compromiso: p.compromiso, firma: p.firma } : { compromiso: p.compromiso };
        }),
      };
    }
    return base;
  }

  async difundir() {
    for (const j of [0, 1]) {
      const mensaje = JSON.stringify(this.mensajePara(j));
      for (const ws of this.ctx.getWebSockets(String(j))) {
        try {
          ws.send(mensaje);
        } catch {
          // conexión cerrada
        }
      }
    }
  }
}
