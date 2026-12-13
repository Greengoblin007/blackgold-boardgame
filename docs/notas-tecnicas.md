# Notas técnicas (en español)

«Solares» es el nombre interno del motor; el juego publicado es la edición **Oro Negro / Black Gold**.
Para empezar, mejor el [README](../README.md).

Juego de compraventa de propiedades para el navegador, con tableros originales.
Partida **local** (todos en la misma pantalla) u **online** (cada uno en su navegador, con código de sala).

## Arrancar

```bash
./start.sh
```

Abre http://localhost:5173. El modo online necesita el servidor (puerto 3000), que `start.sh` arranca a la vez.
Si el puerto 3000 está ocupado (por ejemplo, por el servidor de Hotel), arranca el servidor en otro y díselo a Vite:

```bash
PORT=3100 npm run server
SOLARES_SERVER_PORT=3100 npm run dev
```

Para jugar con otros: `npm run build && npm run server` y publica el puerto 3000 con un túnel o un proxy inverso con
https: el servidor solo escucha en `127.0.0.1`, así que no se entra por la IP de la red local.
Las salas viven en la memoria del servidor: si se reinicia, se pierden.

### Chat de texto (online)

Está en la sala de espera, bajo los jugadores, y en la partida, junto al registro (cada uno con la mitad del hueco).
Es temporal: los mensajes (los últimos 200) solo están en la memoria del servidor mientras dura la sala, y al volver
a entrar se recuperan. No se admiten enlaces y hay un mensaje cada 0,4 s como mucho por jugador.

Como en Hotel:
- **Reacciones**: en la partida, seis emojis bajo el chat. Salen flotando desde la ficha de quien reacciona y desde su ficha en el tablero, con una cada 0,6 s como mucho.
- **Silenciar**: el 🔇 junto a un mensaje oculta, solo en tu navegador, los mensajes y las reacciones de esa persona. Arriba del chat queda la lista para deshacerlo.
- **Las IA charlan** (`server/bot.ts`): comentan las jugadas (alquileres, compras, completar un grupo, hoteles, tratos, la cárcel, el final), a veces reaccionan con un emoji y contestan a lo que se escribe. Sus frases van en español y en inglés, y cada uno las lee en su idioma.

### Chat de voz (online)

Es el de Hotel:
- No se pide el micrófono hasta que pulsas su botón en la barra. Con los auriculares entras solo a escuchar, sin pedir ningún permiso.
- Cada jugador tiene un icono que se ilumina al hablar (pulsarlo lo silencia solo para ti) y unas ondas que siguen su voz.
- La música baja mientras habla otro.
- El audio va directo entre navegadores (WebRTC con STUN público de Google); el servidor solo reenvía la señalización.

Limitaciones:
- El micrófono solo funciona en `localhost` o por `https`.
- En redes muy cerradas puede no conectar sin un servidor TURN (no incluido).
- Para probar sin micrófono en desarrollo: `window.__solaresFakeMic = true` antes de pulsar el micrófono.

## Tableros

Cada tablero son dos ficheros:

- `boards/layouts/<id>.json`: la mecánica, sin textos. Tiene las 40 casillas (id, tipo, grupo, precio, alquileres),
  los grupos de color con el precio de las casas, el dinero inicial, el sueldo, la multa de la cárcel, los edificios del banco
  y los efectos de las tarjetas. Lo comparten varias ediciones.
- `boards/editions/<id>.json`: lo que se ve, en el idioma de esa edición. Tiene los nombres de las casillas, la moneda
  (símbolo, posición y `scale`, que multiplica los importes al mostrarlos), los nombres de los mazos, los textos de
  las tarjetas (con `{amount}`, `{square}`, `{steps}`, `{mult}`, `{perHouse}` y `{perHotel}`) y, si se quiere,
  otros colores para los grupos e iconos propios para las casillas especiales (`icons`: transporte, compañía,
  impuesto, cárcel…).

Para añadir una edición, crea su JSON y regístrala en `src/boards/index.ts`. `npm test` comprueba que no le
falte ningún nombre ni texto.

De momento se juega siempre en **Oro Negro** (`DEFAULT_BOARD`): la portada ya no deja elegir tablero, pero los
otros dos siguen registrados (y las partidas que se jugaban en ellos se pueden continuar).

## Idiomas

