// A world of many provinces, phase 2: crossing a border into a neighbour, which code draws from its record on
// the first visit and keeps; the province left waits in its own file. Ids never clash between provinces.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import * as D from "../plugins/dm/plugin.js";
import * as M from "../plugins/memory/plugin.js";

function fakeHost() {
  const files = new Map<string, string>();
  return {
    files,
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
      list: (p: string) => [...files.keys()].filter((k) => k.startsWith(`${p}/`)).map((k) => k.slice(p.length + 1).split("/")[0]),
      exists: (p: string) => [...files.keys()].some((k) => k === p || k.startsWith(`${p}/`)),
    },
    llm: { results: {} as any, request(key: string, req: any) { this.pending = { key, req }; }, pending: null as any },
  };
}
function call(host: any, method: string, path: string, body?: any) {
  const req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host) ?? D.handleRoute(req, host) ?? M.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    host.llm.results = { [host.llm.pending.key]: { text: "", model: "error", error: "no model" } };
  }
  throw new Error("the route kept asking");
}
const read = (host: any, p: string) => JSON.parse(host.files.get(p));
const write = (host: any, p: string, v: any) => host.files.set(p, JSON.stringify(v));
/** Puts the saved party on the crossing toward `to`, as if it had walked there. */
function standAt(host: any, to: string) {
  const st = read(host, "saves/w1/state.json");
  const e = st.province.exits.find((x: any) => x.to === to);
  st.party.at = [e.x, e.y];
  write(host, "saves/w1/state.json", st);
}

describe("the borders of a province", () => {
  const world = L.makeWorld("borders", { provinces: 12 }, "en");
  const d = L.drawSpecOf(world, world.start, null)!;
  const w = L.newWorld({ seed: "borders", province: d.province, races: d.races, seat: d.seat, capital: d.capital });
  const exits = L.provinceExits(world, world.start, w.grid, w.state.places);
  test("one crossing per neighbour, on the edge, passable, reachable from the town and apart", () => {
    const rec = L.provinceOf(world, world.start)!;
    expect(exits.length).toBe(rec.neighbours.length);
    const town = w.state.places.find((p: any) => p.kind === "town");
    for (const e of exits) {
      expect(rec.neighbours).toContain(e.to);
      expect(e.x <= 1 || e.y <= 1 || e.x >= w.grid.w - 2 || e.y >= w.grid.h - 2).toBe(true);
      expect(L.passable(w.grid, e.x, e.y)).toBe(true);
      expect(L.findPath(w.grid, [town.x, town.y], [e.x, e.y], null, null)).not.toBeNull();
      expect(["road", "ford", "pass"]).toContain(e.kind);
      for (const o of exits) if (o !== e) expect(Math.max(Math.abs(o.x - e.x), Math.abs(o.y - e.y))).toBeGreaterThanOrEqual(4);
    }
    expect(L.provinceExits(world, world.start, w.grid, w.state.places)).toEqual(exits); // pure
  });
  test("a neighbour to the east has its crossing on the east side", () => {
    const rec = L.provinceOf(world, world.start)!;
    for (const e of exits) {
      const nb = L.provinceOf(world, e.to)!;
      const dx = nb.x - rec.x;
      const dy = nb.y - rec.y;
      if (Math.abs(dx) > 2 * Math.abs(dy)) expect(dx > 0 ? e.x > w.grid.w / 2 : e.x < w.grid.w / 2).toBe(true);
    }
  });
});

