// A world of many provinces and kingdoms: the skeleton code lays from a seed and a setup, the start
// province drawn from its record, world.json in the save, the DM step that names the world, and the start screen's
// preview, which must match what the server makes.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import { emptyProv, emptyWorldForm, previewSkeleton, previewStart, worldOver, worldSpec } from "@/ui/NewWorld";
import { relationWord } from "@/ui/journal/WorldTab";

function fakeHost() {
  const files = new Map<string, string>();
  return {
    files,
    asked: [] as any[],
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
    },
    llm: { results: {} as any, request(key: string, req: any) { this.pending = { key, req }; }, pending: null as any },
  };
}
// Runs a route the way the engine does: again from scratch after each model call. Pass A must write nothing.
function call(host: any, method: string, path: string, body?: any, answer?: (req: any) => any) {
  const req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const before = JSON.stringify([...host.files.entries()]);
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    expect(JSON.stringify([...host.files.entries()])).toBe(before);
    const p = host.llm.pending;
    host.asked.push(p.req);
    host.llm.results = { [p.key]: answer ? answer(p.req) : { text: "", model: "error", error: "no model" } };
  }
  throw new Error("the route kept asking");
}
const json = (o: any) => ({ text: "```json\n" + JSON.stringify(o) + "\n```", model: "fake" });
const read = (host: any, p: string) => JSON.parse(host.files.get(p));

/** Every province reachable from the first by neighbours. */
function connected(world: any): boolean {
  const at = new Map(world.provinces.map((p: any) => [p.id, p]));
  const seen = new Set([world.provinces[0].id]);
  const q = [world.provinces[0].id];
  for (let i = 0; i < q.length; i++) for (const m of (at.get(q[i]) as any).neighbours) if (!seen.has(m)) { seen.add(m); q.push(m); }
  return seen.size === world.provinces.length;
}

describe("the world setup", () => {
  const W = L.RULES.world;
  test("counts are clamped, closed lists keep known values, texts are cut", () => {
    const s = L.cleanWorldSpec({ provinces: 9999, kingdoms: 50, climates: ["snow", "moon"], peoples: ["elf", "giant"], towns: "lots", premise: "x".repeat(5000), start: "v03" });
    expect(s.provinces).toBe(W.provinces.max);
    expect(s.kingdoms).toBe(W.kingdoms.max);
    expect(s.climates).toEqual(["snow"]);
    expect(s.peoples).toEqual({ elf: 1 });
    expect(s.towns).toBe("normal");
    expect(s.premise.length).toBeLessThanOrEqual(W.textMax);
    expect(s.start).toBe("v03");
  });
  test("an empty setup is today's defaults, and kingdoms never outnumber provinces", () => {
    const s = L.cleanWorldSpec({});
    expect(s.provinces).toBe(W.provinces.def);
    expect(s.kingdoms).toBe(W.kingdoms.def);
    expect(s.climates).toEqual(L.CLIMATES);
    expect(s.peoples).toEqual({ human: 1 });
    expect(L.cleanWorldSpec({ provinces: 2, kingdoms: 5 }).kingdoms).toBe(2);
  });
  test("kingdom sketches (what a file will fill) keep closed fields and set the count", () => {
    const s = L.cleanWorldSpec({ provinces: 20, kingdoms: [{ name: "Aster", people: "dwarf", size: 9 }, { name: "Brine", people: "orc", line: "Salt and spite." }] });
    expect(s.kingdoms).toBe(2);
    expect(s.sketches[0]).toEqual({ name: "Aster", people: "dwarf", size: 4 });
    expect(s.sketches[1]).toEqual({ name: "Brine", line: "Salt and spite.", size: 1 });
  });
});

