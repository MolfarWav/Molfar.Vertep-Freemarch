// The DM (the design notes): land's fronts, facts and their reach; voice's gate talk and talk lore; the dm plugin's
// world book and chronicle. Host helpers as in test/voice-models.test.ts.
import { describe, expect, test } from "bun:test";
import * as D from "../plugins/dm/plugin.js";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

function fakeHost() {
  const files = new Map<string, string>();
  files.set("talk-presets.json", JSON.stringify({ active: "classic" })); // these tests read the Classic layout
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
function call(host: any, method: string, path: string, body?: any, answer?: (req: any) => any) {
  const req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const before = JSON.stringify([...host.files.entries()]);
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host) ?? D.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    expect(JSON.stringify([...host.files.entries()])).toBe(before); // pass A writes nothing
    const p = host.llm.pending;
    host.asked.push(p.req);
    host.llm.results = { [p.key]: answer ? answer(p.req) : { text: "", model: "error", error: "no model" } };
  }
  throw new Error("the route kept asking");
}
// A world that has lived `days` world days, every pause settled the quiet way.
function lived(seed: string, days: number) {
  const { state: st, grid } = L.newWorld({ seed, lang: "en" });
  const end = days * 1440;
  while (st.clock.t < end) {
    L.advance(st, grid, Math.min(1440, end - st.clock.t));
    if (st.pause) L.resolve(st, grid, st.pause.kind === "traveller" ? "talk" : ["quest", "site"].includes(st.pause.kind) ? "pass" : st.pause.kind === "raid" ? "hide" : "flee");
  }
  return { st, grid };
}
const cheb = (a: any, b: any) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const settled = (st: any) => st.places.filter((p: any) => p.kind === "town" || p.kind === "village");
const PLAYER_ONLY = ["recruit", "swell", "muster", "hunt", "burn", "clue"];

describe("land: fronts", () => {
  test("a new world has an empty DM and the band's base", () => {
    const { state: st } = L.newWorld({ seed: "dm-new", lang: "en" });
    expect(st.dm).toEqual({ v: 1, seq: 0, fronts: [], done: [], facts: [], rest: {} });
    expect(st.band.base).toBe(st.band.strength);
    expect(st.band.baseSize).toBe(st.band.size);
  });

  test("the first world day gives each power a front, one at most", () => {
    const { st } = lived("dm-first", 1);
    const owners = st.dm.fronts.map((f: any) => f.owner);
    expect(new Set(owners).size).toBe(owners.length);
    expect(owners).toContain(st.band.leader);
    for (const lord of st.people.filter((p: any) => p.role === "lord")) expect(owners).toContain(lord.id);
    for (const f of st.dm.fronts) {
      expect(L.FRONT_GOALS).toContain(f.goal);
      expect(f.size).toBe(L.RULES.dm.size[f.goal]);
    }
  });

  test("the clock step is Roleplay's d6", () => {
    expect([1, 2, 3, 4, 5, 6].map((d) => L.clockStep(d))).toEqual([
      { by: 0, stirred: false }, { by: 0, stirred: false }, { by: 1, stirred: false }, { by: 1, stirred: false }, { by: 1, stirred: true }, { by: 1, stirred: true },
    ]);
  });

  test("the same seed lives the same DM", () => {
    expect(JSON.stringify(lived("dm-same", 40).st.dm)).toBe(JSON.stringify(lived("dm-same", 40).st.dm));
  });

  test("fronts end, rest and start again; the band stays within its bounds", () => {
    const D_ = L.RULES.dm;
    for (const seed of ["dm-a", "dm-b", "dm-c"]) {
      const { st } = lived(seed, 150);
      expect(st.dm.done.length).toBeGreaterThan(5);
      expect(st.band.size).toBeLessThanOrEqual(st.band.baseSize + D_.sizeUp);
      expect(st.band.strength).toBeLessThanOrEqual(st.band.base + D_.strengthUp);
      expect(st.band.strength).toBeGreaterThanOrEqual(Math.max(1, st.band.base - D_.strengthDown));
      const goals = new Set(st.dm.done.map((f: any) => f.goal));
      expect(goals.has("hunt") || goals.has("feud")).toBe(true);
    }
  }, 20_000); // three worlds lived for 150 days: near bun's 5-second default on a busy machine

  test("the DM's facts never reach the player's log", () => {
    const { st } = lived("dm-log", 60);
    expect(st.dm.facts.length).toBeGreaterThan(5);
    expect(st.log.some((e: any) => PLAYER_ONLY.includes(e.k))).toBe(false);
  });
});

