// Guarding a caravan: how the job is found, how the party walks with the wagon, the attacks of the way, what
// ends it, and what a page's snapshot may say of it.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as Mem from "../plugins/memory/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const E = L.RULES.escort;
const kinds = (events: any[]) => events.map((e) => e.k);
const same = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1];

/** A world with a taken escort contract, the party in the guild's town. */
function hired(seed = "escort", lang = "en") {
  for (let i = 0; i < 20; i++) {
    const { state, grid } = L.newWorld({ seed: `${seed}-${i}`, lang });
    const st = state as any, town = L.placeById(st, st.guild.place);
    for (const p of st.places) p.found = true;
    st.party.at = [town.x, town.y];
    for (let k = 0; k < 20; k++) for (const to of st.places) {
      const c: any = { id: "c900", kind: "escort", road: `cv${k}`, target: to.id, rank: "F", reward: 20, due: st.clock.t + 5 * 1440, taken: true, done: false, pay: { kind: "coins", coins: 25 } };
      st.guild.board = [c];
      st.party.active = [c.id];
      if (to.id !== town.id && !(L.escortOffer(st, grid as any, c.id) as any).error) return { st, grid: grid as any, c, town, to };
    }
  }
  throw new Error("no caravan");
}
/** The same, on the road, with the attacks of the way set to `spots` of its cells (by index). */
function under(at: number[] = [], seed?: string, lang?: string) {
  const w = hired(seed, lang);
  const out: any = L.startEscort(w.st, w.grid, w.c.id);
  expect(out.ok).toBe(true);
  w.st.escort.spots = at.map((i) => w.st.party.path[i].slice());
  return { ...w, out, way: clone(w.st.party.path) as number[][] };
}
/** Walks until the escort ends, a pause opens or the time is up. */
function walk(w: any, minutes = 20 * 1440) {
  const events: any[] = [];
  for (let left = minutes; left > 0 && w.st.escort && !w.st.pause; ) {
    const out: any = L.advance(w.st, w.grid, Math.min(60, left));
    events.push(...out.events);
    left -= Math.max(10, out.used);
  }
  return events;
}
const won = { band: "full", hero: 1, allies: {} }, beaten = { band: "nobut", hero: 0.5, allies: {} };
/** A caravan on the road with the party beside it that wants guards (or not). */
function met(wants = true) {
  for (let i = 0; i < 30; i++) {
    const { state, grid } = L.newWorld({ seed: `escort-road-${i}` });
    const st = state as any;
    for (const p of st.places) p.found = true;
    for (let t = 0; t < 6 * 1440; t += 120) {
      st.clock.t = t;
      for (const m of L.travellers(st, grid) as any[]) {
        if (m.kind !== "caravan" || !m.moving) continue;
        const at = m.at.map(Math.round);
        if (!L.passable(grid, at[0], at[1])) continue;
        st.party.at = at;
        const o: any = L.escortOffer(st, grid, m.id);
        if (wants ? !o.error : o.error === "no_need") return { st, grid: grid as any, m, o };
      }
    }
  }
  throw new Error("no caravan met");
}

