# Animal upgrade-choice UI: decoded from the 2018 baseline client (delta #47)

Source: `original/baseline-2018-client/client.js` (menu state, `case 24` packet handler, the button class, the draw loop, mouse handlers). Our words, no code copied.

## Wire format
| Dir | Packet | Meaning |
|---|---|---|
| s2c | `[24][mode u8]` + (mode 0 or 1) `[timeoutSec u8][count u8]` + `count x [animalId u8][variant u8]` | mode 0 = "Choose an upgrade", mode 1 = "Choose which animal to spawn as" (also hides the start menu); mode 5 = close the menu |
| c2s | `[24][index u8]` | index into the list the client was sent, in order |

- `animalId` is the client's own 1-based animal table id (<= 61 in the 2018 client); the button draws that animal's sprite and shows its name.
- `variant` is the button colour: 0 green (land), 1 blue (ocean), 2 grey (arctic). Any other value leaves the previous fill colour (visual glitch). There is no desert colour, which is another reason desert animals cannot be offered to this client.
- `timeoutSec` drives the "(auto in Ns)" label; the label pulses red for the last 8 s. The client never auto-picks, so the server must (our server auto-picks for bots only; humans are not timed out, reconstructed).

## Layout and input
- Buttons are 170 px squares (scaled), centred horizontally at a quarter of the canvas height; the first button is drawn 20 px larger. The menu fades in/out.
- Clicks are ignored for the first 650 ms after the menu opens (prevents accidental picks); hover highlights a button; a click plays a click sound, sends c2s 24, closes the menu and (mode 1) hides the start menu.

## Server behaviour (ours)
- Choices come from the explicit evolve edges filtered to the 2020 roster, then to client-drawable animals (`CLIENT_COMPATIBLE`); the c2s index refers to that filtered list.
- NEW: variant = biome colour via `menuBiome()` (was always 0, so ocean/arctic animals were green).
