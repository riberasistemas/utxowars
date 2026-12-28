// Carteras: instrucciones por cartera y conexión con extensiones del navegador.
// Las extensiones se detectan solas; si no hay ninguna, se usa copiar y pegar.
// OJO: las APIs de las extensiones están implementadas según su documentación y no se han probado
// con cada extensión instalada; si una falla, el flujo de copiar y pegar sigue funcionando.

// Pasos para firmar un mensaje en cada cartera (clave de textos: cartera.<id>.<n>).
export const CARTERAS = [
  { id: "sparrow", nombre: "Sparrow", pasos: 4 },
  { id: "electrum", nombre: "Electrum", pasos: 4 },
  { id: "bluewallet", nombre: "BlueWallet", pasos: 4 },
  { id: "trezor", nombre: "Trezor Suite", pasos: 4 },
  { id: "ledger", nombre: "Ledger", pasos: 2 },
  { id: "core", nombre: "Bitcoin Core", pasos: 3 },
  { id: "otra", nombre: "Otra", pasos: 2 },
];

// Extensiones del navegador con firma BIP-322.
const EXTENSIONES = [
  {
    id: "unisat",
    nombre: "Unisat",
    disponible: () => Boolean(window.unisat),
    async conectar() {
      const [direccion] = await window.unisat.requestAccounts();
      return { direccion };
    },
    firmar: (mensaje) => window.unisat.signMessage(mensaje, "bip322-simple"),
  },
  {
    id: "okx",
    nombre: "OKX Wallet",
    disponible: () => Boolean(window.okxwallet?.bitcoin),
    async conectar() {
      const r = await window.okxwallet.bitcoin.connect();
      return { direccion: r.address };
    },
    firmar: (mensaje) => window.okxwallet.bitcoin.signMessage(mensaje, "bip322-simple"),
  },
  {
    id: "xverse",
    nombre: "Xverse",
    disponible: () => Boolean(window.XverseProviders?.BitcoinProvider),
    async conectar() {
      const r = await window.XverseProviders.BitcoinProvider.request("getAccounts", { purposes: ["payment"] });
      const cuenta = (r.result ?? r)[0];
      if (!cuenta?.address) throw new Error(r.error?.message ?? "Xverse no devolvió ninguna dirección");
      return { direccion: cuenta.address };
    },
    async firmar(mensaje, direccion) {
      const r = await window.XverseProviders.BitcoinProvider.request("signMessage", { address: direccion, message: mensaje, protocol: "BIP322" });
      if (r.error) throw new Error(r.error.message);
      return r.result?.signature ?? r.signature;
    },
  },
  {
    id: "leather",
    nombre: "Leather",
    disponible: () => Boolean(window.LeatherProvider),
    async conectar() {
      const r = await window.LeatherProvider.request("getAddresses");
      const btc = (r.result?.addresses ?? []).filter((a) => a.symbol === "BTC");
      const elegida = btc.find((a) => a.type === "p2wpkh") ?? btc[0];
      if (!elegida) throw new Error("Leather no devolvió ninguna dirección bitcoin");
      return { direccion: elegida.address, tipo: elegida.type };
    },
    async firmar(mensaje, direccion, extra) {
      const r = await window.LeatherProvider.request("signMessage", { message: mensaje, paymentType: extra?.tipo ?? "p2wpkh" });
      return r.result?.signature;
    },
  },
];

export const extensionesDisponibles = () => EXTENSIONES.filter((e) => {
  try {
    return e.disponible();
  } catch {
    return false;
  }
});

export const extension = (id) => EXTENSIONES.find((e) => e.id === id);
