// Las partidas no se guardan para siempre: 24 horas después de crearse se borra todo su contenido
// (jugadas, UTXOs y firmas), hayan terminado o no. VIDA_PARTIDA_MS permite acortarlo en las pruebas.
const VIDA_MS = 24 * 3600 * 1000;

export const caducaEn = (env, meta) => meta.creada + (Number(env.VIDA_PARTIDA_MS) || VIDA_MS);

/** Borra la partida si ya ha caducado. Devuelve true si no queda nada que hacer. */
export async function borrarSiCaduco(objeto) {
  const { ctx, env, meta } = objeto;
  if (meta && Date.now() < caducaEn(env, meta) - 50) return false;
  for (const ws of ctx.getWebSockets()) ws.close(4001, "partida caducada");
  await ctx.storage.deleteAll();
  objeto.meta = undefined;
  objeto.juego = undefined;
  return true;
}
