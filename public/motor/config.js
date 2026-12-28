// Valores de configuración de UTXO Wars. Las reglas están en DISENO_JUEGO.md;
// aquí solo los números que se pueden cambiar sin tocarlas.

export const CONFIG = {
  // Comisión: % del bote, con tope en múltiplos de la apuesta base (A).
  // Solo se cobra cuando hay enfrentamiento.
  comisionPct: 5,
  comisionTopeA: 5,

  // Duelo: cobrar también cuando uno va a la guerra y el otro se retira
  // (la doble retirada nunca paga: se devuelven las entradas).
  dueloComisionConRetirada: true,

  // Segundos por decisión, en todos los modos.
  segundosPorDecision: 15,

  // Póker: subidas máximas por calle (la apuesta inicial no cuenta) y tamaño
  // de la apuesta en cada calle, en múltiplos de A.
  pokerMaxSubidas: 3,
  pokerApuestaA: [1, 1, 2],

  // El motor cuenta en céntimos de ficha (como un operador cuenta en céntimos de euro),
  // para que la comisión no se pierda al redondear botes pequeños.
  centimosPorFicha: 100,

  // Niveles de apuesta base de las mesas de la demo, en céntimos (1, 5 y 25 fichas).
  niveles: [100, 500, 2500],

  // Fichas de juego con las que empieza cada navegador (sin valor real), en céntimos.
  fichasIniciales: 100_000,
};
