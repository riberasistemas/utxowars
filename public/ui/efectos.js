// Efectos visuales: lluvia de monedas, contadores, vibración y el modo «menos movimiento».
import { local } from "./almacen.js";

const sistema = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
let menosMovimiento = local.leer("menosMovimiento", false);

export const reducido = () => menosMovimiento || sistema();

export function aplicarMovimiento() {
  document.documentElement.classList.toggle("menos-mov", reducido());
}

export function alternarMovimiento() {
  menosMovimiento = !menosMovimiento;
  local.guardar("menosMovimiento", menosMovimiento);
  aplicarMovimiento();
  return menosMovimiento;
}

export function vibrar(patron) {
  // El navegador solo deja vibrar después de que el jugador haya tocado la pantalla.
  if (reducido() || navigator.userActivation?.hasBeenActive === false) return;
  try {
    navigator.vibrate?.(patron);
  } catch {
    // sin vibración
  }
}

// Cuenta de «desde» a «hasta» en el elemento, con formato.
export function contar(el, desde, hasta, ms, formato) {
  if (!el) return;
  if (reducido() || desde === hasta) {
    el.textContent = formato(hasta);
    return;
  }
  const inicio = performance.now();
  const paso = (ahora) => {
    const x = Math.min(1, (ahora - inicio) / ms);
    const suave = 1 - (1 - x) ** 3;
    el.textContent = formato(Math.round(desde + (hasta - desde) * suave));
    if (x < 1) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
}

// Lluvia de monedas ₿ desde un punto (o desde arriba).
export function lluviaMonedas({ x = window.innerWidth / 2, y = window.innerHeight / 3, cantidad = 70 } = {}) {
  if (reducido()) return;
  const lienzo = document.createElement("canvas");
  lienzo.className = "lienzo-efectos";
  const ppp = Math.min(2, window.devicePixelRatio || 1);
  lienzo.width = window.innerWidth * ppp;
  lienzo.height = window.innerHeight * ppp;
  document.body.appendChild(lienzo);
  const c = lienzo.getContext("2d");
  c.scale(ppp, ppp);
  const monedas = Array.from({ length: cantidad }, () => {
    const angulo = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1;
    const v = 6 + Math.random() * 9;
    return {
      x,
      y,
      vx: Math.cos(angulo) * v,
      vy: Math.sin(angulo) * v,
      r: 7 + Math.random() * 7,
      giro: Math.random() * Math.PI,
      vgiro: (Math.random() - 0.5) * 0.3,
    };
  });
  const inicio = performance.now();
  const dibujar = (ahora) => {
    const t = ahora - inicio;
    c.clearRect(0, 0, window.innerWidth, window.innerHeight);
    c.globalAlpha = Math.max(0, 1 - Math.max(0, t - 1600) / 600);
    for (const m of monedas) {
      m.vy += 0.32;
      m.x += m.vx;
      m.y += m.vy;
      m.giro += m.vgiro;
      const ancho = Math.abs(Math.cos(m.giro)) * m.r;
      c.fillStyle = "#f7931a";
      c.beginPath();
      c.ellipse(m.x, m.y, Math.max(1, ancho), m.r, 0, 0, Math.PI * 2);
      c.fill();
      if (ancho > m.r * 0.5) {
        c.fillStyle = "#fff3dc";
        c.font = `800 ${Math.round(m.r * 1.2)}px system-ui, sans-serif`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText("₿", m.x, m.y + 1);
      }
    }
    if (t < 2200) requestAnimationFrame(dibujar);
    else lienzo.remove();
  };
  requestAnimationFrame(dibujar);
}

// Destello de pantalla para victoria o derrota.
export function destello(tipo) {
  if (reducido()) return;
  const d = document.createElement("div");
  d.className = `destello ${tipo}`;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 900);
}
