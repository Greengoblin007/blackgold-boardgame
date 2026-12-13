# Black Gold · Oro Negro

A free, original property-trading board game for the browser, set in the world of oil: buy countries, complete
regions, drill wells, raise refineries and bankrupt your rivals.

### ▶ Play now: **[blackgold-boardgame.net](https://blackgold-boardgame.net)**

No sign-up, no ads, no cookies. Works on desktop and mobile, for 2 to 6 players.

![A game of Black Gold: the board, the turn panel and the players' banknotes](docs/game.jpg)

## What's in it

- **Local games** on one screen, with optional AI opponents in three levels.
- **Online games** with a room code, each player in their own browser. Rooms survive a server restart.
- **Text and voice chat** (WebRTC, straight between browsers) and emoji reactions in online rooms.
- **An AI stands in** for anyone who disconnects or stops playing, and hands the seat back when they return.
- **Real banknotes**: pay by hand, note by note, or switch to *Dynamic* mode and let the game do it.
- **Auctions, trades, mortgages** and house rules you can toggle before starting.
- **Six languages**: English, Spanish, French, German, Italian and Portuguese, board and cards included.
- 3D dice, animated cards and money, synthesised sound effects, music, and «Retro» and «CRT» screen modes.
- An end-of-game summary: net worth turn by turn, most profitable square, hardest blow.

<details>
<summary>Landing page</summary>

![The landing page, with the local and online game cards](docs/landing.jpg)

</details>

## How to play

Everyone starts with $1,500; the last player not bankrupt wins.

- **Move**: roll two dice. Doubles give you another roll; three in a row get you held at Customs.
- **Start**: collect $200 every time you pass it.
- **Buy**: land on an unowned country, sea route or plant and you can buy it. If you pass, it goes to auction.
- **Build**: own a whole region and drill up to 4 **wells** per country, evenly; after the fourth comes the **refinery**.
- **Cards**: *Market* and *Exploration* squares make you draw one and do what it says.
- **Customs**: leave by rolling doubles, paying $60 or using a card.
- **Debts**: sell buildings or mortgage countries. If that's not enough, you're bankrupt.

The full rules are in the game, under *Rules*.

## Run it yourself

You need **Node.js 22.12 or newer**.

```bash
git clone https://github.com/Greengoblin007/blackgold-boardgame.git
cd blackgold-boardgame
npm install
./start.sh
```

Open <http://localhost:5173>. `start.sh` runs the web with hot reload and the online room server on port 3000.

| Command | What it does |
|---|---|
| `npm run dev` | Web only, with hot reload |
| `npm run server` | Room server; also serves the built web from `dist/` |
| `npm run build` | Type-checks and builds the web into `dist/` |
| `npm test` | Engine, AI and translation tests (Vitest) |
| `npm run e2e` | Browser tests (Playwright, using your installed Chrome) |

### Put it online

```bash
npm run build && npm run server
```

The server listens on `127.0.0.1:3000` only, so put a reverse proxy or a tunnel with HTTPS in front of it. The quickest
way is a [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/):

```bash
cloudflared tunnel --url http://localhost:3000
```

HTTPS matters: browsers only allow the microphone for voice chat on `https://` or `localhost`.

### Settings

All optional, as environment variables:

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Server port |
| `SOLARES_SERVER_PORT` | `3000` | Port where `npm run dev` looks for the room server |
| `SOLARES_ORIGINS` | – | Extra web origins allowed to connect, separated by commas |
| `SOLARES_AWAY_MS` | `45000` | Time before the AI replaces a disconnected player |
| `SOLARES_TURN_MS` | `90000` | Time before the AI plays for someone who doesn't move |
| `SOLARES_TURN_KEY_ID`, `SOLARES_TURN_API_TOKEN` | – | [Cloudflare TURN](https://developers.cloudflare.com/realtime/turn/) keys, so voice also connects on strict networks |

The server keeps saved rooms and anonymous usage counters in `data/`. It is git-ignored: **never commit it**.

If you host it under your own domain, change the address in `index.html`, `public/robots.txt` and `public/sitemap.xml`.
The CRT mode relies on a Chrome origin trial whose token only works on blackgold-boardgame.net; without a valid one,
that option simply doesn't appear.

## How it's built

React, TypeScript and Vite in the browser; Node and `ws` on the server. No other runtime dependencies.

- `src/engine/`: the game engine, a pure `apply(state, player, action, rng)` shared by the browser and the server, plus
  the AI and the animation schedule.
- `server/`: online rooms over WebSocket. The server has the last word: clients only send actions.
- `src/ui/`: the React interface.
- `src/i18n/`: translations. A test fails if any language is missing a phrase.
- `boards/`: boards as JSON. `layouts/` holds the numbers; `editions/` holds the names, currency and card texts.

«Solares» is the engine's internal name, which is why it shows up in the code. Comments are in Spanish, and so are the
detailed [technical notes](docs/notas-tecnicas.md).

### Make your own board

Add a JSON file to `boards/editions/`, register it in `src/boards/index.ts` and run `npm test`, which checks that no
name or text is missing. Two more editions are already there as examples: *Puerto Albar*, a fishing village, and
*Orbital Station*.

## Contributing

Issues and pull requests are welcome: bugs, translations, accessibility, a smarter AI, new boards. Please run
`npm test` before sending a pull request.

## Licence

The **code** is under the MIT licence (see [`LICENSE`](LICENSE)). The **artwork and board texts** may only be used to
run this project or non-commercial forks of it. Third-party material keeps its own licence:

- Music: Pixabay Content License. The tracks may be used in the game but not redistributed on their own.
- Flags: [flag-icons](https://github.com/lipis/flag-icons), MIT.
- Fonts: Bungee, Nunito and Playfair Display, SIL Open Font License.
- CRT effect: based on [crtview](https://github.com/mattiasgustavsson/crtview), MIT / public domain.

From the same author: [Hotel](https://github.com/Greengoblin007/hotel-boardgame), another board game for the browser.

---

<details>
<summary>🇪🇸 En español</summary>

**Oro Negro** es un juego de mesa original y gratuito de compraventa de propiedades para el navegador, ambientado en el
mundo del petróleo: compra países, completa regiones, perfora pozos, levanta refinerías y arruina a tus rivales.

Juega en **[blackgold-boardgame.net](https://blackgold-boardgame.net)**, sin registro ni publicidad, de 2 a 6 jugadores:
en la misma pantalla, contra la IA o en línea con un código de sala, con chat de texto y de voz.

Para arrancarlo en tu ordenador necesitas Node.js 22.12 o posterior: `npm install` y `./start.sh`. Los detalles del
motor, la IA, los tableros y las animaciones están en las [notas técnicas](docs/notas-tecnicas.md).

Se agradecen los avisos de errores, las traducciones y los tableros nuevos, por *issue* o *pull request*.

</details>
