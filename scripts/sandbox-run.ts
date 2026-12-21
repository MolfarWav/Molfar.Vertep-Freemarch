// Runs the Freemarch plugins through the engine's real plugin runtime (QuickJS worker, host.fs jail,
// two-phase model calls) with a fake model. Not a test of the engine: a check that the plugin files
// work where they will actually run.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Run: bun scripts/sandbox-run.ts <path to the engine checkout>
const ENGINE = process.argv[2];
if (!ENGINE) throw new Error("pass the path of the engine checkout");
const at = (p: string) => pathToFileURL(path.join(ENGINE, p)).href;
const { discoverAppPlugins, runPluginRoute } = await import(at("src/plugins/runtime.ts"));
const { PluginStoreService } = await import(at("src/plugins/store.ts"));

const src = path.resolve(import.meta.dir, "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "fm-sbx-"));
const app = path.join(root, "apps", "freemarch");
fs.cpSync(path.join(src, "plugins"), path.join(app, "plugins"), { recursive: true });
fs.mkdirSync(path.join(app, "data"), { recursive: true });
const plugins = discoverAppPlugins(path.join(root, "apps"), "freemarch");
console.log("plugins:", plugins.map((p) => p.id).join(", "));

const ANS: Record<string, unknown> = {
  "Write the premise": { world: "Пограниччя", premise: "Край між містом і шляхтою.", kind: "наймана рота", period: "week", titles: ["Капітан", "Кондотьєр", "Владарка", "Княгиня", "Королева"], res: { wealth: "Скриня", supply: "Харчі", force: "Клинки", sway: "Слава" }, ruler: { name: "Орина Вересай", origin: "Донька сотника.", nemesis: "Воєвода.", secret: "Грамота підроблена.", skills: { force: 1, wealth: 1, sway: 3, intrigue: 1, lore: 0 } } },
  "powers of this world": { fronts: [{ name: "Ладомир", goal: "Тримати шлях", wants: "Варту", threat: false, stance: 3, power: 1 }, { name: "Крижевські", goal: "Повернути міст", wants: "Геть", threat: false, stance: -4, power: 2 }, { name: "Ватаги", goal: "Набіг", threat: true, power: 2 }] },
  "four people": { people: [{ name: "Давид Лях", role: "хорунжий", domain: "force", seat: "Хорунжий", skill: 3, loyalty: -1, drive: 3, note: "Хоче роту." }, { name: "Тиміш Грек", role: "скарбник", domain: "wealth", seat: "Скарбник", skill: 2, loyalty: 4, drive: 1 }] },
  "story seeds": { seeds: [{ kind: "offer", text: "Ладомир пропонує міст." }] },
  "Write the lore": { overview: "Край лежить між рікою і степом. Тут пам'ятають три війни. Сіль дорожча за срібло.", entries: [{ title: "Кам'яний міст", keys: ["міст"], text: "Єдина переправа." }] },
};
let calls = 0;
const deps: any = {
  store: new PluginStoreService(path.join(root, "store")),
  grantsFor: () => [],
  models: { generate: async (req: any) => { calls++; const user = req.messages[req.messages.length - 1].content; const k = Object.keys(ANS).find((x) => user.includes(x)); if (!k) return { text: JSON.stringify({ report: "Тиждень минув.", matters: {}, narr: "Він не встає.", say: "«Пізно ходиш».", me: "Кладу гаманець на стіл.", after: "Він іде.", title: "Тиждень", chronicle: "Так минув тиждень.", outcomes: {}, rumours: ["«Знає»."], diary: "Закрив книгу." }), model: "fake", usage: {} }; return { text: "```json\n" + JSON.stringify(ANS[k as string]) + "\n```", model: "fake", usage: {} }; } },
};
async function call(method: string, p: string, body?: unknown) {
  const t = performance.now();
  for (const pl of plugins) {
    const r: any = await runPluginRoute(pl, { method, path: p, query: {}, body }, deps);
    if (r) { console.log(`${method} ${p} -> ${r.status} (${Math.round(performance.now() - t)} ms)${r.status >= 400 ? " " + JSON.stringify(r.json ?? r.text).slice(0, 300) : ""}`); return r; }
  }
  console.log(`${method} ${p} -> no plugin answered`);
  return null;
}
const d = (await call("POST", "/build/drafts", { direction: "Капітанка найманої роти на пограниччі, без магії.", lang: "Ukrainian" }))!.json;
for (let i = 0; i < 5; i++) await call("POST", `/build/drafts/${d.id}/step`, {});
const tr = (await call("POST", `/build/drafts/${d.id}/trim`, { drop: { seeds: [] } }))!.json;
console.log("draft steps:", tr.steps.map((s: any) => s.id + ":" + s.state).join(" "), "| book entries", tr.book?.entries, "| doc chunks", tr.doc?.chunks, "| model calls", calls);
const save = (await call("POST", "/realm/saves", { draft: d.id }))!.json;
console.log("reign:", save.id, save.world.name, save.ruler.name, save.titles[0], "| people", save.people.length, "| fronts", save.fronts.length);
// the words of a turn and a scene, through the court plugin
{
  const st = JSON.parse(fs.readFileSync(path.join(app, "data", "saves", save.id, "realm.json"), "utf8"));
  st.people[0].loyalty = -3; // someone who cannot be trusted, so a scene can be played
  fs.writeFileSync(path.join(app, "data", "saves", save.id, "realm.json"), JSON.stringify(st));
  const d1 = (await call("POST", `/realm/saves/${save.id}/dawn`))!.json;
  const rep = (await call("POST", `/court/${save.id}/report`, {}))!.json;
  const m = d1.matters.find((x: any) => x.kind === "disloyal");
  const sc = (await call("POST", `/court/${save.id}/scene`, { matter: m.id, opt: "talk" }))!.json;
  await call("POST", `/court/${save.id}/scene/${m.id}/talk`, { text: "Скажи сам." });
  const act = (await call("POST", `/realm/saves/${save.id}/act`, { matter: m.id, opt: "talk", mode: "scene", domain: sc.approaches[1].domain }))!.json;
  const end = (await call("POST", `/court/${save.id}/scene/${m.id}/close`, {}))!.json;
  await call("POST", `/realm/saves/${save.id}/dusk`, { orders: {} });
  const ch = (await call("POST", `/court/${save.id}/chronicle`, {}))!.json;
  console.log("report plain:", rep.plain, "| scene lines", end.lines.length, "state", end.state, "band", act.result.band, "=", end.result.band, "| chronicle plain:", ch.plain, "outcomes", Object.keys(ch.outcomes).length);
}
let v = save;
for (let t = 0; t < 12 && !v.fallen; t++) {
  v = (await call("POST", `/realm/saves/${save.id}/dawn`))!.json;
  const orders = Object.fromEntries(v.matters.map((m: any) => [m.id, { opt: m.options.find((o: any) => o.canPay).id, mode: "office" }]));
  v = (await call("POST", `/realm/saves/${save.id}/dusk`, { orders }))!.json;
}
console.log("after turns:", v.turn, "rank", v.rank, "res", ["wealth", "supply", "force", "sway"].map((k) => v.res[k].val).join("/"), "fallen", v.fallen?.how ?? "no");
console.log("files:", fs.readdirSync(path.join(app, "data"), { recursive: true }).filter((x: any) => String(x).includes(".")).map(String).sort().join(", "));
await call("GET", "/realm/saves");
await call("DELETE", `/realm/saves/${save.id}`);
console.log("after delete:", fs.existsSync(path.join(app, "data", "saves", save.id)) ? "folder still there" : "folder gone", "| index", fs.readFileSync(path.join(app, "data", "saves", "index.json"), "utf8"));
fs.rmSync(root, { recursive: true, force: true });
process.exit(0);
