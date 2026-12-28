// Candado global de UTXOs (una sola instancia): en partidas firmadas, un mismo UTXO solo puede
// estar en una partida a la vez. Evita jugar varias mesas con él o enfrentar dos cuentas de la
// misma persona con el mismo UTXO. Se suelta al terminar la partida; caduca solo por si acaso.
import { DurableObject } from "cloudflare:workers";

const CADUCA_MS = 30 * 60 * 1000;

export class Candados extends DurableObject {
  async tomar(outpoint, partida) {
    const clave = `u:${outpoint}`;
    const actual = await this.ctx.storage.get(clave);
    if (actual && actual.partida !== partida && actual.hasta > Date.now()) return false;
    await this.ctx.storage.put(clave, { partida, hasta: Date.now() + CADUCA_MS });
    return true;
  }

  async soltar(outpoint, partida) {
    const clave = `u:${outpoint}`;
    const actual = await this.ctx.storage.get(clave);
    if (actual?.partida === partida) await this.ctx.storage.delete(clave);
  }
}