describe("the job", () => {
  test("the board posts it for a caravan of the guild's town, one at a time, and its snapshot is kept", () => {
    let seen: any = null;
    for (let i = 0; i < 40 && !seen; i++) {
      const { state, grid } = L.newWorld({ seed: `escort-board-${i}` });
      const st = state as any;
      for (const p of st.places) p.found = true;
      for (let day = 0; day < 30 && !seen; day++) {
        st.clock.t = day * 1440;
        st.guild.board = [];
        L.refillBoard(st, grid as any);
        const list = st.guild.board.filter((c: any) => c.kind === "escort");
        expect(list.length).toBeLessThanOrEqual(1);
        if (list.length) seen = { st, grid, c: list[0] };
      }
    }
    const { st, grid, c } = seen;
    expect(c.road).toMatch(/^cv\d+$/);
    expect(c.target).not.toBe(st.guild.place);
    for (const lang of ["en", "uk"]) expect(L.contractText(st, c, lang)).toContain(L.placeById(st, c.target).name);
    expect((L.takeContract(st, c.id) as any).ok).toBe(true);
    const back: any = L.mergeSnapshot(st, clone(st), grid);
    expect(back.guild.board.find((x: any) => x.id === c.id)).toMatchObject({ kind: "escort", road: c.road, taken: true });
    const bad = clone(st);
    bad.guild.board.find((x: any) => x.id === c.id).road = "pt0";
    expect((L.mergeSnapshot(st, bad, grid) as any).guild.board.some((x: any) => x.id === c.id)).toBe(false);
  });
  test("a contract's caravan waits in the guild's town and names its terms", () => {
    const { st, grid, c, town, to } = hired();
    const o: any = L.escortOffer(st, grid, c.id);
    expect(o).toMatchObject({ to: to.id, from: town.id, reward: 25, contract: c.id, rank: "F" });
    expect(o.cells).toBeGreaterThanOrEqual(E.minCells);
    st.party.at = [to.x, to.y];
    expect(L.escortOffer(st, grid, c.id)).toEqual({ error: "not_here" } as any);
    st.party.at = [town.x, town.y];
    to.trouble = st.clock.t + 1440;
    expect(L.escortOffer(st, grid, c.id)).toEqual({ error: "troubled" } as any);
  });
  test("a caravan met on the road hires the party for the rest of its way, unless it needs nobody today", () => {
    const { st, grid, m, o } = met();
    expect(o).toMatchObject({ id: m.id, to: m.to, rank: "F" });
    expect(o.contract).toBeUndefined();
    expect(o.reward).toBeGreaterThanOrEqual(E.reward[0]);
    expect((L.startEscort(st, grid, m.id) as any).ok).toBe(true);
    expect(st.escort).toMatchObject({ id: m.id, to: m.to, reward: o.reward });
    const none = met(false);
    expect(L.startEscort(none.st, none.grid, none.m.id)).toEqual({ ok: false, error: "no_need" } as any);
  });
  test("nobody hires an ill name", () => {
    const { st, grid, c } = hired();
    for (const p of st.places) L.crimeDeed(st, "town", { places: [p.id], lords: [] }, 5);
    for (const p of st.people.filter((x: any) => x.role === "lord")) L.crimeDeed(st, "town", { places: [], lords: [p.id] }, 9);
    expect((L as any).fameNow(st).bad).toBe(true);
    expect(L.escortOffer(st, grid, c.id)).toEqual({ error: "ill_name" } as any);
  });
});