Como en Hotel, seis: español, inglés, francés, alemán, italiano y portugués. Se elige con «🌐» en la portada o en
⚙ Ajustes; la primera vez, según los idiomas del navegador (si ninguno es de los nuestros, inglés).

- Los textos con nombre están en `src/ui/i18n.ts` (español e inglés) y en `src/i18n/locales/<idioma>.ts` (`keys`).
- Las frases que el código escribe en español e inglés (la bandeja de pago, el pie, la voz, el chat, las reglas, las
  frases de la IA y los avisos del servidor) pasan por `phrase(lang, es, en)` (`src/i18n/langs.ts`), que busca los
  demás idiomas por el texto en español en `phrases`. La lista completa está en `src/i18n/phrases.es-en.json`.
- Los tableros también se traducen (`boards` en cada idioma): si la edición no trae ese idioma, sale en el suyo.
- `npm test` comprueba que la lista de frases está al día con el código y que a ningún idioma le falta una clave,
  una frase o un texto del tablero, con los mismos huecos (`{m}`, `{who}`…).

Ediciones incluidas:
- **Puerto Albar**: un pueblo pesquero, en español.
- **Orbital Station**: una estación espacial, en inglés.
- **Oro Negro**: el mundo del petróleo, en español y en dólares.
  - Las propiedades son países productores agrupados por región (África, Sudamérica, el Caspio, América, el norte,
    el Golfo), de Gabón a Arabia Saudí.
  - Los transportes son rutas de petroleros (Suez, Ormuz, Malaca, Panamá) y las compañías, la refinería y la planta
    petroquímica.
  - La cárcel es la Aduana, y los mazos son **Mercado** (el barril, las cumbres, las rutas) y **Prospección**
    (pozos, sondeos, licencias).
  - Todo el juego habla en su idioma: países, regiones, Aduana, rutas, plantas, y en lugar de casas y hoteles,
    **pozos** (un balancín de bombeo) y **refinerías** (torres, tanque y antorcha), en los 6 idiomas.
  - Cada país lleva su bandera (`flags` en la edición; SVG de flag-icons, MIT, en `public/flags/`).
  - Billetes propios, en dólares en cualquier idioma: el color de cada valor con marco impreso, roseta de
    guilloché y una gota de crudo de emblema (`.note.ed-oro-negro`).
  - Sonidos: la perforadora y el borbotón del crudo al construir un pozo, y la sirena de un petrolero al caer
    en una ruta.

## Interfaz

Es la misma que la de Hotel, con sus colores, tipografías (Bungee, Nunito y Playfair Display, en `public/fonts/`) y botones.

**Portada**
- El tablero de fondo bajo un velo morado y el título en letras doradas.
- «▶ Jugar ya contra la IA» y el aviso «¿Primera vez?» con las reglas.
- Dos tarjetas:
  - Partida local: jugadores con su color, 🙂/🤖 y el nivel de cada IA, el tablero y las reglas.
  - Partida online: tu nombre, las salas abiertas (`/api/rooms`), un código, «Jugar online ya» y «Crear sala».

**Sala online**: el código como título, los jugadores (cada uno elige su color) a un lado y el tablero y las reglas al otro.

**Partida**: el tablero a la izquierda, con marco de cartón. A la derecha:
- La barra: menú, sala, abandonar, reloj, reglas y sonido.
- El panel del turno, teñido del color de quien juega: los dados a la izquierda y las acciones con botones grandes en su color.
- Las fichas de los jugadores, con un degradado de su color y sus escrituras.
- El registro, con lo último arriba.

**Punteros**, como en Hotel (`src/ui/Ghost.tsx`):
- **Tu puntero**: con ratón, el cursor es una flecha del color de tu ficha (una manita sobre lo que se puede pulsar), con tu nombre en un cartel debajo. Mientras no te toca, el cartel lleva un reloj de arena, y cada clic deja una onda de tu color.
- **El puntero de los rivales**: cuando juega otra persona online o una IA, ves su panel tal cual lo ve él (marcado «en directo», solo para mirar). Su puntero, con su color y su nombre, va en curva hasta el botón, se posa, lo pulsa y entonces llega la jugada.
- Para construir, vender o hipotecar, el puntero abre la ficha de la casilla, pulsa y la cierra.
- Las IA y el servidor esperan a que termine el puntero (`src/engine/ghostPlan.ts`).