describe("ids across provinces", () => {
  test("the start keeps bare ids, another province draws from its own range", () => {
    const world = L.makeWorld("ids", { provinces: 12 }, "en");
    expect(L.idBaseOf(world, world.start)).toBe(0);
    const other = world.provinces.find((p: any) => p.id !== world.start)!;
    const i = world.provinces.indexOf(other);
    expect(L.idBaseOf(world, other.id)).toBe((i + 1) * 1000);
  });
  test("a drawn province goes on from the world's counters and seats its record's lord", () => {
    const world = L.makeWorld("ids", { provinces: 12 }, "en");
    const d = L.drawSpecOf(world, world.start, null)!;
    const st = L.newWorld({ seed: "ids", province: d.province, races: d.races, seat: d.seat, capital: d.capital }).state;
    const to = L.provinceOf(world, world.start)!.neighbours[0];
    const r = L.drawProvince(world, to, st)!;
    const base = L.idBaseOf(world, to);
    expect(r.part.places.every((p: any) => Number(p.id.slice(1)) > base && Number(p.id.slice(1)) < base + 1000)).toBe(true);
    expect(r.part.people.every((p: any) => Number(p.id.slice(1)) > base)).toBe(true);
    const mine = new Set([...st.lairs.map((x: any) => x.id), ...st.dm.facts.map((x: any) => x.id)]);
    for (const x of [...r.part.lairs, ...r.part.dm.facts]) expect(mine.has(x.id)).toBe(false);
    expect(r.part.dm.seq).toBeGreaterThan(st.dm.seq);
    const lord = L.figureOf(world, L.provinceOf(world, to)!.lord)!;
    expect(r.part.people.some((p: any) => p.role === "lord" && p.name === lord.name)).toBe(true);
    expect(L.provinceOf(world, to)!.drawn).toBeTruthy();
    expect(r.part.province.exits.some((e: any) => e.to === world.start)).toBe(true);
  });
  test("a traveller's id stays inside the province's range and never takes one already used", () => {
    const st: any = { province: { base: 3000 }, people: [{ id: "n3001" }, { id: "n3003" }] };
    expect(L.freePersonId(st)).toBe("n3004");
    expect(L.freePersonId({ province: {}, people: [{ id: "n1" }] })).toBe("n2");
  });
});

describe("crossing a border through the routes", () => {
  const host = fakeHost();
  const made = call(host, "POST", "/land/saves", { id: "w1", seed: "cross", lang: "en", world: { provinces: 12 } });
  const world0 = made.json.world;
  const start = world0.start;
  const to = L.provinceOf(world0, start)!.neighbours[0];
  test("the new world has its crossings and knows its start", () => {
    expect(made.status).toBe(201);
    expect(made.json.state.province.exits.length).toBeGreaterThan(0);
    expect(made.json.state.province.world.start).toBe(start);
  });
  test("a crossing away from the border, to a stranger or with no world is refused", () => {
    expect(call(host, "POST", "/land/saves/w1/cross", { to }).status).toBe(409);
    const far = world0.provinces.find((p: any) => p.id !== start && !L.provinceOf(world0, start)!.neighbours.includes(p.id));
    if (far) expect(call(host, "POST", "/land/saves/w1/cross", { to: far.id }).status).toBe(404);
    expect(call(host, "POST", "/land/saves/w1/cross", { to: "../x" }).status).toBe(404);
  });
  test("the party crosses: the next province is drawn, the one left is kept in its own file", () => {
    const before = read(host, "saves/w1/state.json");
    // something the party did in the start province, which must come back with it
    before.places[1].found = true;
    before.party.leads = [before.places[2].id];
    write(host, "saves/w1/state.json", before);
    standAt(host, to);
    const r = call(host, "POST", "/land/saves/w1/cross", { to });
    expect(r.status).toBe(200);
    const st = r.json.state;
    expect(st.province.id).toBe(to);
    expect(st.places[0].id).toBe(`p${L.idBaseOf(world0, to) + 1}`);
    expect(st.party.leads).toEqual([]);
    expect(st.party.purse).toBe(before.party.purse); // the party's own things travel
    expect(st.clock.t).toBe(before.clock.t);
    const back = st.province.exits.find((e: any) => e.to === start);
    expect(st.party.at).toEqual([back.x, back.y]);
    expect(host.files.has(`saves/w1/provinces/${start}/state.json`)).toBe(true);
    expect(host.files.has(`saves/w1/provinces/${start}/grid.json`)).toBe(true);
    expect(read(host, "saves/w1/world.json").provinces.find((p: any) => p.id === to).drawn).toBeTruthy();
    expect(read(host, "saves/w1/grid.json")).toEqual(r.json.grid);
  });
  test("the page's next snapshot merges into the new province", () => {
    const st = read(host, "saves/w1/state.json");
    st.clock.t += 60;
    const r = call(host, "PUT", "/land/saves/w1/state", { state: st });
    expect(r.status).toBe(200);
    expect(read(host, "saves/w1/state.json").province.id).toBe(to);
  });
  test("the voice, the DM and the memory work in the province crossed into", () => {
    const st = read(host, "saves/w1/state.json");
    const n = st.people[0].id;
    expect(call(host, "POST", `/voice/w1/card`, { person: n, plain: true }).status).toBe(200);
    expect(call(host, "POST", "/dm/w1/chronicle", { plain: true }).status).toBe(200);
    expect(call(host, "POST", "/memory/w1/sync", {}).status).toBe(200);
  });
  test("crossing back loads the kept province as it was left", () => {
    standAt(host, start);
    const r = call(host, "POST", "/land/saves/w1/cross", { to: start });
    expect(r.status).toBe(200);
    const st = r.json.state;
    expect(st.province.id).toBe(start);
    expect(st.places[0].id).toBe("p1");
    expect(st.places[1].found).toBe(true);
    expect(st.party.leads.length).toBe(1);
    const e = st.province.exits.find((x: any) => x.to === to);
    expect(st.party.at).toEqual([e.x, e.y]);
    // and over again: the second visit loads, it does not draw anew
    const people = read(host, `saves/w1/provinces/${to}/state.json`).part.people.map((p: any) => p.name);
    standAt(host, to);
    const again = call(host, "POST", "/land/saves/w1/cross", { to });
    expect(again.json.state.people.map((p: any) => p.name)).toEqual(people);
  });
  test("deleting the world removes its provinces", () => {
    call(host, "DELETE", "/land/saves/w1");
    expect([...host.files.keys()].some((k) => k.startsWith("saves/w1/"))).toBe(false);
  });
});

