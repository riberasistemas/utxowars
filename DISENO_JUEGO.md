# UTXO Wars — documento de diseño (v1, 2026-10-12)

> Juego PvP (jugador contra jugador), gratis y de código abierto, solo con fichas de juego.
> Se diseñó primero para operadores con licencia; de ahí las menciones al operador y a su comisión.
> Los valores de configuración (comisión, tiempos) están en `public/motor/config.js` y se pueden cambiar sin tocar las reglas.

## 1. Idea en una frase
Dos jugadores reciben UTXOs ocultos generados al azar y compiten por un bote. El operador se queda una comisión, así que no corre riesgo de casa.

## 2. El UTXO
Cada UTXO tiene 4 atributos, sacados del generador comprobable (§6):

| Atributo | Cómo se genera | Lo «mayor» es… |
|---|---|---|
| **Valor** | Escala logarítmica entre 1 000 y 100 000 000 sats | más sats |
| **Antigüedad** | Uniforme entre 0 y 800 000 bloques | más bloques |
| **Confirmaciones** | Uniforme entre 1 y 6 (6 = «6+») | más confirmaciones |
| **Script** | Legacy 30 % · SegWit 35 % · Taproot 25 % · Coinbase 10 % | rango: Legacy 1 < SegWit 2 < Taproot 3 < Coinbase 4 |

Son UTXOs de tema, sin ninguna relación con la cadena real.

### Criterio
Un **criterio** es un atributo más un sentido: «gana el de **mayor** valor» o «gana el de **menor** antigüedad». El sentido y el atributo salen del generador. Hay 4 atributos × 2 sentidos = 8 criterios posibles.

### Desempates
Si dos UTXOs empatan en el atributo del criterio, se comparan los demás atributos **en el mismo sentido** y en este orden fijo: valor, antigüedad, confirmaciones, script. Si empatan en todo (casi imposible), es empate.

## 3. Los tres modos

Todos usan el mismo generador, la misma comisión y la misma integración. La **apuesta base (A)** la elige la mesa: es el nivel de la sala, por ejemplo 1, 5 o 25 fichas.

### 3.1 Duelo (menos de 30 s)
1. Los dos ponen **A** (la entrada). Se revela el **criterio** y cada jugador ve **su propio** UTXO.
2. A la vez, cada uno elige en secreto **GUERRA** (pone otra A) o **RETIRADA**:
   - **GUERRA y GUERRA:** se destapan los UTXOs y el ganador se lleva el bote de 4A, menos la comisión. Si empatan, se reparte.
   - **GUERRA y RETIRADA:** gana quien fue a la guerra y se lleva el bote de 3A (las dos entradas más su segunda A) menos la comisión, sin destapar.
   - **RETIRADA y RETIRADA:** cada uno recupera su A, sin comisión.
3. Tiempo para decidir: **15 s**. Si no decide, se le aplica RETIRADA.

La estrategia está en leer lo bueno que es tu UTXO para ese criterio y adivinar si el rival se lanzará.

### 3.2 Rondas (1–2 min)
1. Los dos ponen **A**. Cada uno recibe **3 UTXOs** (ve los suyos, no los del rival).
2. Hay **3 rondas**. En cada una se revela un criterio nuevo (los tres con atributos distintos) y los dos eligen a la vez y en secreto **uno de sus UTXOs sin usar**. Se destapan los dos elegidos y gana la ronda quien gane el criterio (si empatan, no gana nadie).
3. Gana la partida quien gane **más rondas** y se lleva el bote de 2A menos la comisión. Si empatan en rondas, se reparte.
4. Tiempo por ronda: **15 s**. Si no elige, se juega su UTXO sin usar con el número más bajo.

La estrategia está en decidir cuándo gastar el UTXO bueno: los criterios se ven de uno en uno.

