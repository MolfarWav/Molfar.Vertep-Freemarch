// The stock of quests written in advance (the design notes).
//   bun scripts/quest-stock.ts index            rewrites src/quests/stock.ts and src/quests/packs from the files in src/quests/stock
//   bun scripts/quest-stock.ts check [id...]    checks the files (all of them by default) and prints what is wrong
//   bun scripts/quest-stock.ts read <id> [uk]   prints a quest as a script to read: scenes, choices, what comes of them
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkStockQuest, checkStockSet } from "../src/quests/check";

const DIR = resolve(import.meta.dir, "../src/quests/stock");
const INDEX = resolve(import.meta.dir, "../src/quests/stock.ts");
export const stockIds = (): string[] => readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
export const readStock = (id: string): any => JSON.parse(readFileSync(join(DIR, `${id}.json`), "utf8"));
// The page carries only an index; the texts are in packs of this many quests, each a script of its own that the page
// loads when an invitation may need it. Why scripts and not `import()` or `fetch`: the engine's dev build puts every
// imported module into the page, and an app's page may fetch nothing but the API (its CSP); a file named by
// `new URL("./x.js", import.meta.url)` is built apart from the page in both builds of the engine.
const PACKS = resolve(import.meta.dir, "../src/quests/packs");
const PACK_SIZE = 10;
const packName = (n: number): string => `p${String(n).padStart(2, "0")}`;
/** What `src/quests/packs/` should hold: file name -> source. */
export function packSources(ids: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let n = 0; n * PACK_SIZE < ids.length; n++) {
    const own = ids.slice(n * PACK_SIZE, (n + 1) * PACK_SIZE);
    out[`${packName(n)}.js`] = [
      "// Written by `bun scripts/quest-stock.ts index`: do not edit.",
      ...own.map((id, i) => `import q${i} from "../stock/${id}.json";`),
      `(globalThis.freemarchStock ??= {}).${packName(n)} = [${own.map((_, i) => `q${i}`).join(", ")}];`,
      "",
    ].join("\n");
  }
  return out;
}
/** The page cannot list a folder, so a module that this script writes names the quests, with what the pick needs to know
 *  of each, and the packs they are in. */
export function indexSource(ids: string[]): string {
  return [
    "// Written by `bun scripts/quest-stock.ts index`: do not edit. One line per file of `stock/`; the texts are in `packs/`.",
    "export const PACKS: Record<string, string> = {",
    ...Object.keys(packSources(ids)).map((f) => `  ${f.slice(0, -3)}: new URL("./packs/${f}", import.meta.url).href,`),
    "};",
    "export const STOCK = [",
    ...ids.map((id, i) => {
      const q = readStock(id);
      return `  { id: ${JSON.stringify(id)}, size: ${JSON.stringify(q.size)}, doors: ${JSON.stringify(q.doors)}, pack: "${packName(Math.floor(i / PACK_SIZE))}" },`;
    }),
    "];",
    "",
  ].join("\n");
}
export function writeIndex(): void {
  const packs = packSources(stockIds());
  mkdirSync(PACKS, { recursive: true });
  for (const f of readdirSync(PACKS)) if (/^p\d+\.js$/.test(f) && !packs[f]) rmSync(join(PACKS, f));
  for (const [f, source] of Object.entries(packs)) writeFileSync(join(PACKS, f), source);
  writeFileSync(INDEX, indexSource(stockIds()));
}

function script(q: any, lang: "en" | "uk"): string {
  const out = [`# ${q.title[lang]}  (${q.id}, ${q.size}, ${q.doors.join("+")})`, `${q.asker[lang]}: «${q.trouble[lang]}»`, `[truth] ${q.truth[lang]}`];
  const tags = (o: any) => [o.approach || "sure", o.stake || "time", o.gives && `+${o.gives}`, o.risks && `-${o.risks}`, o.needs && `needs ${o.needs}`, o.refuse && "refuse"].filter(Boolean).join(", ");
  q.layers.forEach((l: any, i: number) => {
    out.push("", `## ${i + 1}${l.only_if ? ` (only if ${l.only_if})` : l.otherwise ? " (otherwise)" : ""}`, l.scene[lang]);
    for (const o of l.options) {
      out.push(`- ${o.label[lang]}  [${tags(o)}]`);
      if (o.good) out.push(`    + ${o.good[lang]}`);
      if (o.bad) out.push(`    - ${o.bad[lang]}`);
    }
  });
  out.push("", "## the decisive moment", q.final.scene[lang], ...q.final.options.map((o: any) => `- ${o.label[lang]}  [${o.kind}${o.approach ? `, ${o.approach}` : ""}]`), "");
  for (const [k, v] of Object.entries(q.endings)) out.push(`${k}: ${(v as any)[lang]}`);
  return out.join("\n");
}

if (import.meta.main) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === "index") {
    writeIndex();
    console.log(`${stockIds().length} quests -> src/quests/stock.ts`);
  } else if (cmd === "check") {
    const ids = rest.length ? rest : stockIds();
    let bad = 0;
    const read: any[] = [];
    for (const id of ids) {
      let q: any = null;
      let errors: string[];
      try {
        q = readStock(id);
        errors = checkStockQuest(q, id);
      } catch (e: any) {
        errors = [String(e?.message || e)];
      }
      if (q) read.push(q);
      if (errors.length) bad++;
      for (const e of errors) console.log(`${id}: ${e}`);
    }
    const whole = checkStockSet(read);
    for (const e of whole) console.log(e);
    console.log(bad || whole.length ? `${bad} of ${ids.length} quests have mistakes, ${whole.length} mistakes between quests` : `${ids.length} quests are fine`);
    process.exit(bad || whole.length ? 1 : 0);
  } else if (cmd === "read" && rest[0]) console.log(script(readStock(rest[0]), rest[1] === "uk" ? "uk" : "en"));
  else console.log("usage: bun scripts/quest-stock.ts index | check [id...] | read <id> [uk]");
}