describe("fame across provinces", () => {
  const world = L.makeWorld("fame", { provinces: 24 }, "en");
  const d = L.drawSpecOf(world, world.start, null)!;
  const base = () => {
    const st: any = L.newWorld({ seed: "fame", province: d.province, races: d.races, seat: d.seat, capital: d.capital }).state;
    st.province.exits = L.provinceExits(world, world.start, L.newWorld({ seed: "fame", province: d.province, races: d.races, seat: d.seat, capital: d.capital }).grid, st.places);
    st.standing.f.guild = 60;
    st.standing.f.band = -60;
    return st;
  };
  test("the standing left behind counts at a share that falls steeply with each step", () => {
    const st = base();
    const steps = L.provinceSteps(world, world.start);
    const to = L.provinceOf(world, world.start)!.neighbours[0];
    const away = L.fameAwayAfter(st, world, world.start, to);
    expect(away).toEqual([{ pid: world.start, abs: 120, rep: 60, share: L.RULES.fame.away[0] }]);
    // two steps away it is weaker, far away it is gone
    const two = Object.keys(steps).find((k) => steps[k] === 2)!;
    const far = Object.keys(steps).find((k) => steps[k] > L.RULES.fame.away.length);
    expect(L.fameAwayAfter(st, world, world.start, two)[0].share).toBe(L.RULES.fame.away[1]);
    if (far) expect(L.fameAwayAfter(st, world, world.start, far)[0].share).toBe(0);
  });
  test("fame and repute after a crossing read the share, and crossing back brings the whole standing home", () => {
    const st = base();
    const before = L.famePoints(st);
    const grid = L.newWorld({ seed: "fame", province: d.province, races: d.races, seat: d.seat, capital: d.capital }).grid;
    const ex = st.province.exits[0];
    st.party.at = [ex.x, ex.y];
    const store: any = {};
    const r: any = L.crossInto(st, grid, world, ex.to, (pid: string) => store[pid] || null);
    store[r.from] = { grid: r.outGrid, part: r.out.part, party: r.out.party };
    const after = L.famePoints(st);
    expect(after).toBeLessThan(before);
    expect(after).toBeGreaterThanOrEqual(Math.floor(before * L.RULES.fame.away[0]));
    expect(L.fameRepute(st)).toBe(Math.round(60 * L.RULES.fame.away[0]));
    const back = st.province.exits.find((e: any) => e.to === world.start);
    st.party.at = [back.x, back.y];
    const r2: any = L.crossInto(st, r.grid, world, world.start, (pid: string) => store[pid] || null);
    expect(r2.error).toBeUndefined();
    expect(L.famePoints(st)).toBe(before); // the neighbour's standing was nothing, the home one is whole again
    expect(st.fameAway).toBeUndefined();
  });
});

