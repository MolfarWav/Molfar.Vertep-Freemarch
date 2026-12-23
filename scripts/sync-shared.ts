// The app's build (the engine's in-browser builder) never sees plugins/: it hides that folder on purpose. The page
// needs the same rules the plugin runs, so the plugin files are copied byte for byte into src/shared/ and the page
// imports the copies. The plugin stays the one place to edit; `bun run sync` refreshes the copies and
// test/shared.test.ts fails if a copy is stale. (Checked in the engine's source: src/builder/server.ts HIDDEN_TOP.)
import { copyFileSync, mkdirSync } from "node:fs";
import { writeIndex } from "./quest-stock";

const COPIES: [string, string][] = [
  ["plugins/land/plugin.js", "src/shared/land.js"],
  ["plugins/voice/plugin.js", "src/shared/voice.js"],
  ["plugins/dm/plugin.js", "src/shared/dm.js"],
  ["plugins/memory/plugin.js", "src/shared/memory.js"],
  ["plugins/battle/plugin.js", "src/shared/battle.js"],
  ["plugins/quest/plugin.js", "src/shared/quest.js"],
  ["plugins/town/plugin.js", "src/shared/town.js"],
  ["plugins/dungeon/plugin.js", "src/shared/dungeon.js"],
  ["plugins/export/plugin.js", "src/shared/export.js"],
];
export { COPIES };
if (import.meta.main) {
  mkdirSync("src/shared", { recursive: true });
  for (const [from, to] of COPIES) {
    copyFileSync(from, to);
    console.log(`${from} -> ${to}`);
  }
  writeIndex(); // the stock of quests written in advance: one line per file
}