### 3.3 Póker (2–4 min)
Es un póker de mano privada y criterios comunitarios, al estilo hold'em, con **límite fijo**.
1. Los dos ponen **A**. Cada uno recibe **1 UTXO** y lo ve entero.
2. Hay **3 calles**. Al empezar cada calle se revela **un criterio comunitario** (en las tres, criterios con atributos distintos). Después de cada revelación hay una ronda de apuestas:
   - Apuesta fija: **A** en las calles 1 y 2, **2A** en la calle 3.
   - Acciones: pasar, apostar, igualar, subir (máximo **3 subidas** por calle) o retirarse.
   - Abre cada calle un jugador distinto: A abre la 1 y la 3, y B la 2.
3. **Enfrentamiento:** se destapan los dos UTXOs. Gana quien gane **más de los 3 criterios** revelados. Si empatan a criterios, decide el 4.º atributo (el que no salió), en sentido «mayor». Si siguen empatados, se reparte.
4. Si alguien se retira, el otro se lleva el bote sin destapar.
5. Tiempo por acción: **15 s**. Si no actúa, pasa si puede y, si no, se retira.

La estrategia es la del póker: valorar tu UTXO frente a los criterios que van saliendo, apostar, farolear y retirarse a tiempo.

## 4. Comisión
- **5 % del bote, con tope de 5A por partida** (valores en `config.js`).
- **Rondas y póker:** solo se cobra cuando hay enfrentamiento (se destapan los UTXOs). Si alguien se retira en el póker, no hay comisión (equivale al «no flop, no drop»).
- **Duelo:** se cobra en toda partida con ganador, también en GUERRA contra RETIRADA (decidido el 2026-10-12). La doble retirada nunca paga: se devuelven las entradas.
- Todo configurable en `config.js` (`dueloComisionConRetirada`).
- Se redondea hacia abajo a la unidad mínima de la ficha, y el resto se queda en el bote del ganador.
- Reparto entre nosotros y el operador: se negocia con cada operador.

## 5. Tiempos y desconexiones
- **15 s por decisión** en todos los modos (configurable).
- Una desconexión cuenta como no decidir, y se aplica la acción por defecto de cada modo.
- **Fichas de juego** en la demo: nunca hay dinero real, depósitos ni premios.

## 6. Juego justo y comprobable (provably fair)
1. Al crear la partida, el servidor genera `semilla_servidor` (32 bytes al azar) y publica `compromiso = SHA-256(semilla_servidor)`.
2. Cada jugador aporta `semilla_cliente` (por defecto, al azar en su navegador; la puede cambiar).
3. Todos los números aleatorios de la partida salen de `HMAC-SHA256(semilla_servidor, "semilla_A:semilla_B:nonce:contador")`, en bloques sucesivos. Cada número usa 52 bits, así que es uniforme en [0, 1).
4. **Orden de reparto fijo:** primero los UTXOs del jugador A, luego los del B y luego los criterios.
5. Al terminar se publica `semilla_servidor`. Cualquiera puede comprobar que su hash coincide con el compromiso y volver a generar la partida entera con el verificador (`public/motor/verificar.js`), que es el mismo código del servidor.

## 7. Riesgos propios del PvP
- **Colusión y multicuenta:** el operador sabe quién es cada jugador (KYC). Nosotros le damos informes de patrones (las mismas parejas una y otra vez, retiradas sistemáticas).
- **Bots:** límites de velocidad y señales de comportamiento.
- **Liquidez:** el PvP necesita gente conectada a la vez. Más adelante, mesas por nivel de apuesta y emparejamiento entre operadores.

## 8. Integración con el operador
- **Saldo del operador (seamless wallet):** el juego solo llama a `debitar`, `acreditar` y `anular`. Nunca guardamos dinero de nadie.
- **Lanzamiento:** el operador abre el juego en un iframe con un token de sesión.
- **Informes:** partidas, comisión generada e incidencias.

## 9. Demo
- Web móvil con fichas de juego, PvP real entre dos navegadores y un bot rival.
- Cloudflare: un Worker con los archivos estáticos y un **Durable Object por partida**. No necesita cron.
- Dominio propio (utxowars.com), nunca bajo fnalysis.

## 10. Modelo matemático
- Un simulador (`sim/`) que juega millones de partidas por modo con estrategias de referencia y saca la comisión efectiva sobre lo apostado, el bote medio, la duración en decisiones y el reparto de resultados.