describe("a world of many provinces from before phase 2", () => {
  test("its province gets its crossings when it is opened", () => {
    const host = fakeHost();
    call(host, "POST", "/land/saves", { id: "w1", seed: "old", lang: "en", world: { provinces: 8 } });
    const st = read(host, "saves/w1/state.json");
    delete st.province.exits;
    delete st.province.world.start;
    write(host, "saves/w1/state.json", st);
    const r = call(host, "GET", "/land/saves/w1");
    expect(r.json.state.province.exits.length).toBeGreaterThan(0);
    expect(read(host, "saves/w1/state.json").province.exits.length).toBeGreaterThan(0);
  });
  test("a world of one province has no crossings", () => {
    const host = fakeHost();
    const r = call(host, "POST", "/land/saves", { id: "w1", seed: "one", lang: "en" });
    expect(r.json.state.province.exits).toBeUndefined();
    expect(call(host, "POST", "/land/saves/w1/cross", { to: "v02" }).status).toBe(404);
  });
});

// A townsman who joined the party (`t<n>`, kept in `st.folk`) stayed behind in the state of the province left.
describe("a townsman companion over a border", () => {
  const start = () => {
    const host = fakeHost();
    const made = call(host, "POST", "/land/saves", { id: "w1", seed: "cross-mate", lang: "en", world: { provinces: 12 } });
    const from = made.json.world.start;
    const to = L.provinceOf(made.json.world, from)!.neighbours[0];
    const st = read(host, "saves/w1/state.json");
    const town = st.places.find((p: any) => p.kind === "town");
    st.party.at = [town.x, town.y];
    const mate = (L.meetFolk(st, town.id, "square:1", "man") as any).id;
    const stays = (L.meetFolk(st, town.id, "square:2", "man") as any).id;
    const p = L.personById(st, mate);
    p.folk.helps = 3;
    p.fighter.wants = true;
    p.bond.trust = p.bond.warmth = 90;
    st.party.mates = [];
    write(host, "saves/w1/state.json", st);
    const joined: any = L.askJoin(st, mate);
    expect(joined).toMatchObject({ ok: true, joined: true });
    write(host, "saves/w1/state.json", st);
    const cross = (pid: string) => {
      standAt(host, pid);
      const s = read(host, "saves/w1/state.json");
      s.pause = null;
      write(host, "saves/w1/state.json", s);
      const r = call(host, "POST", "/land/saves/w1/cross", { to: pid });
      expect(r.status).toBe(200);
      return r.json.state;
    };
    return { host, from, to, mate, stays, cross };
  };
  test("they come along, survive a save there, and are in one place only", () => {
    const { host, from, to, mate, stays, cross } = start();
    const st = cross(to);
    expect(L.personById(st, mate)).toMatchObject({ id: mate });
    expect(L.personById(st, stays)).toBeNull();
    expect(read(host, `saves/w1/provinces/${from}/state.json`).part.folk.map((p: any) => p.id)).toEqual([stays]);
    expect(L.companionsOf(st).length).toBe(1);
    // the page saves its snapshot in the new province: the cleaner keeps a home it does not know
    expect(call(host, "PUT", "/land/saves/w1/state", { state: st }).status).toBe(200);
    const saved = read(host, "saves/w1/state.json");
    expect(L.personById(saved, mate)?.folk.home).toBe(L.personById(st, mate).folk.home);
    const back = cross(from);
    expect(back.folk.map((p: any) => p.id).sort()).toEqual([mate, stays].sort());
    expect(read(host, `saves/w1/provinces/${to}/state.json`).part.folk.some((p: any) => p.id === mate)).toBe(false);
  });
  test("one the party parted with abroad is home again when it comes back", () => {
    const { host, from, to, mate, cross } = start();
    const st = cross(to);
    st.party.mates[0].terms = "hired";
    expect(L.partWays(st, st.party.mates[0].who).ok).toBe(true);
    write(host, "saves/w1/state.json", st);
    const back = cross(from);
    expect(back.party.mates).toEqual([]);
    const p = L.personById(back, mate);
    expect(L.placeById(back, p.place)?.kind).toBe("town");
  });
});

test("the start band's written name is not given to another province's band", () => {
  const st = L.newWorld({ seed: "band-words" }).state;
  const words = { band: { name: "Qwertlings" } };
  const has = () => [...V.knownNames(st, words)].some((x: any) => /qwertling/i.test(String(x)));
  expect(has()).toBe(true);
  st.province = { ...st.province, id: "v05", world: { start: "v01" } };
  expect(has()).toBe(false);
});