describe("land: facts travel", () => {
  test("a public fact reaches every town and village at travel speed; a local one only near", () => {
    const { st } = lived("dm-reach", 60);
    const pub = st.dm.facts.find((f: any) => f.vis === "public" && f.where);
    const loc = st.dm.facts.find((f: any) => f.vis === "local" && f.where);
    expect(pub && loc).toBeTruthy();
    const from = L.placeById(st, pub.where);
    for (const p of settled(st)) {
      const r = pub.reach[p.id];
      expect(r.t).toBe(pub.t + cheb(from, p) * L.RULES.dm.cellMinutes);
      expect(r.u).toBe(r.t + L.RULES.dm.talkDays * 1440);
    }
    const lfrom = L.placeById(st, loc.where);
    for (const p of settled(st)) expect(!!loc.reach[p.id]).toBe(cheb(lfrom, p) <= L.RULES.dm.localCells);
  });

  test("twists grow with distance and name another village or garble a clue", () => {
    let twisted = 0;
    for (const seed of ["dm-t1", "dm-t2", "dm-t3"]) {
      const { st } = lived(seed, 120);
      for (const f of st.dm.facts) for (const [pid, r] of Object.entries<any>(f.reach)) {
        if (!r.w && !r.g) continue;
        twisted++;
        if (r.w) {
          // a raid, a burning or an economy fact told of a village (land's addFact,  phase 6)
          expect(["raid", "burn", "shortage", "glut", "tax_raise", "caravan_lost", "prosper", "relief", "extort", "pact"]).toContain(f.k);
          expect(r.w).not.toBe(f.where);
          expect(L.placeById(st, r.w).kind).toBe("village");
        } else expect(f.k).toBe("clue");
        expect(cheb(L.placeById(st, pid), L.placeById(st, f.where))).toBeGreaterThan(0);
      }
    }
    expect(twisted).toBeGreaterThan(0);
  });
});

