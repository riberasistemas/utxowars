# UTXO Wars

A two-player bluffing game where the cards are Bitcoin UTXOs. Free, open source, with play chips only: **no real money, no deposits, no prizes**.

Juego de faroleo para dos en el que las cartas son UTXOs de bitcoin. Gratis, de código abierto y solo con fichas de juego: **sin dinero real, sin depósitos y sin premios**.

## Modes / Modos

- **Duel, Rounds, Poker**: generated UTXOs, against a bot or another person. / UTXOs generados, contra el bot o contra otra persona.
- **Real**: your card is a UTXO that exists on the chain, read from a public explorer. In signed games you prove it is yours by signing a message. Signing moves no funds, and the game never asks for a seed or a private key. / Tu carta es un UTXO que existe en la cadena. En las partidas firmadas demuestras que es tuyo firmando un mensaje: firmar no mueve fondos, y el juego nunca pide la semilla ni la clave privada.

Every game can be verified: the server commits to its seed before play (HMAC-SHA-256, commit and reveal) and `public/motor/verificar.js` replays the game in your browser.

## Run it / Ponerlo en marcha

```
npm install
npm test
npx wrangler dev
```

Cloudflare Worker and Durable Objects; it fits in the free plan. Game rules: `DISENO_JUEGO.md` and `DISENO_REAL.md` (Spanish).

## Licence

ISC, the licence OpenBSD uses: use it, change it and share it, for any purpose, as long as you keep the copyright notice. The name and logo are not included.

A project by [riberasistemas](https://riberasistemas.com/).