Al pulsar una casilla o una escritura se abre su ficha, con los alquileres y los botones para construir o hipotecar.
En el móvil en vertical, el tablero va arriba y el resto debajo.

## Animaciones y sonido

Funcionan como en Hotel. En cada acción, el motor deja en `G.fx` lo que ha pasado: movimientos, pagos y entradas del registro.
`src/engine/anim.ts` convierte eso en un calendario que se reproduce así:

1. Ruedan los dados 3D.
2. Las fichas avanzan casilla a casilla.
3. Vuelan los billetes y las cifras cuentan hasta el valor nuevo.
4. Salen los rótulos («¡Tu turno!», «¡A la cárcel!», la quiebra, la victoria).

Mientras dura, se sigue enseñando el estado anterior y los botones esperan.

- Efectos sintetizados con Web Audio y música (temas vaporwave o música generada): `src/ui/sound.ts`,
  `music.ts` y `musicTracks.ts`, traídos de Hotel. Los temas están en `public/music/` y tienen la licencia de Pixabay:
  se pueden usar en el juego, pero no repartirse sueltos.
- En la barra de arriba se eligen la música, los efectos y la velocidad (lenta, normal o rápida); se recuerdan en el navegador.

## Jugadores IA

`src/engine/ai.ts` decide una jugada a partir del estado, en tres niveles (como en Hotel). En la sala de espera, el botón
de cada IA va cambiando de uno a otro:

- **🙂 Fácil**: juega por impulso.
  - Compra casi todo, sin guardar colchón, y a veces deja pasar una buena casilla.
  - No ve los grupos de color, construye a ratos y nunca propone tratos.
- **⚖️ Normal**: es lo que se describe a continuación.
- **🔥 Difícil**: juega como un veterano.
  - Guarda dinero según los alquileres rivales que puede pisar en las próximas 12 casillas.
  - Construye primero hasta 3 casas, en los grupos que más rinden por casa, e hipoteca casillas sueltas para financiarlo.
  - Puja más alto y negocia más a menudo.
  - Nunca da a un rival el grupo completo si ella no completa otro a cambio.

En partidas simuladas de 4 IA (dos de cada nivel), Normal gana a Fácil el 88 % de las veces, Difícil a Normal el 60 %
y Difícil a Fácil el 93 %. Un test comprueba que Difícil gana a Fácil más de dos tercios de las partidas.

Lo que hace la IA Normal:
- Compra si le queda colchón o si la casilla le completa (o le bloquea a otro) un grupo.
- Puja hasta lo que la casilla vale para ella.
- Construye en sus grupos más caros.
- Cuando debe dinero, vende edificios antes de hipotecar.
- Acepta un intercambio si sale ganando.
- Propone tratos para completar un grupo:
  - Pide lo que le falta a quien lo tiene y ofrece dinero o, si puede, una casilla que al otro le complete un grupo suyo.
  - Como mucho hace una oferta por turno y la mitad de las veces que podría, y no repite un trato que le han rechazado.
  - A otra IA solo le propone lo que aceptaría.

En local se elige «IA» en cada asiento. Online, el anfitrión añade IA en la sala de espera y las juega el servidor.
Siempre esperan a que termine la animación de la jugada anterior; online, sin ninguna persona conectada, se paran.

Online, la IA también sustituye a una persona que no juega (como en Hotel):
- Si se desconecta en plena partida y no vuelve en **45 s**, la IA juega por ella. Al reconectar recupera su asiento.
- Si está conectada pero no mueve en **90 s**, la IA hace esa jugada por ella. Tras **3 seguidas**, la IA se queda su
  asiento hasta que pulse **«He vuelto»** en el aviso que le sale arriba.
- En su ficha se lee «🤖 IA en su lugar», y en el chat se avisa de cada cosa.
- Los plazos se cambian con `SOLARES_AWAY_MS` y `SOLARES_TURN_MS` (útil para probarlo).

En desarrollo (`npm run dev`), `window.__solares` da acceso a la partida local (`G`, su tablero `B` y `set(G)`) para preparar situaciones.

## Guardado, resumen y consejos

- **Partida local guardada**: se guarda en el navegador a cada jugada. Si se recarga o se vuelve al menú, la portada
  ofrece **«Continuar partida»** (`src/ui/savedGame.ts`).