describe("land: what fronts do", () => {
  // a world on the minute before its first day, with one full front of the given goal: the day ends it
  function oneShort(goal: string, owner: (st: any) => any) {
    const { state: st, grid } = L.newWorld({ seed: `dm-${goal}`, lang: "en" });
    L.advance(st, grid, 1435); // to the minute before the first day's start
    const o = owner(st);
    const size = L.RULES.dm.size[goal];
    const village = st.places.find((p: any) => p.kind === "village");
    const hidden = st.places.find((p: any) => (p.kind === "ruins" || p.kind === "dungeon") && !p.found);
    st.dm.seq = 1;
    st.dm.fronts = [{ id: "f1", owner: o.id, goal, target: goal === "prospect" ? hidden.id : st.band.id, place: goal === "feud" ? village.id : goal === "prospect" ? st.guild.place : o.place, size, clock: size, since: 0, half: true, status: "active" }];
    for (const p of st.people) if (p.id !== o.id) st.dm.rest[p.id] = 1e8; // nobody else starts a front
    return { st, grid, village, hidden };
  }
  const lord = (st: any) => st.people.find((p: any) => p.role === "lord");

  test("a hunt weakens the band, sends it home and keeps it there", () => {
    const { st, grid } = oneShort("hunt", lord);
    st.band.strength = st.band.base + 1;
    st.band.size = st.band.baseSize + 2;
    L.advance(st, grid, 5);
    expect(st.band.strength).toBe(st.band.base);
    expect(st.band.size).toBe(st.band.baseSize);
    expect(st.band.lie).toBe(st.clock.t + L.RULES.dm.lieLowDays * 1440);
    expect(st.band.goal.kind).toBe("rest");
    expect(st.dm.facts.at(-1).k).toBe("hunt");
    expect(st.dm.done.at(-1)).toMatchObject({ goal: "hunt", status: "done" });
    // two days on, the band has not left its camp
    for (let i = 0; i < 2 * 24; i++) {
      L.advance(st, grid, 60);
      if (st.pause) L.resolve(st, grid, st.pause.kind === "site" ? "pass" : "flee");
      expect(["rest"]).toContain(st.band.goal.kind);
    }
  });

  test("a burning makes the village's inn dearer for two days, and is no band trouble", () => {
    const other = (st: any) => st.people.filter((p: any) => p.role === "lord")[1];
    const { st, grid, village } = oneShort("feud", other);
    L.advance(st, grid, 5);
    expect(st.dm.facts.at(-1)).toMatchObject({ k: "burn", where: village.id, vis: "public" });
    expect(village.burnt).toBe(st.clock.t + L.RULES.dm.burntDays * 1440);
    expect(village.trouble || 0).toBeLessThanOrEqual(st.clock.t);
    expect(L.innPrice(st, village)).toBe(L.RULES.inn.village * L.RULES.dm.burntInn);
    st.party.at = [village.x, village.y];
    st.party.purse = 50;
    const r = L.lodge(st);
    expect(r.ok).toBe(true);
    expect(st.party.purse).toBe(50 - L.RULES.inn.village * L.RULES.dm.burntInn);
    st.party.rest = null;
    st.clock.t = village.burnt;
    expect(L.innPrice(st, village)).toBe(L.RULES.inn.village);
  });

  test("a guild clue heard in a settlement makes its place known", () => {
    const gm = (st: any) => st.people.find((p: any) => p.role === "guildmaster");
    const { st, grid, hidden } = oneShort("prospect", gm);
    L.advance(st, grid, 5);
    const clue = st.dm.facts.at(-1);
    expect(clue).toMatchObject({ k: "clue", clue: hidden.id, where: st.guild.place });
    expect(hidden.found).toBe(false);
    // the party is in the town, where the talk starts: step out and back in
    const town = L.placeById(st, st.guild.place);
    const out = [town.x + 1, town.y].every((v, i) => v < (i ? grid.h : grid.w)) && L.passable(grid, town.x + 1, town.y) ? [town.x + 1, town.y] : [town.x - 1, town.y];
    expect(L.travelTo(st, grid, out[0], out[1]).ok).toBe(true);
    for (let i = 0; i < 20 && st.party.path.length; i++) { L.advance(st, grid, 60); if (st.pause) L.resolve(st, grid, ["quest", "site"].includes(st.pause.kind) ? "pass" : "flee"); }
    expect(L.travelTo(st, grid, town.x, town.y).ok).toBe(true);
    for (let i = 0; i < 20 && st.party.path.length; i++) { L.advance(st, grid, 60); if (st.pause) L.resolve(st, grid, ["quest", "site"].includes(st.pause.kind) ? "pass" : "flee"); }
    expect(st.party.at).toEqual([town.x, town.y]);
    expect(hidden.found).toBe(true);
    expect(st.party.leads).toContain(hidden.id);
  });
});

describe("land: the DM in a snapshot", () => {
  test("a page's DM is cleaned: known shapes, real ids, clocks within size, one front an owner", () => {
    const { st, grid } = lived("dm-snap", 20);
    const raw = JSON.parse(JSON.stringify(st));
    const owner = st.dm.fronts[0].owner;
    raw.dm.fronts.push({ id: "f999", owner, goal: "swell", clock: 99, size: 99 }); // a second front of the same owner
    raw.dm.fronts[0].clock = 999;
    raw.dm.facts.push({ id: "d998", k: "dragon", vis: "public", reach: {} }, { id: "d999", t: 0, k: "raid", vis: "public", where: "p99", reach: { p99: { t: 0, u: 9 }, [settled(st)[0].id]: { t: 5, u: 1, w: "p99", g: true } } });
    raw.places.find((p: any) => p.kind === "town").burnt = 1e7;
    const m = L.mergeSnapshot(st, raw, grid);
    expect(m.dm.fronts.filter((f: any) => f.owner === owner).length).toBe(1);
    expect(m.dm.fronts[0].clock).toBeLessThanOrEqual(m.dm.fronts[0].size);
    expect(m.dm.facts.some((f: any) => f.k === "dragon")).toBe(false);
    const last = m.dm.facts.at(-1);
    expect(last.where).toBe(null);
    expect(Object.keys(last.reach)).toEqual([settled(st)[0].id]);
    expect(last.reach[settled(st)[0].id]).toEqual({ t: 5, u: 5, g: 1 });
    expect(m.dm.seq).toBeGreaterThanOrEqual(999);
    expect(m.places.find((p: any) => p.kind === "town").burnt).toBeUndefined();
  });

  test("a world saved before the DM gets one when read", () => {
    const host = fakeHost();
    const r = call(host, "POST", "/land/saves", { seed: "dm-old", lang: "en" });
    const old = JSON.parse(host.files.get("saves/w1/state.json") as string);
    delete old.dm;
    delete old.band.base;
    delete old.band.baseSize;
    host.files.set("saves/w1/state.json", JSON.stringify(old));
    const got = call(host, "GET", "/land/saves/w1");
    expect(got.json.state.dm).toEqual({ v: 1, seq: 0, fronts: [], done: [], facts: [], rest: {} });
    expect(got.json.state.band.base).toBe(r.json.state.band.strength);
    const adv = call(host, "POST", "/land/saves/w1/advance", { minutes: 1440 });
    expect(adv.json.state.dm.fronts.length).toBeGreaterThan(0);
  });
});