describe("the world's skeleton", () => {
  test("the same seed and setup make the same world; another seed another", () => {
    const a = L.makeWorld("same", { provinces: 15, kingdoms: 4 }, "en");
    const b = L.makeWorld("same", { provinces: 15, kingdoms: 4 }, "en");
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(L.makeWorld("other", { provinces: 15, kingdoms: 4 }, "en"))).not.toBe(JSON.stringify(a));
  });
  for (const [n, k] of [[1, 1], [12, 3], [40, 8], [400, 8]]) {
    test(`${n} provinces in ${k} kingdoms hold together`, () => {
      const w = L.makeWorld(`size-${n}`, { provinces: n, kingdoms: k }, "uk");
      expect(w.provinces.length).toBe(n);
      expect(w.kingdoms.length).toBe(Math.min(n, k));
      expect(connected(w)).toBe(true);
      const ids = new Set(w.provinces.map((p: any) => p.id));
      const names = new Set(w.provinces.map((p: any) => p.name));
      expect(names.size).toBe(n);
      for (const p of w.provinces) {
        for (const m of p.neighbours) expect(w.provinces.find((q: any) => q.id === m).neighbours).toContain(p.id);
        expect(w.kingdoms.some((x: any) => x.id === p.kingdom)).toBe(true);
        expect(L.CLIMATES).toContain(p.climate);
        expect(L.ECON_ARCHETYPES).toContain(p.archetype);
        expect(p.wealth).toBeGreaterThanOrEqual(0);
        expect(p.wealth).toBeLessThanOrEqual(100);
        expect(Object.keys(p.peoples).every((r) => L.RACES.includes(r))).toBe(true);
        expect(p.drawn).toBe(false);
        expect(w.people.some((f: any) => f.id === p.lord)).toBe(true);
      }
      for (const king of w.kingdoms) {
        expect(w.provinces.find((p: any) => p.id === king.capital).kingdom).toBe(king.id);
        expect(w.people.find((f: any) => f.id === king.ruler).role).toBe("ruler");
        for (const [o, v] of Object.entries(king.relations)) {
          expect(Math.abs(v as number)).toBeLessThanOrEqual(100);
          expect(w.kingdoms.find((x: any) => x.id === o).relations[king.id]).toBe(v);
        }
      }
      for (const b of w.borders) expect(ids.has(b.a) && ids.has(b.b)).toBe(true);
      expect(ids.has(w.start)).toBe(true);
      // every province owns land on the map the page redraws
      const owned = new Set(Array.from(L.worldRaster(w).owner as ArrayLike<number>).filter((o) => o >= 0));
      expect(owned.size).toBe(n);
    });
  }
  test("the setup's climates and peoples are the only ones laid", () => {
    const w = L.makeWorld("cold", { provinces: 30, climates: ["snow", "taiga"], peoples: ["dwarf"] }, "en");
    expect(w.provinces.every((p: any) => p.climate === "snow" || p.climate === "taiga")).toBe(true);
    expect(w.provinces.every((p: any) => Object.keys(p.peoples).every((r) => r === "dwarf"))).toBe(true);
  });
  test("a start picked on the map is kept, a bad one falls back to a province of code's choice", () => {
    expect(L.makeWorld("pick", { provinces: 12, start: "v07" }, "en").start).toBe("v07");
    const w = L.makeWorld("pick", { provinces: 12, start: "v99" }, "en");
    expect(w.provinces.some((p: any) => p.id === w.start)).toBe(true);
    expect(["lava", "ash"]).not.toContain(w.provinces.find((p: any) => p.id === w.start).climate);
  });
  test("the plain premise names the world's size in its language", () => {
    const w = L.makeWorld("words", { provinces: 3, kingdoms: 1 }, "uk");
    expect(L.plainPremise(w)).toContain("3 провінції");
  });
});

describe("the start province drawn from its record", () => {
  test("its record sets the province spec, the peoples, the seated lord and the capital flag", () => {
    const w = L.makeWorld("draw", { provinces: 12, peoples: ["elf"] }, "en");
    const rec = w.provinces.find((p: any) => p.id === w.start);
    const d = L.drawSpecOf(w, w.start, null);
    expect(d.province.id).toBe(rec.id);
    expect(d.province.seed).toBe(`${w.seed}|${rec.id}`);
    expect(d.province.archetype).toBe(rec.archetype);
    expect(d.province.name).toBe(rec.name);
    expect(d.races[0]).toBe(Object.keys(rec.peoples)[0]);
    expect(d.seat.name).toBe(w.people.find((f: any) => f.id === rec.lord).name);
    expect(d.capital).toBe(rec.capital);
  });
  test("what the player changed wins; the classic kind keeps today's province", () => {
    const w = L.makeWorld("draw", { provinces: 12 }, "en");
    const d = L.drawSpecOf(w, w.start, { archetype: "mining", towns: 2, name: "Gorse", wealth: 90 });
    expect(d.province).toMatchObject({ archetype: "mining", towns: 2, name: "Gorse", wealth: 90 });
    const c = L.drawSpecOf(w, w.start, { archetype: "classic" });
    expect(c.province.archetype).toBeUndefined();
    expect(c.province.shape).toBeUndefined();
  });
});