- **Salas online en disco**: el servidor las guarda en `data/rooms.json` (sin el chat) y las recupera al arrancar;
  cada jugador vuelve a su asiento con su identificador. `SOLARES_ROOMS_FILE` cambia el archivo.
- **Resumen final**: al acabar, en el centro del tablero salen la clasificación, la gráfica del patrimonio turno a turno
  y quién más alquiler cobró, la casilla más rentable y el golpe más duro (`G.stats`, `src/ui/Summary.tsx`).
- **Primera partida guiada**: la primera vez que toca tirar, comprar, pagar con billetes, recoger dinero, robar,
  construir o salir del calabozo, un bocadillo lo explica (una vez por navegador; «No más consejos» los quita).

## Modo pausado y modo dinámico

Como en Hotel, cada jugador lo elige en el engranaje (⏸ Pausado / ⚡ Dinámico). Se recuerda en su navegador y solo
cambia lo que hace él en su pantalla. Por defecto, pausado.

- **⏸ Pausado** (a mano):
  - Pagar: se abre una bandeja con tus billetes y los entregas uno a uno. «Propuesta del juego» los pone de golpe.
    Si te pasas, te devuelven el cambio. Si no tocas nada en 15 s, se paga solo.
  - Devolver el cambio: cuando te pagan de más y tienes el cambio justo, lo das tú desde la bandeja (10 s).
  - Tarjetas: al caer en Marea o Cofradía, su mazo late y tienes que pulsarlo para robar.
  - Casas y hoteles: lo construido sale de la banca y lo llevas tú a su calle, arrastrándolo o pulsando la calle
    que late. Si no lo haces en 8 s, se coloca solo.
  - Cobrar de la banca (salida, hipotecas, ventas, tarjetas): los billetes esperan brillando sobre la banca hasta
    que los pulsas. Si no lo haces en 6 s, o al hacer otra jugada, se recogen solos.
- **⚡ Dinámico**: todo eso va solo y la partida corre.

En el motor, las jugadas con `holdPay` paran en las fases `pay`, `change` y `draw`. La IA y los jugadores online
desconectados las resuelven solos.

## Billetes y tirada inicial

- **Billetes**: cada jugador lleva sus billetes, como en Hotel. Los valores y el reparto inicial están en el layout
  (`denominations` y `startingNotes`). En `std40`, 1.500 = 2×500, 3×100, 2×50, 3×20, 2×10, 3×5 y 5×1; es un reparto propio de Solares.
  Al pagar se entregan los billetes que menos se pasan del importe. La vuelta la da quien cobra si la tiene justa y,
  si no, el banco, que hace de cambista. En pantalla vuelan el fajo y la vuelta.
- **Tirada inicial**: antes de empezar, cada jugador tira los dos dados y empieza quien saque más. Los empatados en lo
  más alto vuelven a tirar.

## Tarjetas

En el centro del tablero hay un mazo boca abajo por cada mazo de la edición (Marea y Cofradía en Puerto Albar).
Al robar, la tarjeta de arriba sale del mazo, se da la vuelta mientras se acerca y se queda a la vista para leerla;
lo que diga, como moverse o pagar, espera a que se lea. Después vuelve al fondo de su mazo, salvo la de salir del
calabozo, que vuela a la ficha de quien se la queda.

## Reglas opcionales (sala de espera)

- Subastar lo que no se compra
- Bote en la casilla de descanso (impuestos y multas)
- Construir y vender de forma uniforme en el grupo
- Alquiler doble del solar con el grupo completo

## Tests de navegador

`npm run e2e` (Playwright, con el Chrome instalado) prueba en el navegador los flujos principales: el consejo y
continuar tras recargar, comprar con la bandeja de billetes, recoger el dinero de la banca, construir y colocar una
casa, robar del mazo, el resumen final, la barra en el móvil y, online, la IA que sustituye a quien no juega.
Arranca su propio Vite (5174) y su servidor de salas (3010, con plazos cortos).

## Código

- `src/engine/`: el motor (estado + `apply(estado, jugador, acción, rng)`), la IA y el calendario de animación; puro y compartido por el cliente y el servidor. `npm test`.
- `src/boards/`: esquema, registro y validación de tableros.
- `src/net/protocol.ts`: mensajes entre el cliente y el servidor.
- `server/`: salas por WebSocket. El servidor tiene la autoridad: los clientes solo envían acciones.
- `src/ui/`: la interfaz en React, con los textos en `i18n.ts`.
