# Freemarch

**A strategy and tactics RPG on a world map, played as an app of [Molfar Vertep](https://github.com/MolfarWav/Molfar.Vertep).**

You arrive in a province with a small party and little money. Take work from the guild board and from people you meet, walk the map, fight on a hex board, trade, go down into dungeons and rise in rank. The world moves on without you: caravans travel, prices change, lairs and dungeons grow back. Code decides the numbers, dice and fights; a language model names things and writes the words. Interface in English and Ukrainian.

This is an early version. Expect rough edges, and saves that may not survive every update.

## How to get it

1. Install [Molfar Vertep](https://github.com/MolfarWav/Molfar.Vertep#install), version 1.0.0 or newer.
2. In Molfar Vertep, **open an extra tab with `+`** in the top bar. The start page ("Where to?") appears.
3. Press **Import app**, choose **Git repository** and paste:

   ```
   https://github.com/MolfarWav/Molfar.Vertep-Freemarch
   ```

4. Press **Inspect repository**, look at what the app contains, and confirm the install.

Updates show up on the download icon in the top bar.

A language model is optional: every model call has a plain fallback. To use one, add a connection in **Settings > API connections**.

## What is inside

- `plugins/`: the rules of the game and the routes the screens call.
- `src/`: the screens (React). `src/shared/` holds byte copies of the plugins, refreshed by `bun run sync`.
- `test/`, `scripts/`: tests, simulators and pace measurements.

## Development

With [Bun](https://bun.sh):

```sh
bun install
bun test
bun run typecheck
bun run preview
```

`bun run preview` serves the game at <http://localhost:4174>; open it with `?mock=1` to look around without the engine.

Edit a plugin in `plugins/`, then run `bun run sync`.

This repository receives one commit per release. Issues and pull requests are welcome; an accepted change is applied upstream and arrives with the next release.

## Licence

Code: [GNU AGPL 3.0](LICENSE). Art: [CC BY-NC-SA 4.0](LICENSE-ART.md).
