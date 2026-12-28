// Juega una partida completa en producción por WebSocket, como el navegador, para comprobar que todo funciona.
// BASE=https://… para probar otra dirección; por defecto, la local.
// Uso: node scripts/prueba_partida.mjs real   |   node scripts/prueba_partida.mjs clasico duelo|rondas|poker
const BASE = process.env.BASE || "http://localhost:8787";
const tipo = process.argv[2] ?? "real", modo = process.argv[3] ?? "duelo", real = tipo === "real";
const t0 = Date.now(); const ms = () => ((Date.now() - t0) / 1000).toFixed(1) + " s";
const r = await fetch(`${BASE}/api/${real ? "real/jugar" : "jugar"}`, { method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify(real ? { red: "mainnet", practica: true, contraBot: true } : { modo, nivel: 100, contraBot: true }) });
const p = await r.json();
const ws = new WebSocket(`${BASE.replace("http", "ws")}/api/${real ? "real" : "partida"}/${p.partida}/ws?asiento=${p.asiento}&token=${p.token}`);
let utxo = false, acciones = 0;
const fin = new Promise((ok) => {
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.tipo === "error") return console.log(ms(), "ERROR:", m.mensaje);
    if (m.tipo !== "estado") return;
    if (m.miSemilla === null) ws.send(JSON.stringify({ tipo: "semilla", semilla: "abcdef0123456789" }));
    const v = m.vista;
    if (real && !utxo && v && !v.miUtxo && v.fase === "compromiso") { utxo = true; ws.send(JSON.stringify({ tipo: "utxo", azar: true })); }
    if (v?.acciones?.length && acciones++ < 20) {
      const a = ["guerra", "igualar", "pasar"].find((x) => v.acciones.includes(x)) ?? v.acciones[0];
      ws.send(JSON.stringify({ tipo: "accion", accion: a }));
    }
    if (v?.fin) { console.log(ms(), `OK ${tipo} ${real ? "" : modo}: ${v.fin.motivo}, bote ${v.fin.bote}, comisión ${v.fin.comision}`); ok(); }
  };
  ws.onerror = () => { console.log(ms(), "ERROR de conexión"); ok(); };
});
await Promise.race([fin, new Promise((res) => setTimeout(() => { console.log(ms(), "ERROR: no terminó en 60 s"); res(); }, 60000))]);
ws.close(); process.exit(0);