describe("the attacks of the way", () => {
  test("one roll at the start sets how many, within the owner's ranges, each on its own cell of the way", () => {
    const seen = new Set<number>();
    const { st, grid, c } = hired();
    for (let n = 0; n < 120; n++) {
      const s = clone(st);
      s.rngN = 1000 + n;
      s.clock.t += n; // the number inside a range is drawn from the minute
      L.startEscort(s, grid, c.id);
      const spots: number[][] = s.escort.spots;
      seen.add(spots.length);
      const ix = spots.map((p) => s.party.path.findIndex((q: number[]) => same(p, q)));
      expect(ix.every((i, k) => i >= 0 && i < s.party.path.length - 1 && (k === 0 || i > ix[k - 1]))).toBe(true);
      expect(spots.some(([x, y]) => L.placeAtCell(s, x, y))).toBe(false);
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(E.attacks).toEqual({ full: [0, 0], yesbut: [1, 2], nobut: [2, 3], miss: [4, 4] });
  });
  test("an attack stops the party on its cell; beaten off, the way goes on", () => {
    const w = under([2]);
    walk(w);
    expect(w.st.party.at).toEqual(w.way[2]);
    expect(w.st.pause).toMatchObject({ escort: 1 });
    expect(["beasts", "robbers"]).toContain(w.st.pause.kind);
    for (const lang of ["en", "uk"]) expect(L.plainEncounter(w.st, lang).length).toBeGreaterThan(20);
    expect((L.mergeSnapshot(w.st, clone(w.st), w.grid) as any).pause.escort).toBe(1);
    const out: any = L.resolveBattle(w.st, w.grid, won);
    expect(out.result.fight.escort).toBe("held");
    expect(kinds(out.events)).toContain("escortheld");
    expect(w.st.escort).toMatchObject({ held: 1, spots: [] });
    expect(kinds(walk(w))).toContain("escorthome");
  });
  test("a lost fight loses the caravan, its goods and the job", () => {
    const w = under([2]);
    walk(w);
    const before = L.placeAttitude ? clone(w.st.standing) : null;
    const id = w.st.escort.id;
    const out: any = L.resolveBattle(w.st, w.grid, beaten);
    expect(out.result.fight.escort).toBe("lost");
    expect(kinds(out.events)).toContain("escortlost");
    expect(w.st.escort).toBeNull();
    expect(w.st.party.path).toEqual([]);
    expect(w.st.guild.board).toEqual([]);
    expect(w.st.party.active).toEqual([]);
    expect(w.st.lost[id]).toBeGreaterThan(w.st.clock.t);
    expect((L.travellers(w.st, w.grid) as any[]).some((m) => m.id === id)).toBe(false);
    expect(w.st.standing.g[w.to.id] || 0).toBeLessThan((before?.g || {})[w.to.id] || 0);
  });
  test("running leaves the wagon to them", () => {
    let fled = false;
    for (let n = 0; n < 30 && !fled; n++) {
      const w = under([2]);
      walk(w);
      w.st.rngN += n;
      const out: any = L.resolve(w.st, w.grid, "flee");
      if (!out.result.ok) continue;
      fled = true;
      expect(out.result.escort).toBe("lost");
      expect(w.st.escort).toBeNull();
      expect(w.st.pause).toBeNull();
    }
    expect(fled).toBe(true);
  });
  test("nothing else of the road stops the wagon", () => {
    const w = under([]);
    const n = 8;
    // a prowler, a raiding party, the band, a lair and a place of interest, all on the way
    const cell = w.way[3];
    w.st.lairs = [{ id: "l900", x: cell[0], y: cell[1], ri: 0, foe: { kind: "robbers", strength: 4, size: 3 }, found: false, cd: 0 }];
    w.st.sites = [{ id: "s900", kind: "shrine", name: "x", x: cell[0], y: cell[1], found: false, used: false, gone: false, cd: 0, log: [] }];
    w.st.prowlers = Array.from({ length: n }, (_, i) => ({ id: `w90${i}`, foe: { kind: "beasts", strength: 4, family: "wolves" }, count: 1, at: w.way[1 + i % (w.way.length - 2)].slice(), home: cell.slice(), path: [], leg: 0, wait: 1e7, cd: 0, until: 1e7, born: 0, wins: 0 }));
    w.st.band.at = cell.slice();
    w.st.band.path = [];
    w.st.band.cooldown = 0;
    const events = walk(w);
    expect(w.st.pause === null || !w.st.escort).toBe(true);
    expect(kinds(events)).toContain("escorthome");
  });
});

describe("walking with the wagon", () => {
  test("the party is not the player's to move", () => {
    const { st, grid, c, town } = under();
    for (const r of [L.travelTo(st, grid, town.x, town.y), L.campParty(st, 8), L.lodge(st), L.bathe(st), L.dropContract(st, c.id)] as any[]) expect(r).toEqual({ ok: false, error: "escorting" });
    expect(L.startEscort(st, grid, c.id)).toEqual({ ok: false, error: "escorting" } as any);
    expect(L.crossInto(st, grid, { start: "a", provinces: [{ id: "a", neighbours: ["b"] }, { id: "b" }] } as any, "b", () => null)).toHaveProperty("error");
  });
  test("the wagon is where the party is, at the caravan's pace", () => {
    const w = under();
    const t0 = w.st.clock.t;
    L.advance(w.st, w.grid, 60);
    const m: any = (L.travellers(w.st, w.grid) as any[]).filter((x) => x.id === w.st.escort.id);
    expect(m.length).toBe(1);
    expect(m[0].escorted).toBe(true);
    expect(Math.max(Math.abs(m[0].at[0] - w.st.party.at[0]), Math.abs(m[0].at[1] - w.st.party.at[1]))).toBeLessThanOrEqual(1.6);
    expect(L.robBlock(w.st, w.grid, m[0])).toBe("no_one");
    walk(w);
    // the whole way takes the promised minutes and the nights between
    const took = w.st.clock.t - t0, nights = Math.floor((t0 + took) / 1440) - Math.floor(t0 / 1440);
    expect(Math.abs(took - nights * (1440 - L.RULES.traffic.day) - w.out.minutes)).toBeLessThanOrEqual(70);
  });
  test("the caravan halts from 21:00 to 06:00, feeds its guards and does not stop the clock in the morning", () => {
    const w = under();
    w.st.clock.t = Math.floor(w.st.clock.t / 1440) * 1440 + 890;
    w.st.party.rations = 0;
    const at0 = (L.advance(w.st, w.grid, 30) as any).events;
    expect(kinds(at0)).toContain("escortnight");
    expect(w.st.party.rest).toMatchObject({ kind: "camp" });
    const at = w.st.party.at.slice();
    const night: any = L.advance(w.st, w.grid, 300);
    expect(w.st.party.at).toEqual(at);
    expect(w.st.pause).toBeNull();
    const dawn: any[] = [night];
    for (let i = 0; i < 6 && w.st.party.rest; i++) dawn.push(L.advance(w.st, w.grid, 60, { stopWhenRestEnds: true } as any));
    expect(dawn.some((d) => d.restEnded)).toBe(false);
    expect(dawn.flatMap((d) => kinds(d.events))).not.toContain("woke");
    expect(w.st.party.hungry).toBe(false);
    expect(w.st.party.rest).toBeNull();
    L.advance(w.st, w.grid, 300);
    expect(!w.st.escort || !same(w.st.party.at, at)).toBe(true);
  });
  test("a party that gets up at night waits for the wagon and is not put to bed again", () => {
    const w = under();
    w.st.clock.t = Math.floor(w.st.clock.t / 1440) * 1440 + 900;
    L.advance(w.st, w.grid, 30);
    L.wakeParty(w.st);
    const at = w.st.party.at.slice();
    L.advance(w.st, w.grid, 120);
    expect(w.st.party.rest).toBeNull();
    expect(w.st.party.at).toEqual(at);
  });
  test("the spent ride in the wagon: the way never collapses the party", () => {
    const w = under();
    w.st.party.stamina = 1;
    walk(w, 600);
    expect(w.st.party.stamina).toBeGreaterThan(-5);
    expect(w.st.party.collapsed).toBeFalsy();
  });
  test("a deadline that passes on the way does not end the job", () => {
    const w = under();
    w.c.due = w.st.clock.t + 10;
    const events = walk(w);
    expect(kinds(events)).toContain("escorthome");
    expect(kinds(events)).not.toContain("expired");
  });
});

describe("the end of the way", () => {
  test("a guild contract is done and paid on the spot", () => {
    const w = under();
    const purse = w.st.party.purse, xp = w.st.party.xp;
    const events = walk(w);
    expect(kinds(events)).toEqual(expect.arrayContaining(["escorthome", "done", "contractpay"]));
    expect(w.st.escort).toBeNull();
    expect(same(w.st.party.at, [w.to.x, w.to.y])).toBe(true);
    expect(w.st.party.purse).toBeGreaterThan(purse);
    expect(w.st.party.xp).toBeGreaterThan(xp);
    expect(w.st.guild.board.some((c: any) => c.id === w.c.id)).toBe(false);
    expect(w.st.standing.g[w.to.id]).toBeGreaterThan(0);
    expect(w.st.party.path).toEqual([]);
  });
  test("a caravan met on the road pays its own coins", () => {
    const { st, grid, m, o } = met();
    L.startEscort(st, grid, m.id);
    st.escort.spots = [];
    const out0 = st.ledger;
    expect(out0).toBeDefined();
    const events = walk({ st, grid });
    const home = events.find((e) => e.k === "escorthome");
    expect(home).toMatchObject({ a: o.to, n: o.reward });
    for (const lang of ["en", "uk"]) expect(L.eventText(st, home, lang)).toContain(String(o.reward));
  });
  test("leaving costs the job and the good word of both ends", () => {
    const w = under();
    L.advance(w.st, w.grid, 60);
    const out: any = L.leaveEscort(w.st);
    expect(kinds(out.events)).toEqual(["escortleft"]);
    expect(w.st.escort).toBeNull();
    expect(w.st.guild.board).toEqual([]);
    expect(w.st.standing.g[w.to.id]).toBeLessThan(0);
    expect(w.st.standing.g[w.town.id]).toBeLessThan(0);
    expect(w.st.lost?.[w.c.road]).toBeUndefined();
    expect((L.travelTo(w.st, w.grid, w.town.x, w.town.y) as any).ok).toBe(true);
    expect(L.leaveEscort(w.st)).toEqual({ ok: false, error: "no_escort" } as any);
  });
  test("every line of the log and the memory reads in both languages", () => {
    const w = under();
    const at = { a: w.to.id, t: 0 };
    for (const k of ["escortgo", "escortnight", "escortheld", "escorthome", "escortlost", "escortleft"]) for (const lang of ["en", "uk"]) {
      const line = L.eventText(w.st, { ...at, k } as any, lang);
      expect(line.length).toBeGreaterThan(10);
      expect(line).not.toMatch(/undefined|\+/);
    }
    for (const k of ["escorthome", "escortlost", "escortleft"]) expect((Mem as any).deedOf(w.st, null, { ...at, k })).toMatchObject({ place: w.to.id });
  });
});

describe("the snapshot and the voice", () => {
  test("a page's escort comes back as it was, and nonsense does not", () => {
    const w = under([2, 4]);
    L.advance(w.st, w.grid, 60);
    expect((L.mergeSnapshot(w.st, clone(w.st), w.grid) as any).escort).toEqual(w.st.escort);
    const old = clone(w.st);
    delete old.escort; // a page from before escorts sends none
    expect((L.mergeSnapshot(w.st, old, w.grid) as any).escort).toEqual(w.st.escort);
    const forged = (change: any) => { const raw = clone(w.st); Object.assign(raw.escort, change); return (L.mergeSnapshot(w.st, raw, w.grid) as any).escort; };
    expect(forged({ id: "pt0" })).toBeNull();
    expect(forged({ to: "nowhere" })).toBeNull();
    expect(forged({ contract: "c1" })).toBeNull();
    expect(forged({ reward: 1e9 }).reward).toBe(500);
    expect(forged({ spots: Array.from({ length: 50 }, () => w.way[1]) }).spots.length).toBe(4);
  });
  test("the way goes on after a reload", () => {
    const w = under();
    L.advance(w.st, w.grid, 120);
    const st = L.mergeSnapshot(w.st, clone(w.st), w.grid);
    expect(kinds(walk({ st, grid: w.grid }))).toContain("escorthome");
  });
  test("over the routes: set out, leave, and the model hears of the wagon when beasts fall on it", () => {
    const w = under([2], "escort-route");
    const files = new Map<string, string>([["saves/w1/state.json", JSON.stringify(w.st)], ["saves/w1/grid.json", JSON.stringify(w.grid)]]);
    const asked: any[] = [];
    const host: any = {
      fs: { read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; }, write: (p: string, v: string) => void files.set(p, v), remove: (p: string) => void files.delete(p) },
      llm: { results: {}, request: (_: string, req: any) => void asked.push(req) },
    };
    const post = (path: string, body: any): any => { const req: any = { method: "POST", path, body, query: {} }; return L.handleRoute(req, host) ?? V.handleRoute(req, host); };
    const saved = () => JSON.parse(files.get("saves/w1/state.json")!);
    expect(post("/land/saves/w1/escort", { id: w.c.id }).status).toBe(409); // already on the way
    walk(w);
    w.st.pause = { ...w.st.pause, kind: "beasts", family: "wolves" };
    files.set("saves/w1/state.json", JSON.stringify(w.st));
    post("/voice/w1/encounter", {});
    const words = JSON.stringify(asked.at(-1)?.messages);
    expect(words).toContain(`guarding a merchant's caravan bound for ${w.to.name}`);
    expect(words).toContain("The beasts go for the caravan.");
    expect(words).not.toContain("spots");
    const quiet = clone(w.st);
    quiet.pause = null;
    files.set("saves/w1/state.json", JSON.stringify(quiet));
    expect(post("/land/saves/w1/escort", { leave: true }).status).toBe(200);
    expect(saved().escort).toBeNull();
    const again = hired("escort-route");
    files.set("saves/w1/state.json", JSON.stringify(again.st));
    files.set("saves/w1/grid.json", JSON.stringify(again.grid));
    expect(post("/land/saves/w1/escort", { id: again.c.id }).status).toBe(200);
    expect(saved().escort).toMatchObject({ contract: again.c.id });
  });
});
