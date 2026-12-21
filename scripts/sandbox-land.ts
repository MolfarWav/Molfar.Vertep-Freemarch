// Runs the land, voice and battle plugins through the engine's real plugin runtime (QuickJS worker, host.fs jail,
// two-phase model calls) with a fake model, with all the app's plugins enabled, so each route also pays
// for the plugins asked before it. Not a test of the engine: a check that the files work where they will run,
// and a measurement of what a route costs there.
// Run: bun scripts/sandbox-land.ts <path to the engine checkout>
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ENGINE = process.argv[2];
if (!ENGINE) throw new Error("pass the path of the engine checkout");
const at = (p: string) => pathToFileURL(path.join(ENGINE, p)).href;
const { discoverAppPlugins, runPluginRoute } = await import(at("src/plugins/runtime.ts"));
const { PluginStoreService } = await import(at("src/plugins/store.ts"));

const src = path.resolve(import.meta.dir, "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "fm-land-"));
const app = path.join(root, "apps", "freemarch");
fs.cpSync(path.join(src, "plugins"), path.join(app, "plugins"), { recursive: true });
fs.mkdirSync(path.join(app, "data"), { recursive: true });
const plugins = discoverAppPlugins(path.join(root, "apps"), "freemarch");
console.log("plugins in dispatch order:", plugins.map((p: any) => p.id).join(", "));

let calls = 0;
let worldIds: { places: string[]; people: string[] } = { places: [], people: [] };
const deps: any = {
  store: new PluginStoreService(path.join(root, "store")),
  grantsFor: () => [],
  models: {
    generate: async (req: any) => {
      calls++;
      const user: string = req.messages[req.messages.length - 1].content;
      let out: any = {};
      if (user.includes("Places (id, kind")) out = { province: { name: "Пограниччя", blurb: "Край між лісом і ріками." }, places: Object.fromEntries(worldIds.places.map((id) => [id, { name: `Місце ${id}`, words: "Тут тихо." }])), people: Object.fromEntries(worldIds.people.map((id) => [id, { name: `Особа ${id}`, line: "Стоїть прямо." }])), band: { name: "Сірі", line: "Мовчать." } };
      else if (user.includes("card once")) out = { look: "Високий.", manner: "Повільний.", wants: "Спокою.", secret: "Винен гроші.", speech: "повільно, сухо" };
      else if (user.includes("The player says")) out = { reply: "Бери дошку, там є робота." };
      else out = { scene: "Вони виходять з-за дерев.", line: "Платіть." };
      return { text: "```json\n" + JSON.stringify(out) + "\n```", model: "fake", usage: {} };
    },
  },
};
const times: Record<string, number[]> = {};
async function call(method: string, p: string, body?: unknown) {
  const t = performance.now();
  for (const pl of plugins) {
    const r: any = await runPluginRoute(pl, { method, path: p, query: {}, body }, deps);
    if (r) {
      const ms = Math.round(performance.now() - t);
      (times[`${method} ${p.split("/").slice(0, 3).join("/")}`] ||= []).push(ms);
      if (r.status >= 400) console.log(`${method} ${p} -> ${r.status} ${JSON.stringify(r.json ?? r.text).slice(0, 200)}`);
      return r;
    }
  }
  console.log(`${method} ${p} -> no plugin answered`);
  return null;
}

const made = (await call("POST", "/land/saves", { seed: "sandbox", lang: "uk" }))!.json;
worldIds = { places: made.state.places.map((p: any) => p.id), people: made.state.people.map((p: any) => p.id) };
console.log("world:", made.state.province.name, "| places", made.state.places.length, "| people", made.state.people.length, "| grid", made.grid.w + "x" + made.grid.h);
// rest: the party starts in the town, so the inn is here
const lodged = (await call("POST", "/land/saves/w1/lodge"))!;
const woke = (await call("POST", "/land/saves/w1/wake"))!;
const camped = (await call("POST", "/land/saves/w1/camp", { hours: 4 }))!;
const rested = (await call("POST", "/land/saves/w1/advance", { minutes: 240 }))!.json;
const again = (await call("POST", "/land/saves/w1/wake"))!;
console.log("rest: lodge", lodged.status, "purse", lodged.json.state.party.purse, "| wake", woke.status, woke.json.events.map((e: any) => e.k).join(","), "| camp 4 h", camped.status, camped.json.state.party.rest.kind, "| after 240 min rest", rested.state.party.rest, "events", rested.events.map((e: any) => e.k).join(","), "| wake again", again.status);
// the evening meal: a camp that carries its meal, then the supper route on its own, its refusals, the wake
const fed = (await call("POST", "/land/saves/w1/camp", { hours: 2, meal: "auto" }))!;
const twice = (await call("POST", "/land/saves/w1/supper", { meal: "hunt" }))!;
await call("POST", "/land/saves/w1/wake");
await call("POST", "/land/saves/w1/camp", { hours: 2 });
const badMeal = (await call("POST", "/land/saves/w1/supper", { meal: "feast" }))!;
const hunted = (await call("POST", "/land/saves/w1/supper", { meal: "hunt" }))!;
await call("POST", "/land/saves/w1/wake");
const noCamp = (await call("POST", "/land/saves/w1/supper", { meal: "skip" }))!;
console.log("meal: camp+auto", fed.status, JSON.stringify(fed.json.meal), "| second supper", twice.status, JSON.stringify(twice.json.error), "| bad meal", badMeal.status, badMeal.json.error, "| hunt", hunted.status, JSON.stringify(hunted.json.meal), "| no camp", noCamp.status, noCamp.json.error);
const v = made.state.places.find((p: any) => p.kind === "village");
console.log("travel:", JSON.stringify((await call("POST", "/land/saves/w1/travel", { x: v.x, y: v.y }))!.json.minutes), "min");
for (let i = 0; i < 6; i++) await call("POST", "/land/saves/w1/advance", { minutes: 1440 });
const cur = (await call("GET", "/land/saves/w1"))!.json.state;
console.log("after 6 world days: day", Math.floor(cur.clock.t / 1440) + 1, "| party", cur.party.at.join(","), "| purse", cur.party.purse, "| pause", cur.pause ? cur.pause.kind : "none", "| log", cur.log.length);
if (cur.pause) await call("POST", "/land/saves/w1/resolve", { choice: cur.pause.kind === "traveller" ? "pass" : "pay" });
console.log("snapshot:", (await call("PUT", "/land/saves/w1/state", { state: cur }))!.status);
const w = (await call("POST", "/voice/w1/world", { direction: "північний край" }))!.json;
console.log("voice world:", w.plain ? "plain" : w.words.province.name + " / " + w.words.places.p1.name);
console.log("voice card:", JSON.stringify((await call("POST", "/voice/w1/card", { person: "n3" }))!.json.card).slice(0, 60));
console.log("voice talk:", (await call("POST", "/voice/w1/talk", { person: "n3", text: "Є робота?", topic: "work" }))!.json.reply);
const st = JSON.parse(fs.readFileSync(path.join(app, "data", "saves", "w1", "state.json"), "utf8"));
st.pause = { kind: "band", t: st.clock.t };
fs.writeFileSync(path.join(app, "data", "saves", "w1", "state.json"), JSON.stringify(st));
console.log("voice encounter:", (await call("POST", "/voice/w1/encounter", {}))!.json.scene);
const pic = "data:image/jpeg;base64," + "A".repeat(40000);
const put = (await call("PUT", "/battle/w1/portraits", { who: "c1", data: pic }))!;
const got = (await call("GET", "/battle/w1/portraits"))!;
console.log("battle portraits: put", put.status, "| read back", got.json.portraits.c1 === pic);
console.log("model calls:", calls);
console.log("files:", fs.readdirSync(path.join(app, "data"), { recursive: true }).filter((x: any) => String(x).includes(".")).map(String).sort().join(", "));
console.log("route times (ms, all calls of that route):");
for (const [k, v2] of Object.entries(times)) console.log(`  ${k.padEnd(28)} n=${v2.length} first=${v2[0]} median=${v2.slice().sort((a, b) => a - b)[Math.floor(v2.length / 2)]} max=${Math.max(...v2)}`);
await call("DELETE", "/land/saves/w1");
console.log("after delete:", fs.existsSync(path.join(app, "data", "saves", "w1")) ? "folder still there" : "folder gone");
fs.rmSync(root, { recursive: true, force: true });
process.exit(0);