describe("voice: the DM at the gate and in a talk", () => {
  test("the gate tells the DM's news that reached it, newest first, never an unfound place", () => {
    const { st } = lived("dm-gate", 60);
    for (const p of st.places) p.found = true;
    const town = L.placeById(st, st.guild.place);
    const heard = st.dm.facts.filter((f: any) => { const r = f.reach[town.id]; return r && r.t <= st.clock.t && st.clock.t <= r.u && !(f.k === "clue" && r.g); });
    expect(heard.length).toBeGreaterThan(0);
    const facts = V.gateFacts(st, { places: {} }, town.id);
    expect(L.FACT_KINDS).toContain(facts[0].k);
    const lines = V.plainRumours(facts, "en");
    expect(lines.every((l: string) => l && !l.includes("undefined"))).toBe(true);
    expect(V.plainRumours(facts, "uk").every((l: string) => l && !l.includes("undefined"))).toBe(true);
    // a raid or burning at a place not found is not told
    for (const p of st.places) if (p.kind === "village") p.found = false;
    for (const f of V.gateFacts(st, { places: {} }, town.id)) expect(["raid", "burn"]).not.toContain(f.k);
  });

  test("a twisted raid is told of the wrong village", () => {
    const { st } = lived("dm-twist", 120);
    let checked = 0;
    for (const f of st.dm.facts.filter((x: any) => x.k === "raid")) {
      for (const [pid, r] of Object.entries<any>(f.reach)) {
        if (!r.w) continue;
        const s = JSON.parse(JSON.stringify(st));
        for (const p of s.places) p.found = true;
        s.clock.t = r.t;
        s.dm.facts = [f];
        const told = V.gateFacts(s, { places: {} }, pid).find((x: any) => x.k === "raid");
        expect(told.place).toBe(L.placeById(st, r.w).name);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  test("a talk knows only the book lines that reached the person's home, within the budget", () => {
    const { st } = lived("dm-lore", 60);
    const book = D.seedBook(null, st, {});
    D.fileLines(book, st, {}, st.dm.facts, null);
    const head = st.people.find((p: any) => p.role === "head");
    const lore = V.loreFor(st, book, head, "");
    expect(lore.join("\n").length).toBeLessThanOrEqual(V.LORE_MAX);
    for (const line of lore) {
      const rec = Object.values<any>(book.records).find((r) => line.startsWith(`${r.name}, day `));
      const l = rec.lines.find((x: any) => line.endsWith(x.text));
      const f = st.dm.facts.find((x: any) => x.id === l.d);
      expect(f.who === head.id || f.where === head.place || (f.reach[head.place] && f.reach[head.place].t <= st.clock.t)).toBe(true);
    }
    // the player names a lord: his newest heard line comes too
    const lord = st.people.find((p: any) => p.role === "lord");
    const named = V.loreFor(st, book, head, `What of ${book.records[lord.id].name}?`);
    expect(named.length).toBeGreaterThanOrEqual(lore.length);
  });

  test("the talk prompt carries the lore and stays within its budget", () => {
    const host = fakeHost();
    call(host, "POST", "/land/saves", { seed: "dm-talkp", lang: "en" });
    for (let d = 0; d < 40; d++) {
      const a = call(host, "POST", "/land/saves/w1/advance", { minutes: 1440 });
      if (a.json.pause) call(host, "POST", "/land/saves/w1/resolve", { choice: a.json.pause.kind === "traveller" ? "talk" : ["quest", "site"].includes(a.json.pause.kind) ? "pass" : a.json.pause.kind === "raid" ? "hide" : "flee" });
    }
    call(host, "POST", "/dm/w1/chronicle", { plain: true });
    call(host, "POST", "/dm/w1/chronicle", { plain: true });
    const st = JSON.parse(host.files.get("saves/w1/state.json") as string);
    const lord = st.people.find((p: any) => p.role === "lord");
    call(host, "POST", "/voice/w1/talk", { person: lord.id, text: "x".repeat(300), history: Array.from({ length: 6 }, (_, i) => ({ who: i % 2 ? "them" : "me", text: "y".repeat(300) })) });
    const prompt = host.asked.at(-1).messages.at(-1).content;
    expect(prompt).toContain("What you remember");
    expect(prompt.length).toBeLessThanOrEqual(V.BUDGET.talk + 60);
  });
});

describe("dm plugin: the world book and the chronicle", () => {
  function world(days: number) {
    const host = fakeHost();
    call(host, "POST", "/land/saves", { seed: "dm-book", lang: "en" });
    for (let d = 0; d < days; d++) {
      const a = call(host, "POST", "/land/saves/w1/advance", { minutes: 1440 });
      if (a.json.pause) call(host, "POST", "/land/saves/w1/resolve", { choice: a.json.pause.kind === "traveller" ? "talk" : ["quest", "site"].includes(a.json.pause.kind) ? "pass" : a.json.pause.kind === "raid" ? "hide" : "flee" });
    }
    return { host, st: JSON.parse(host.files.get("saves/w1/state.json") as string) };
  }

  test("the book has a record for each power, head, settlement, the band and the guild", () => {
    const { host, st } = world(0);
    const r = call(host, "GET", "/dm/w1/book");
    const recs = r.json.book.records;
    for (const p of st.people.filter((x: any) => ["lord", "guildmaster", "head", "bandit"].includes(x.role))) expect(recs[p.id].kind).toBe("person");
    for (const p of st.places.filter((x: any) => ["town", "village", "castle", "fortress"].includes(x.kind))) expect(recs[p.id].kind).toBe("place");
    expect(recs[st.band.id].kind).toBe("group");
    expect(recs.guild.kind).toBe("group");
    expect(recs[st.people[0].id].keys).toContain(st.people[0].name.toLowerCase());
    expect(host.files.has("saves/w1/book.json")).toBe(false); // a GET writes nothing
  });

  test("the chronicle's stories of people are read, not copied: in the view and in the chronicle's who and where", () => {
    const { host, st } = world(20);
    const batch = D.pendingFacts(st, D.emptyBook());
    const id = batch.flatMap((f: any) => D.touched(st, f)).find((x: string) => st.people.some((p: any) => p.id === x));
    const folk = (st.folk || [])[0];
    const mem: any = { v: 1, people: { [id]: { story: `${"I recall old days. ".repeat(20)}The party saved my mill.`, t: 0, week: 2 }, ghost: { story: "Nobody now.", t: 0, week: 1 } } };
    if (folk) mem.people[folk.id] = { story: "I sold the party bread.", t: 0, week: 2, plain: true };
    mem.people[id].arcs = [{ from: 1, to: 1, label: "The flood", facts: ["The party carried sacks"], feel: "grateful" }, { bad: true }];
    host.files.set("saves/w1/memory.json", JSON.stringify(mem));
    const view = call(host, "GET", "/dm/w1/book").json;
    expect(view.stories[id].story.endsWith("The party saved my mill.")).toBe(true);
    expect(view.stories[id].week).toBe(2);
    expect(view.stories[id].arcs).toEqual([{ from: 1, to: 1, label: "The flood", facts: ["The party carried sacks"], feel: "grateful" }]);
    expect(view.stories.ghost).toBeUndefined();
    if (folk) expect(view.stories[folk.id]).toMatchObject({ story: "I sold the party bread.", plain: true });
    call(host, "POST", "/dm/w1/chronicle", {}, () => ({ text: "{}" }));
    const ask = host.asked.at(-1).messages.at(-1).content;
    expect(ask).toContain("With the party, in their words: …");
    expect(ask).toContain("The party saved my mill.");
    expect(ask.length).toBeLessThanOrEqual(D.BUDGET.chronicle + 60);
    expect(JSON.stringify(JSON.parse(host.files.get("saves/w1/book.json") as string))).not.toContain("saved my mill");
  });

  test("a chronicle files the model's lines into the records the facts touch, and moves the cursor", () => {
    const { host, st } = world(20);
    const batch = D.pendingFacts(st, D.emptyBook());
    expect(batch.length).toBeGreaterThan(0);
    const r = call(host, "POST", "/dm/w1/chronicle", {}, (req) => {
      const ids = [...req.messages.at(-1).content.matchAll(/^(d\d+), day/gm)].map((m: any) => m[1]);
      return { text: JSON.stringify({ lines: Object.fromEntries(ids.map((id: string) => [id, `Chronicle of ${id}.`])) }) };
    });
    expect(r.json).toMatchObject({ filed: batch.length, cursor: Number(batch.at(-1).id.slice(1)) });
    expect(host.asked.at(-1).messages.at(-1).content.length).toBeLessThanOrEqual(D.BUDGET.chronicle + 40);
    const book = JSON.parse(host.files.get("saves/w1/book.json") as string);
    for (const f of batch) for (const id of D.touched(st, f)) if (book.records[id]) expect(book.records[id].lines.some((l: any) => l.d === f.id && l.text === `Chronicle of ${f.id}.`)).toBe(true);
    // the next call takes the next facts, or none
    const next = D.pendingFacts(st, book);
    expect(next.every((f: any) => Number(f.id.slice(1)) > book.cursor)).toBe(true);
  });

  test("a failed model files the plain lines, and plain does too", () => {
    const { host, st } = world(20);
    const r = call(host, "POST", "/dm/w1/chronicle", {}); // the stand-in model fails
    expect(r.json.plain).toBe(true);
    expect(r.json.filed).toBeGreaterThan(0);
    const book = JSON.parse(host.files.get("saves/w1/book.json") as string);
    const f = D.pendingFacts(st, D.emptyBook())[0];
    const rec = book.records[D.touched(st, f).find((id: string) => book.records[id])];
    expect(rec.lines.find((l: any) => l.d === f.id).text).toBe(D.plainLine(st, {}, f, "en"));
    const p = call(host, "POST", "/dm/w1/chronicle", { plain: true });
    expect(p.json.plain || p.json.filed === 0).toBe(true);
  });

  test("a record keeps its newest lines only, and a line is filed once", () => {
    const { st } = world(60);
    const book = D.seedBook(null, st, {});
    D.fileLines(book, st, {}, st.dm.facts, null);
    D.fileLines(book, st, {}, st.dm.facts, null);
    for (const r of Object.values<any>(book.records)) {
      expect(r.lines.length).toBeLessThanOrEqual(D.LINES_MAX);
      expect(new Set(r.lines.map((l: any) => l.d)).size).toBe(r.lines.length);
    }
  });

  test("plain lines exist for every fact kind in both languages", () => {
    const { st } = world(60);
    for (const k of L.FACT_KINDS) {
      const f = st.dm.facts.find((x: any) => x.k === k) || { id: "d1", t: 0, k, who: st.people[0].id, where: st.guild.place, clue: st.guild.place };
      for (const lang of ["en", "uk"]) expect(D.plainLine(st, {}, f, lang)).not.toBe("");
    }
  });

  test("a new world clears the old book", () => {
    const { host } = world(10);
    call(host, "POST", "/dm/w1/chronicle", { plain: true });
    expect(host.files.has("saves/w1/book.json")).toBe(true);
    call(host, "POST", "/land/saves", { seed: "dm-book2", lang: "en", replace: true });
    expect(host.files.has("saves/w1/book.json")).toBe(false);
  });
});
