// Sonidos sintetizados con Web Audio: sin archivos, 100 % propios.
import { local } from "./almacen.js";

let ctx = null;
let activo = local.leer("sonido", true);

export const sonidoActivo = () => activo;

export function alternarSonido() {
  activo = !activo;
  local.guardar("sonido", activo);
  if (activo) sonar.clic();
  return activo;
}

function audio() {
  if (!activo) return null;
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tono(frecuencia, duracion, { tipo = "square", volumen = 0.06, hasta = null, retraso = 0 } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + retraso;
  const osc = a.createOscillator();
  const gan = a.createGain();
  osc.type = tipo;
  osc.frequency.setValueAtTime(frecuencia, t);
  if (hasta) osc.frequency.exponentialRampToValueAtTime(hasta, t + duracion);
  gan.gain.setValueAtTime(0.0001, t);
  gan.gain.exponentialRampToValueAtTime(volumen, t + 0.01);
  gan.gain.exponentialRampToValueAtTime(0.0001, t + duracion);
  osc.connect(gan).connect(a.destination);
  osc.start(t);
  osc.stop(t + duracion + 0.02);
}

function ruido(duracion, { volumen = 0.05, retraso = 0, frecuencia = 1200 } = {}) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + retraso;
  const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * duracion), a.sampleRate);
  const datos = buffer.getChannelData(0);
  for (let i = 0; i < datos.length; i++) datos[i] = (Math.random() * 2 - 1) * (1 - i / datos.length);
  const fuente = a.createBufferSource();
  fuente.buffer = buffer;
  const filtro = a.createBiquadFilter();
  filtro.type = "bandpass";
  filtro.frequency.value = frecuencia;
  const gan = a.createGain();
  gan.gain.value = volumen;
  fuente.connect(filtro).connect(gan).connect(a.destination);
  fuente.start(t);
}

export const sonar = {
  clic: () => tono(880, 0.05, { tipo: "triangle", volumen: 0.05 }),
  moneda: () => {
    tono(1318, 0.08, { tipo: "square", volumen: 0.035 });
    tono(1975, 0.18, { tipo: "square", volumen: 0.03, retraso: 0.07 });
  },
  repartir: () => [0, 0.09, 0.18].forEach((r) => ruido(0.06, { volumen: 0.08, retraso: r, frecuencia: 2400 })),
  revelar: () => tono(220, 0.35, { tipo: "sawtooth", volumen: 0.04, hasta: 880 }),
  rival: () => tono(523, 0.07, { tipo: "triangle", volumen: 0.04 }),
  tic: () => tono(1600, 0.03, { tipo: "square", volumen: 0.03 }),
  redoble: (segundos = 1.2) => {
    for (let t = 0; t < segundos; t += 0.06) ruido(0.05, { volumen: 0.03 + (t / segundos) * 0.05, retraso: t, frecuencia: 300 });
  },
  victoria: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tono(f, 0.22, { tipo: "square", volumen: 0.05, retraso: i * 0.09 })),
  derrota: () => [392, 330, 262, 196].forEach((f, i) => tono(f, 0.28, { tipo: "triangle", volumen: 0.06, retraso: i * 0.14 })),
  empate: () => [523, 523].forEach((f, i) => tono(f, 0.15, { tipo: "triangle", volumen: 0.05, retraso: i * 0.18 })),
};