describe("a world in the save", () => {
  test("a setup writes world.json, draws the start from its record and fills the index", () => {
    const host = fakeHost();
    const r = call(host, "POST", "/land/saves", { seed: "realm-1", lang: "en", world: { provinces: 10, kingdoms: 2 } });
    expect(r.status).toBe(201);
    const world = read(host, "saves/w1/world.json");
    expect(world.provinces.length).toBe(10);
    const rec = world.provinces.find((p: any) => p.id === world.start);
    expect(rec.seen).toBe(true);
    expect(rec.drawn).toBeTruthy();
    expect(r.json.state.province.name).toBe(rec.name);
    expect(r.json.state.province.world).toMatchObject({ size: 10, kingdoms: 2, kingdom: rec.kingdom });
    const lord = world.people.find((f: any) => f.id === rec.lord);
    expect(r.json.state.people.some((p: any) => p.role === "lord" && p.name === lord.name)).toBe(true);
    expect(call(host, "GET", "/land/saves/w1/world").json.world.start).toBe(world.start);
    const entry = call(host, "GET", "/land/saves").json.saves.find((x: any) => x.id === "w1");
    expect(entry).toMatchObject({ provinces: 10, kingdoms: 2 });
  });
  test("without a setup the save is one province, as before, and a world from earlier is removed", () => {
    const host = fakeHost();
    call(host, "POST", "/land/saves", { seed: "realm-2", lang: "en", world: { provinces: 5 } });
    const r = call(host, "POST", "/land/saves", { seed: "realm-2", lang: "en", replace: true });
    expect(r.json.world).toBeNull();
    expect(host.files.has("saves/w1/world.json")).toBe(false);
    expect(call(host, "GET", "/land/saves/w1/world").json.world).toBeNull();
    expect(r.json.state.province.world).toBeUndefined();
  });
});

describe("the DM names the world", () => {
  function made(provinces = 14) {
    const host = fakeHost();
    call(host, "POST", "/land/saves", { seed: "names", lang: "en", world: { provinces, kingdoms: 3 } });
    return host;
  }
  test("names land on known ids; numbers, peoples, the start and its lord stay code's", () => {
    const host = made();
    const before = read(host, "saves/w1/world.json");
    const start = before.provinces.find((p: any) => p.id === before.start);
    const r = call(host, "POST", "/voice/w1/realm", {}, (req) => {
      const ask = req.messages[1].content as string;
      expect(ask).toContain("Fill every id listed above.");
      const kingdoms = Object.fromEntries(before.kingdoms.map((k: any, i: number) => [k.id, { name: `Crown ${i}`, line: "Old and proud." }]));
      const provinces = Object.fromEntries(before.provinces.map((p: any, i: number) => [p.id, { name: `Land ${i}`, lord: `Lord ${i}` }]));
      return json({ premise: "A long peace is ending.", kingdoms, provinces: { ...provinces, nope: { name: "Ghost" } }, figures: { [start.lord]: { name: "Not Allowed" } } });
    });
    expect(r.status).toBe(200);
    const after = read(host, "saves/w1/world.json");
    expect(after.told).toBe(true);
    expect(after.premise).toBe("A long peace is ending.");
    expect(after.kingdoms[0].name).toBe("Crown 0");
    const s2 = after.provinces.find((p: any) => p.id === before.start);
    expect(s2.name).toBe(start.name);
    expect(after.people.find((f: any) => f.id === start.lord).name).toBe(before.people.find((f: any) => f.id === start.lord).name);
    expect(after.provinces.some((p: any) => p.name === "Ghost")).toBe(false);
    for (let i = 0; i < after.provinces.length; i++) {
      expect(after.provinces[i].wealth).toBe(before.provinces[i].wealth);
      expect(after.provinces[i].kingdom).toBe(before.provinces[i].kingdom);
    }
    expect(r.json.left).toBe(0); // the answer named every province, not only the twelve asked
  });
  test("a name already taken is refused", () => {
    const w = L.makeWorld("dupes", { provinces: 6, kingdoms: 2 }, "en");
    const n = V.applyWorldWords(w, { kingdoms: { [w.kingdoms[0].id]: { name: w.kingdoms[1].name } }, provinces: { [w.provinces[0].id]: w.provinces[1].name } }, []);
    expect(n).toBe(0);
  });
  test("no model keeps code's names and says so", () => {
    const host = made();
    const r = call(host, "POST", "/voice/w1/realm", {});
    expect(r.json.plain).toBe(true);
    expect(read(host, "saves/w1/world.json").told).toBe(false);
  });
  test("batches name the rest, nearest first, and stop when none are left", () => {
    const host = made(20);
    call(host, "POST", "/voice/w1/realm", {}, (req) => json({ provinces: Object.fromEntries([...req.messages[1].content.matchAll(/^(v\d+):/gm)].map((m: any) => [m[1], { name: `First ${m[1]}` }])) }));
    const r = call(host, "POST", "/voice/w1/realm", { batch: true }, (req) => json({ provinces: Object.fromEntries([...req.messages[1].content.matchAll(/^(v\d+):/gm)].map((m: any) => [m[1], { name: `Later ${m[1]}` }])) }));
    expect(r.json.left).toBe(0);
    expect(call(host, "POST", "/voice/w1/realm", { batch: true }).json.left).toBe(0);
  });
  test("a world of one province made before this was added has nothing to name", () => {
    const host = fakeHost();
    call(host, "POST", "/land/saves", { seed: "old", lang: "en" });
    expect(call(host, "POST", "/voice/w1/realm", {}).status).toBe(404);
  });
  test("the largest realm prompt stays inside its budget and keeps its closing line", () => {
    const host = fakeHost();
    const long = "The old war burned the river towns and the crown passed to a child. ".repeat(40);
    call(host, "POST", "/land/saves", { seed: "big", lang: "uk", world: { provinces: 400, kingdoms: 8, peoples: ["human", "elf", "dwarf", "demon", "beastfolk"], premise: long, figures: long } });
    let worst = 0;
    call(host, "POST", "/voice/w1/realm", { direction: "x".repeat(300) }, (req) => {
      const ask = req.messages[1].content as string;
      worst = Math.max(worst, ask.length);
      expect(ask).toContain("Fill every id listed above.");
      return { text: "", model: "error", error: "no" };
    });
    call(host, "POST", "/voice/w1/realm", { batch: true }, (req) => {
      worst = Math.max(worst, (req.messages[1].content as string).length);
      return { text: "", model: "error", error: "no" };
    });
    expect(worst).toBeLessThanOrEqual(V.BUDGET.realm + 200); // the language line is added after the clip
    console.log("largest realm prompt (chars):", worst);
  });
});

