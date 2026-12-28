// UTXO Wars — servidor de la demo (fichas de juego, sin dinero real).
// - Worker: sirve la web (public/) y la API /api/*.
// - Vestibulo (Durable Object, uno por modo y nivel): empareja jugadores.
// - Partida (Durable Object, uno por partida): reglas, turnos, tiempos, bot y juego justo.
import { DurableObject } from "cloudflare:workers";
import { MODOS, nuevaPartida } from "../public/motor/modos.js";
import { compromisoDe, semillaAlAzar } from "../public/motor/azar.js";
import { decidir } from "../public/motor/bot.js";
import { CONFIG } from "../public/motor/config.js";
import { CONFIRMACIONES, REDES, leerUtxo, listarUtxosDireccion } from "./bitcoin/cadena.js";

import { borrarSiCaduco, caducaEn } from "./caducidad.js";

export { MesaReal } from "./mesa-real.js";
export { Candados } from "./candados.js";

const RETRASO_BOT_MS = 1200;
const ESPERA_VESTIBULO_MS = 5 * 60 * 1000; // un hueco libre caduca a los 5 min

const json = (datos, estado = 200) =>
  new Response(JSON.stringify(datos), { status: estado, headers: { "content-type": "application/json; charset=utf-8" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    // POST /api/jugar { modo, nivel, contraBot }
    if (url.pathname === "/api/jugar" && request.method === "POST") {
      const { modo, nivel, contraBot } = await request.json().catch(() => ({}));
      if (!MODOS[modo] || !CONFIG.niveles.includes(nivel)) return json({ error: "modo o nivel no válido" }, 400);
      if (contraBot) {
        const id = env.PARTIDA.newUniqueId();
        const stub = env.PARTIDA.get(id);
        await stub.preparar({ modo, nivel, contraBot: true });
        return json({ partida: id.toString(), ...(await stub.reservar()) });
      }
      const vestibulo = env.VESTIBULO.get(env.VESTIBULO.idFromName(`${modo}:${nivel}`));
      return json(await vestibulo.emparejar({ modo, nivel }));
    }

    // POST /api/real/jugar { red, practica, contraBot } — UTXO Wars Real
    if (url.pathname === "/api/real/jugar" && request.method === "POST") {
      const { red, practica, contraBot } = await request.json().catch(() => ({}));
      if (!REDES[red]) return json({ error: "red no válida" }, 400);
      try {
        if (contraBot) {
          const id = env.MESA_REAL.newUniqueId();
          const stub = env.MESA_REAL.get(id);
          await stub.preparar({ red, practica: Boolean(practica), contraBot: true });
          return json({ partida: id.toString(), ...(await stub.reservar()) });
        }
        const vestibulo = env.VESTIBULO.get(env.VESTIBULO.idFromName(`real:${red}:${practica ? "practica" : "firmada"}`));
        return json(await vestibulo.emparejar({ tipo: "real", red, practica: Boolean(practica) }));
      } catch (err) {
        return json({ error: `no se pudo preparar la mesa: ${err.message}` }, 502);
      }
    }

    // GET /api/real/utxo?red=&outpoint= — consulta previa para el asistente de firma
    if (url.pathname === "/api/real/utxo" && request.method === "GET") {
      const red = url.searchParams.get("red");
      if (!REDES[red]) return json({ error: "red no válida" }, 400);
      try {
        const u = await leerUtxo(url.searchParams.get("outpoint") ?? "", { red, minConfirmaciones: CONFIRMACIONES[red] });
        return json({ direccion: u.direccion, valor: u.valor, script: u.script, antiguedad: u.antiguedad, comision: u.comision });
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }

    // GET /api/real/direccion?red=&direccion= — UTXOs de una dirección
    if (url.pathname === "/api/real/direccion" && request.method === "GET") {
      const red = url.searchParams.get("red");
      if (!REDES[red]) return json({ error: "red no válida" }, 400);
      try {
        return json({ utxos: await listarUtxosDireccion(url.searchParams.get("direccion") ?? "", { red }) });
      } catch (err) {
        return json({ error: err.message }, 400);
      }
    }

    // GET /api/real/:id/ws  ·  POST /api/real/:id/bot
    const mr = url.pathname.match(/^\/api\/real\/([0-9a-f]{64})\/(ws|bot)$/);
    if (mr) {
      let id;
      try {
        id = env.MESA_REAL.idFromString(mr[1]);
      } catch {
        return json({ error: "partida no válida" }, 404);
      }
      const stub = env.MESA_REAL.get(id);
      if (mr[2] === "ws") return stub.fetch(request);
      if (request.method === "POST") {
        const { asiento, token } = await request.json().catch(() => ({}));
        return json(await stub.rellenarConBot(asiento, token));
      }
    }

    // GET /api/partida/:id/ws?asiento=&token=  (WebSocket)
    // POST /api/partida/:id/bot  { asiento, token }  — rellenar el hueco con el bot
    const m = url.pathname.match(/^\/api\/partida\/([0-9a-f]{64})\/(ws|bot)$/);
    if (m) {
      let id;
      try {
        id = env.PARTIDA.idFromString(m[1]);
      } catch {
        return json({ error: "partida no válida" }, 404);
      }
      const stub = env.PARTIDA.get(id);
      if (m[2] === "ws") return stub.fetch(request);
      if (request.method === "POST") {
        const { asiento, token } = await request.json().catch(() => ({}));
        return json(await stub.rellenarConBot(asiento, token));
      }
    }
    return json({ error: "no encontrado" }, 404);
  },
};

export class Vestibulo extends DurableObject {
  // tipo "clasico" (modo y nivel) o "real" (red y práctica/firmada).
  async emparejar({ tipo = "clasico", modo, nivel, red, practica }) {
    const ns = tipo === "real" ? this.env.MESA_REAL : this.env.PARTIDA;
    const hueco = await this.ctx.storage.get("hueco");
    if (hueco && Date.now() - hueco.creado < ESPERA_VESTIBULO_MS) {
      await this.ctx.storage.delete("hueco");
      const stub = ns.get(ns.idFromString(hueco.partida));
      const plaza = await stub.reservar();
      if (!plaza.error) return { partida: hueco.partida, ...plaza };
    }
    const id = ns.newUniqueId();
    const stub = ns.get(id);
    if (tipo === "real") await stub.preparar({ red, practica, contraBot: false });
    else await stub.preparar({ modo, nivel, contraBot: false });
    await this.ctx.storage.put("hueco", { partida: id.toString(), creado: Date.now() });
    return { partida: id.toString(), ...(await stub.reservar()) };
  }
}

export class Partida extends DurableObject {
  // ---------- estado guardado ----------
  // meta: { modo, nivel, tokens: [t0|null, t1|null], bot: 0|1|null, semillaServidor, compromiso, nonce,
  //         semillas: [s0|null, s1|null], plazos: [p0|null, p1|null], botEn }
  // juego: estado del motor (o null hasta que los dos dan su semilla)

  async cargar() {
    this.meta ??= await this.ctx.storage.get("meta");
    if (this.juego === undefined) this.juego = (await this.ctx.storage.get("juego")) ?? null;
  }

  async guardar() {
    await this.ctx.storage.put({ meta: this.meta, juego: this.juego });
  }

  async preparar({ modo, nivel, contraBot }) {
    const semillaServidor = semillaAlAzar();
    this.meta = {
      modo,
      nivel,
      tokens: [null, null],
      bot: null,
      semillaServidor,
      compromiso: await compromisoDe(semillaServidor),
      nonce: 0,
      semillas: [null, null],
      plazos: [null, null],
      botEn: null,
      creada: Date.now(),
    };
    this.juego = null;
    if (contraBot) this.sentarBot(1);
    await this.ctx.storage.setAlarm(caducaEn(this.env, this.meta));
    await this.guardar();
  }

  sentarBot(asiento) {
    this.meta.bot = asiento;
    this.meta.tokens[asiento] = "bot";
    this.meta.semillas[asiento] = semillaAlAzar(16);
  }

  // Reserva el primer asiento libre. Devuelve el compromiso ANTES de recibir la semilla del jugador.
  async reservar() {
    await this.cargar();
    const asiento = this.meta.tokens.indexOf(null);
    if (asiento === -1) return { error: "partida llena" };
    const token = semillaAlAzar(16);
    this.meta.tokens[asiento] = token;
    await this.guardar();
    await this.difundir();
    return { asiento, token, compromiso: this.meta.compromiso, modo: this.meta.modo, nivel: this.meta.nivel };
  }

  async rellenarConBot(asiento, token) {
    await this.cargar();
    if (!this.autorizado(asiento, token)) return { error: "no autorizado" };
    const libre = this.meta.tokens.indexOf(null);
    if (libre === -1) return { ok: true, yaHabiaRival: true };
    this.sentarBot(libre);
    await this.empezarSiListo();
    await this.guardar();
    await this.difundir();
    return { ok: true };
  }

  autorizado(asiento, token) {
    return (asiento === 0 || asiento === 1) && typeof token === "string" && this.meta?.tokens[asiento] === token && token !== "bot";
  }

  // ---------- WebSocket (con hibernación) ----------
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
      if (datos.tipo === "semilla" && this.meta.semillas[asiento] === null && !this.juego) {
        this.meta.semillas[asiento] = String(datos.semilla ?? "").slice(0, 64) || semillaAlAzar(16);
        await this.empezarSiListo();
      } else if (datos.tipo === "accion" && this.juego && !this.juego.fin) {
        this.aplicar(asiento, datos.accion);
      } else {
        return;
      }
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

  // ---------- juego ----------
  async empezarSiListo() {
    if (this.juego || this.meta.semillas.includes(null) || this.meta.tokens.includes(null)) return;
    this.juego = await nuevaPartida({
      modo: this.meta.modo,
      apuestaBase: this.meta.nivel,
      semillaServidor: this.meta.semillaServidor,
      semillas: this.meta.semillas,
      nonce: this.meta.nonce,
    });
    await this.programar();
  }

  aplicar(asiento, accion) {
    this.juego = MODOS[this.meta.modo].aplicar(this.juego, asiento, accion);
    this.meta.plazos[asiento] = null; // su siguiente decisión tendrá plazo nuevo
  }

  // Cada persona con una decisión pendiente tiene su plazo (15 s desde que empezó
  // esa decisión); el bot juega con un pequeño retraso. Una sola alarma: la más próxima.
  async programar() {
    const m = MODOS[this.meta.modo];
    if (!this.juego || this.juego.fin) {
      this.meta.plazos = [null, null];
      this.meta.botEn = null;
      await this.ctx.storage.setAlarm(caducaEn(this.env, this.meta)); // la siguiente alarma la borra
      return;
    }
    for (const j of [0, 1]) {
      const pendiente = j !== this.meta.bot && m.acciones(this.juego, j).length > 0;
      if (!pendiente) this.meta.plazos[j] = null;
      else this.meta.plazos[j] ??= Date.now() + CONFIG.segundosPorDecision * 1000;
    }
    const botPendiente = this.meta.bot !== null && m.acciones(this.juego, this.meta.bot).length > 0;
    if (!botPendiente) this.meta.botEn = null;
    else this.meta.botEn ??= Date.now() + RETRASO_BOT_MS;
    const proxima = Math.min(...this.meta.plazos.map((p) => p ?? Infinity), this.meta.botEn ?? Infinity);
    await this.ctx.storage.setAlarm(Math.min(proxima, caducaEn(this.env, this.meta)));
  }

  async alarm() {
    await this.cargar();
    if (await borrarSiCaduco(this)) return;
    if (!this.juego || this.juego.fin) {
      await this.ctx.storage.setAlarm(caducaEn(this.env, this.meta));
      return;
    }
    const m = MODOS[this.meta.modo];
    const ahora = Date.now();
    if (this.meta.botEn && ahora >= this.meta.botEn - 50) {
      this.meta.botEn = null;
      const accion = decidir(m.vista(this.juego, this.meta.bot));
      if (accion !== null) this.aplicar(this.meta.bot, accion);
    }
    for (const j of [0, 1]) {
      const plazo = this.meta.plazos[j];
      if (plazo && ahora >= plazo - 50 && !this.juego.fin && m.acciones(this.juego, j).length) {
        this.aplicar(j, m.porDefecto(this.juego, j));
      }
    }
    await this.programar();
    await this.guardar();
    await this.difundir();
  }

  // ---------- envío del estado a cada jugador ----------
  mensajePara(asiento) {
    const conectado = (j) => j === this.meta.bot || this.ctx.getWebSockets(String(j)).length > 0;
    const base = {
      tipo: "estado",
      asiento,
      modo: this.meta.modo,
      nivel: this.meta.nivel,
      compromiso: this.meta.compromiso,
      rivalEsBot: this.meta.bot === 1 - asiento,
      rivalSentado: this.meta.tokens[1 - asiento] !== null,
      rivalConectado: conectado(1 - asiento),
      miSemilla: this.meta.semillas[asiento],
      plazo: this.meta.plazos[asiento],
      ahora: Date.now(),
      vista: this.juego ? MODOS[this.meta.modo].vista(this.juego, asiento) : null,
    };
    if (this.juego?.fin) {
      base.revelacion = {
        modo: this.meta.modo,
        apuestaBase: this.meta.nivel,
        semillaServidor: this.meta.semillaServidor,
        compromiso: this.meta.compromiso,
        semillas: this.meta.semillas,
        nonce: this.meta.nonce,
        historial: this.juego.historial,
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
          // conexión cerrada: se ignora
        }
      }
    }
  }
}
