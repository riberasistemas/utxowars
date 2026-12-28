// Azar comprobable (provably fair). Todo número aleatorio de una partida sale de
// HMAC-SHA256(semilla_servidor, "semillaA:semillaB:nonce:contador"), bloque a bloque.
// Cada bloque de 32 bytes da 4 números de 52 bits, uniformes en [0, 1).
// Funciona igual en el Worker, en el navegador y en Node (Web Crypto).

const BLOQUES = 32; // 128 números: de sobra para cualquier modo

export function hexABytes(hex) {
  if (!/^([0-9a-f]{2})+$/i.test(hex)) throw new Error("hex no válido");
  return Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16));
}

export function bytesAHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function semillaAlAzar(nBytes = 32) {
  return bytesAHex(crypto.getRandomValues(new Uint8Array(nBytes)));
}

export async function sha256Hex(texto) {
  const datos = typeof texto === "string" ? new TextEncoder().encode(texto) : texto;
  return bytesAHex(new Uint8Array(await crypto.subtle.digest("SHA-256", datos)));
}

// El compromiso que se publica antes de la partida: SHA-256 de los bytes de la semilla.
export function compromisoDe(semillaServidorHex) {
  return sha256Hex(hexABytes(semillaServidorHex));
}

export function mensajeBloque(semillaA, semillaB, nonce, contador) {
  return `${semillaA}:${semillaB}:${nonce}:${contador}`;
}

export async function bloquesHmac(semillaServidorHex, semillaA, semillaB, nonce, n = BLOQUES) {
  const clave = await crypto.subtle.importKey(
    "raw", hexABytes(semillaServidorHex), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const bloques = [];
  for (let i = 0; i < n; i++) {
    const firma = await crypto.subtle.sign("HMAC", clave, new TextEncoder().encode(mensajeBloque(semillaA, semillaB, nonce, i)));
    bloques.push(new Uint8Array(firma));
  }
  return bloques;
}

// Generador síncrono a partir de bloques ya calculados.
export function azarDesdeBloques(bloques) {
  const numeros = [];
  for (const b of bloques) {
    for (let k = 0; k < 32; k += 8) {
      const alto = ((b[k] << 12) | (b[k + 1] << 4) | (b[k + 2] >> 4)) >>> 0; // 20 bits
      const bajo = ((b[k + 4] << 24) | (b[k + 5] << 16) | (b[k + 6] << 8) | b[k + 7]) >>> 0; // 32 bits
      numeros.push((alto * 2 ** 32 + bajo) / 2 ** 52);
    }
  }
  let i = 0;
  return {
    siguiente() {
      if (i >= numeros.length) throw new Error("azar agotado");
      return numeros[i++];
    },
    usados: () => i,
  };
}

export async function crearAzar(semillaServidorHex, semillaA, semillaB, nonce) {
  return azarDesdeBloques(await bloquesHmac(semillaServidorHex, semillaA, semillaB, nonce));
}