describe("the start screen's world", () => {
  test("one province sends no world; a world sends its setup and the start picked", () => {
    expect(worldSpec({ ...emptyWorldForm(), on: false })).toBeNull();
    const s = worldSpec({ ...emptyWorldForm(), provinces: 2, kingdoms: 5, start: "v02", premise: "  war  " }) as any;
    expect(s).toMatchObject({ provinces: 2, kingdoms: 2, start: "v02", premise: "war" });
    expect(s.figures).toBeUndefined();
  });
  test("the kind 'world' keeps the record's own; any other kind is sent", () => {
    expect(worldOver({ ...emptyProv(), kind: "world" }).archetype).toBeUndefined();
    expect(worldOver({ ...emptyProv(), kind: "classic" }).archetype).toBe("classic");
    expect(worldOver({ ...emptyProv(), kind: "wild", name: " Fen " })).toMatchObject({ archetype: "wild", name: "Fen" });
  });
  test("the preview is the province the server draws from the same seed and setup", () => {
    const form = { ...emptyWorldForm(), provinces: 9, kingdoms: 2, start: "v04" };
    const over = worldOver({ ...emptyProv(), kind: "world" });
    const world = previewSkeleton("same-seed", "en", worldSpec(form));
    const page = previewStart(world, "same-seed", "en", over);
    const host = fakeHost();
    const r = call(host, "POST", "/land/saves", { seed: "same-seed", lang: "en", world: worldSpec(form), province: over });
    expect(page!.st.province.name).toBe(r.json.state.province.name);
    expect(page!.st.places.map((p: any) => [p.kind, p.x, p.y])).toEqual(r.json.state.places.map((p: any) => [p.kind, p.x, p.y]));
  });
  test("ties read as words", () => {
    expect(relationWord(-60)).toBe("hostile");
    expect(relationWord(-5)).toBe("cold");
    expect(relationWord(10)).toBe("neutral");
    expect(relationWord(30)).toBe("friendly");
    expect(relationWord(60)).toBe("allied");
  });
});
