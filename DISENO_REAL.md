# UTXO Wars Real — documento de diseño (v0, 2026-10-12)

> La idea original del usuario: **dos contrincantes con UTXOs reales ocultos, que se apuestan un porcentaje de su UTXO a que el suyo es mejor o peor, mayor o menor; la casa cobra comisión.**
> Se diseñó primero como producto para **casinos cripto con licencia**; esta versión abierta es solo con fichas de juego. Texto original:
> Producto para **casinos cripto con licencia** donde el juego en bitcoin está permitido. El casino opera el juego (licencia, saldos en sats, KYC); nosotros le licenciamos el juego.
> La versión con UTXOs de tema y en euros (UTXO Wars Clásico) sigue existiendo para operadores regulados que no aceptan cripto.

## 1. Lo que lo hace único
- **Tu carta es un UTXO de verdad, de tu propia cartera.** No hay generador de cartas: la cadena de bloques es la baraja y el árbitro.
- **Elegir qué UTXO llevas es la estrategia.** ¿El gordo, el antiguo o el Taproot? Lo decides **antes** de saber el criterio.
- **Nadie puede inventarse un UTXO.** Al destapar, el jugador demuestra con una firma que es suyo, y cualquiera puede comprobarlo en la cadena.
- **Apuestas un porcentaje de tu propio UTXO.** Quien trae un UTXO grande arriesga más y puede ganar más.

## 2. Atributos reales de un UTXO
Todos se leen de la cadena:

| Atributo | De dónde sale | «Mayor» es… |
|---|---|---|
| **Valor** | Importe del UTXO, en sats | más sats |
| **Antigüedad** | Bloques desde que se confirmó (altura actual − altura del bloque) | más antiguo |
| **Comisión de origen** | sat/vB que pagó la transacción que lo creó | más sat/vB |
| **Script** | Tipo de dirección: Legacy (P2PKH) 1 < P2SH 2 < SegWit (P2WPKH/P2WSH) 3 < Taproot (P2TR) 4 | tipo más moderno |

Las confirmaciones de la versión clásica no se usan, porque en un UTXO real dependen de la antigüedad. En su lugar entra la **comisión de origen**.

Desempate: los demás atributos en el mismo sentido, en el orden valor, antigüedad, comisión de origen, script. Si empatan en todo, se reparte el bote.

## 3. Partida (modo Duelo Real)
1. **Mesa:** el casino fija el **porcentaje de apuesta *p*** (por ejemplo, 1 %), un **mínimo y un máximo** en sats, y la comisión (5 % del bote, con tope).
2. **Compromiso.** Cada jugador elige un UTXO suyo (txid:vout) y el servidor del casino comprueba que:
   - existe, no está gastado y tiene al menos 1 confirmación;
   - el jugador lo controla: firma con la dirección del UTXO el mensaje de la partida (§4).

   Su apuesta es `p × valor`, recortada al mínimo y al máximo de la mesa, y se descuenta de su saldo en el casino. El rival solo ve un **compromiso** (hash del UTXO con una sal), nunca el UTXO.
3. **Criterio.** Cuando los dos se han comprometido, se genera el criterio con el azar comprobable (semilla del servidor comprometida antes, más las dos semillas de los jugadores). Nadie conocía el criterio al elegir su UTXO.
4. **GUERRA o RETIRADA**, a la vez y en secreto:
   - **GUERRA y GUERRA:** cada uno vuelve a poner su apuesta (bote = 2 × suma de apuestas). Se destapan los UTXOs y el ganador se lleva el bote menos la comisión.
   - **GUERRA y RETIRADA:** gana quien fue a la guerra y se lleva las dos entradas, menos la comisión. No se destapa nada.
   - **RETIRADA y RETIRADA:** se devuelven las entradas, sin comisión.
5. **Al destapar**, el servidor vuelve a comprobar que los dos UTXOs siguen sin gastar. Si alguien gastó el suyo durante la partida, pierde.

> **Se juega por la menor de las dos apuestas** (como un all-in en el póker): lo que sobra se devuelve. Sin esta regla, con un UTXO grande contra uno pequeño se podía ganar y aun así perder dinero por la comisión (lo detectó una partida de prueba el 2026-10-12). El rival no sabe cuánto ha puesto el otro hasta destapar: el casino solo muestra «el rival se ha comprometido».

## 4. Prueba de propiedad
- **Mensaje que se firma:** `UTXO Wars - partida <16 primeros caracteres del id>`. Corto y solo ASCII, para que lo acepten las carteras de hardware (un BitBox02 rechazó la versión larga). Va atado a esa partida, así que no se puede reutilizar.
- **Formatos aceptados:**
  - **BIP-322 «simple»** para SegWit nativo (P2WPKH) y Taproot (P2TR, gasto por clave). Lo firman Sparrow, Bitcoin Core (`signmessage` en direcciones bech32) y las carteras de navegador (Unisat, Xverse, Leather).
  - **Firma clásica (BIP-137)** para direcciones Legacy (P2PKH) y P2SH-P2WPKH.
- **La verificación** la hace el servidor, con el mismo código que se puede auditar.

## 5. Datos de la cadena
- La demo consulta la API pública de **mempool.space** en **signet / testnet4**: bitcoin de prueba, sin valor real.
- En producción, el casino usa su propio nodo o su proveedor de datos de la cadena.

## 6. Juego justo
- Compromiso previo de la semilla del servidor y semillas de los jugadores (igual que en la versión clásica). El criterio sale de ahí.
- Al final se publican la semilla, los UTXOs, las firmas y las alturas de bloque usadas. Cualquiera puede volver a comprobar la partida y los UTXOs en un explorador de bloques.

## 7. Privacidad del jugador
Al destapar, el rival ve qué UTXO llevaba el otro, y con él puede rastrear parte de su cartera. Hay que avisarlo con claridad en la interfaz y recomendar jugar con un UTXO preparado para ello (por ejemplo, uno que se envía primero a una dirección nueva). En GUERRA contra RETIRADA no se destapa nada.

## 8. Lo que no cambia
- Nunca operamos el juego con dinero real nosotros: lo opera un casino con licencia. El saldo y la custodia son suyos.
- La demo funciona con bitcoin de prueba (signet/testnet4) y con fichas de juego.
