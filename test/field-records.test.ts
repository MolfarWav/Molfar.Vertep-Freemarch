// The field book's own records: an entry stays when the world lets go of the thing,
// lairs and rumours open entries, a wrong rumour is found out, the player's notes are kept, and a page's snapshot can
// neither forget nor inflate any of it.
import { beforeEach, describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { bookEntries, bookUnseen, groupCards, isUnseen, noteOf, personCards, placeCards, seedSeen, seenLevels } from "../src/game/field-book";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function world(seed = "fr", opts: any = {}) {
  const { state, grid } = L.newWorld({ seed, lang: "en", ...opts });
  state.band.cooldown = 1e8;
  return { st: state as any, grid };
}
const person = (st: any, id: string) => personCards(st).find((c) => c.id === id)!;
const group = (st: any, id: string) => groupCards(st).find((c) => c.id === id)!;
const place = (st: any, id: string) => placeCards(st).find((c) => c.id === id)!;
const hows = (e: any) => e.opened.map((o: any) => o.how);
const settle = (st: any) => st.places.find((p: any) => p.kind === "village" && p.found);
// a full list of townsfolk, the first met being the one the world will forget
function crowd(st: any, home: any) {
  st.party.at = [home.x, home.y];
  const first = (L.meetFolk(st, home.id, "sheet:0", "smith") as any).id;
  for (let i = 0; i < L.KNOWN_TALKS; i++) L.greet(st, first);
  const born = clone(L.personById(st, first));
  let i = 1;
  while (st.folk.length < L.RULES.folk.max) L.meetFolk(st, home.id, `sheet:${i++}`, "farmer");
  return { first, born, next: () => L.meetFolk(st, home.id, `sheet:${i++}`, "farmer") };
}

describe("the book keeps its own records", () => {
  test("a townsman the full list forgets stays in the book as last known", () => {
    const { st } = world("fr-folk");
    const home = settle(st);
    const { first, born, next } = crowd(st, home);
    const before = person(st, first);
    expect(before.away).toBeNull();
    next();
    expect(L.personById(st, first)).toBeNull();
    const c = person(st, first);
    expect(c).toMatchObject({ level: 2, name: born.name, role: "townsfolk", trade: "smith", place: home.id, talks: L.KNOWN_TALKS, traits: born.traits, tier: before.tier });
    expect(c.away).toMatchObject({ how: "lost" });
    expect(hows(c)).toEqual(["met", "talked", "known"]);
    expect(c.face!.person.sex).toBe(born.sex);
    // and in the place they lived in, once the party has been there
    st.party.visited = [home.id];
    expect(place(st, home.id).people).toContain(first);
  });

  test("a band dealt with stays open after its number drifts to 0 and its lines leave the log", () => {
    const { st } = world("fr-band");
    expect(group(st, "band")).toBeUndefined();
    L.standingFromEvent(st, { t: st.clock.t, k: "paid", a: "band" });
    expect(group(st, "band").level).toBe(1);
    st.log = [];
    for (let i = 0; i < 400; i++) { st.clock.t += 1440; L.driftStanding(st); }
    expect(st.standing.f.band).toBeUndefined();
    const c = group(st, "band");
    expect(c).toMatchObject({ level: 1, mood: 0 });
    expect(hows(c)).toContain("dealt");
  });

  test("those who walked with a fallen hero, and fighters the guild's list drops, stay in the book", () => {
    const { st, grid } = world("fr-fallen");
    const mates = st.party.mates.map((m: any) => m.id);
    st.dead = { t: st.clock.t, by: "band", at: null };
    L.restartParty(st, grid);
    for (const id of mates) expect(person(st, id)).toMatchObject({ level: 2, mate: false, away: { how: "lost" } });
    const { st: s2 } = world("fr-hall");
    s2.fighters = s2.fighters.filter((p: any) => s2.party.mates.some((m: any) => m.id === p.id));
    const old: string[] = [];
    for (let i = 0; i < L.RULES.mates.knownMax + 2; i++) {
      const f = { ...clone(s2.fighters[0]), id: `m${900 + i}`, met: true };
      s2.fighters.push(f);
      old.push(f.id);
    }
    L.syncField(s2);
    L.refreshFighters(s2);
    expect(L.personById(s2, old[0])).toBeNull();
    expect(person(s2, old[0])).toMatchObject({ level: 0, away: { how: "lost" } });
  });

  test("a save from before the record gets one, with no day where none is known", () => {
    const { st, grid } = world("fr-old");
    const lord = st.people.find((p: any) => p.role === "lord");
    lord.met = true;
    delete st.field;
    const files = new Map<string, string>([["saves/w1/state.json", JSON.stringify(st)], ["saves/w1/grid.json", JSON.stringify(grid)]]);
    const host: any = { fs: { read: (p: string) => { if (!files.has(p)) throw new Error(p); return files.get(p); }, write: (p: string, v: string) => files.set(p, v), remove: () => undefined } };
    const got = (L.handleRoute({ method: "GET", path: "/land/saves/w1" }, host) as any).json.state;
    expect(got.field.people[lord.id].opened).toEqual([{ t: null, how: "met" }]);
    expect(got.field.groups[lord.id].opened.map((o: any) => o.how)).toContain("leader");
    for (const p of st.places.filter((x: any) => x.found)) expect(got.field.places[p.id]).toBeDefined();
  });

  test("across a border the book goes with the party, and coming back finds the people as they are now", () => {
    const world0 = L.makeWorld("fr-cross", { size: "small" }, "en");
    const spec = L.drawSpecOf(world0, world0.start, null) as any;
    const { state, grid } = L.newWorld({ seed: "fr-cross", lang: "en", province: spec.province, races: spec.races, seat: spec.seat, capital: spec.capital });
    const st: any = state;
    L.noteDrawn(world0, world0.start, st);
    L.ensureExits(st, grid, world0);
    const lord = st.people.find((p: any) => p.role === "lord");
    lord.met = true;
    L.greet(st, lord.id);
    const home = settle(st);
    const mates = st.party.mates.map((m: any) => m.id);
    const bandWas = st.band.name;
    L.standingFromEvent(st, { t: 1, k: "paid", a: "band" });
    st.log.push({ t: 1, k: "paid", a: "band" });
    L.standingFromEvent(st, { t: 1, k: "rank" });
    const exit = st.province.exits[0];
    st.party.at = [exit.x, exit.y];
    const kept: any = {};
    const r: any = L.crossInto(st, grid, world0, exit.to, () => null);
    expect(r.error).toBeUndefined();
    kept[r.from] = { grid: r.outGrid, part: r.out.part, party: r.out.party, t: r.out.t };
    expect(L.personById(st, lord.id)).toBeNull();
    expect(person(st, lord.id)).toMatchObject({ level: 1, name: lord.name, role: "lord", away: { how: "far", pv: r.from } });
    expect(place(st, home.id)).toMatchObject({ name: home.name, away: { how: "far" } });
    expect(group(st, lord.id)).toMatchObject({ kind: "lord", leader: lord.id, leaderName: lord.name });
    // the start's raiders are not this province's
    expect(group(st, "band")).toMatchObject({ name: bandWas, away: { how: "far" }, level: 1 });
    expect(L.bookKey(st, "band")).toBe(`band.${exit.to}`);
    // the log came along, and its lines about the old band open nothing of the new one
    expect(group(st, `band.${exit.to}`)).toBeUndefined();
    // the old hall is one entry, the hall here another
    expect(group(st, "guild")).toMatchObject({ kind: "guild", away: { how: "far" }, level: 1 });
    expect(group(st, `guild.${exit.to}`)).toMatchObject({ away: null, level: 0 });
    for (const id of mates) expect(person(st, id).away).toBeNull(); // companions walk along
    // and back
    const back = st.province.exits.find((e: any) => e.to === r.from);
    st.party.at = [back.x, back.y];
    st.pause = null;
    const r2: any = L.crossInto(st, r.grid, world0, r.from, (pid: string) => clone(kept[pid]) || null);
    expect(r2.error).toBeUndefined();
    expect(person(st, lord.id)).toMatchObject({ level: 1, away: null });
    expect(group(st, "band").away).toBeNull();
    expect(group(st, "guild").away).toBeNull();
    expect(new Set(personCards(st).map((c) => c.key)).size).toBe(personCards(st).length);
    expect(new Set(groupCards(st).map((c) => c.key)).size).toBe(groupCards(st).length);
    expect(new Set(placeCards(st).map((c) => c.key)).size).toBe(placeCards(st).length);
  });
});

describe("the book in a page's snapshot", () => {
  test("a snapshot cannot forget an entry, move its day or drop what was last known", () => {
    const { st, grid } = world("fr-snap");
    const { first, next } = crowd(st, settle(st));
    next();
    const none = clone(st);
    delete none.field;
    expect((L.mergeSnapshot(st, none, grid) as any).field).toEqual(st.field);
    const bare = clone(st);
    bare.field.people = {};
    bare.field.places = {};
    expect((L.mergeSnapshot(st, bare, grid) as any).field).toEqual(st.field);
    const moved = clone(st);
    moved.clock.t += 5000;
    moved.field.people[first].opened[0].t = 4000;
    moved.field.people[first].last.name = "Somebody else";
    const m = L.mergeSnapshot(st, moved, grid) as any;
    expect(m.field.people[first]).toEqual(st.field.people[first]);
  });

  test("a snapshot cannot open what the world does not show", () => {
    const { st, grid } = world("fr-inflate");
    const lord = st.people.find((p: any) => p.role === "lord");
    const hidden = st.places.find((p: any) => !p.found);
    const s = clone(st);
    s.field.people[lord.id] = { opened: [{ t: 0, how: "talked" }, { t: 0, how: "known" }] };
    s.field.people.n9999 = { opened: [{ t: 0, how: "met" }], last: { name: "Nobody" } };
    s.field.people.t77 = { opened: [{ t: 0, how: "met" }], last: { name: "Never met" } };
    s.field.places[hidden.id] = { opened: [{ t: 0, how: "visited" }] };
    s.field.groups = { ...s.field.groups, band: { opened: [{ t: 0, how: "dealt" }] } };
    for (const sec of ["people", "groups", "places"]) s.field[sec] = { ...s.field[sec], constructor: { opened: [{ t: 0, how: "met" }] } };
    s.field.people["__proto__x"] = { opened: [{ t: 0, how: "met" }] };
    const m = L.mergeSnapshot(st, s, grid) as any;
    for (const id of [lord.id, "n9999", "t77", "__proto__x"]) expect(m.field.people[id]).toBeUndefined();
    expect(m.field.places[hidden.id]).toBeUndefined();
    expect(m.field.groups?.band).toBeUndefined();
  });

  test("one met and forgotten between two saves is kept", () => {
    const { st, grid } = world("fr-between");
    const page = clone(st);
    const { first, next } = crowd(page, settle(page));
    next();
    const m = L.mergeSnapshot(st, page, grid) as any;
    expect(m.field.people[first]).toEqual(page.field.people[first]);
    expect(person(m, first).level).toBe(2);
  });

  test("what the page itself wrote comes through a save unchanged", () => {
    const { st, grid } = world("fr-round");
    const page = clone(st);
    L.advance(page, grid, 600);
    page.pause = null;
    L.setNote(page, "group:guild", "Ask about the pay.\nTwice.");
    const m = L.mergeSnapshot(st, page, grid) as any;
    expect(m.field).toEqual(page.field);
    expect(L.mergeSnapshot(m, clone(m), grid)).toEqual(m);
  });
});

describe("lairs", () => {
  test("a found lair is a place; who lives there shows once seen; a cleared one stays", () => {
    const { st, grid } = world("fr-lair");
    const l = st.lairs[0];
    expect(place(st, l.id)).toBeUndefined();
    l.found = true;
    L.syncField(st);
    expect(place(st, l.id)).toMatchObject({ kind: "lair", lair: "", level: 0, site: true });
    // the party walks up to it
    for (const x of st.lairs) if (x !== l) x.cd = 1e8;
    const from = [2, 3, 4].flatMap((d) => [[d, 0], [-d, 0], [0, d], [0, -d]]).map(([x, y]) => [l.x + x, l.y + y]).find(([x, y]) => x > 0 && y > 0 && x < grid.w && y < grid.h && L.findPath(grid, [x, y], [l.x, l.y], null, null)?.path?.length)!;
    st.party.at = from;
    L.travelTo(st, grid, l.x, l.y);
    for (let i = 0; i < 60 && !(st.pause && st.pause.lair === l.id); i++) { st.pause = null; st.prowlers = []; L.advance(st, grid, 30); }
    expect(st.pause?.lair).toBe(l.id);
    const foe = l.foe.kind === "robbers" ? "robbers" : l.foe.family;
    expect(place(st, l.id)).toMatchObject({ lair: foe, level: 1 });
    // beaten: off the map, and still in the book
    for (let i = 0; i < 30 && st.lairs.some((x: any) => x.id === l.id); i++) {
      st.party.hp = st.party.hpMax;
      st.pause = { kind: l.foe.kind, t: st.clock.t, strength: 1, terrain: ".", lair: l.id, ...(l.foe.kind === "beasts" ? { family: l.foe.family } : { size: 2 }) };
      L.resolve(st, grid, "fight");
    }
    expect(L.lairById(st, l.id)).toBeNull();
    expect(place(st, l.id)).toMatchObject({ lair: foe, cleared: true, gone: false, level: 1 });
  });

  test("a lair others took is there no more, and the book says so", () => {
    const { st } = world("fr-swept", { danger: 9 });
    for (const l of st.lairs) l.found = true;
    L.syncField(st);
    const was = st.lairs.map((l: any) => l.id);
    st.places.push({ ...st.places[0], id: "p900", kind: "castle", x: st.lairs[0].x, y: st.lairs[0].y });
    for (let i = 0; i < 300 && st.lairs.length === was.length; i++) { st.clock.t += 1440; L.sweepDay(st, []); }
    const gone = was.find((id: string) => !st.lairs.some((l: any) => l.id === id));
    expect(gone).toBeDefined();
    expect(place(st, gone)).toMatchObject({ kind: "lair", gone: true, cleared: false, lair: "" }); // nobody told who lived there
  });
});

describe("rumours as a source", () => {
  const fact = (st: any, over: any) => {
    st.dm.seq += 1;
    const f = { id: `d${st.dm.seq}`, t: st.clock.t, vis: "public", who: null, where: null, reach: {}, ...over };
    st.dm.facts.push(f);
    return f;
  };
  const far = 1e7;

  test("a lord named at a gate is heard of, with the day and the gate; meeting them opens the rest", () => {
    const { st, grid } = world("fr-heard");
    const at = settle(st);
    const lord = st.people.find((p: any) => p.role === "lord");
    const f = fact(st, { k: "hunt", who: lord.id, where: lord.place, reach: { [at.id]: { t: 0, u: far } } });
    expect(L.hearNews(st, at.id, [f.id, "d999"])).toBe(1);
    expect(L.hearNews(st, at.id, [f.id])).toBe(0); // told again: nothing new
    const c = person(st, lord.id);
    expect(c).toMatchObject({ level: -1, place: null, tier: null, traits: null });
    expect(c.opened).toEqual([{ t: st.clock.t, how: "heard", by: "rumour", at: at.id }]);
    expect(c.news).toHaveLength(1);
    expect(personCards(st).at(-1)!.id).toBe(lord.id); // after everyone met
    const m = L.mergeSnapshot(world("fr-heard").st, clone(st), grid) as any;
    expect(m.field.news).toEqual(st.field.news);
    expect(person(m, lord.id).level).toBe(-1);
    lord.met = true;
    L.greet(st, lord.id);
    expect(person(st, lord.id).level).toBe(1);
  });

  test("only what the words name is written: no lord behind a shortage, no place behind a muster, no name for the raiders", () => {
    const { st } = world("fr-unsaid");
    const at = settle(st);
    const lord = st.people.find((p: any) => p.role === "lord");
    const reach = { [at.id]: { t: 0, u: far } };
    const groups = groupCards(st).length;
    const a = fact(st, { k: "shortage", who: lord.id, where: at.id, good: "grain", reach });
    L.hearNews(st, at.id, [a.id]);
    expect(person(st, lord.id)).toBeUndefined();
    expect(groupCards(st)).toHaveLength(groups);
    expect(place(st, at.id).news).toHaveLength(1);
    const b = fact(st, { k: "muster", who: lord.id, where: lord.place, reach });
    L.hearNews(st, at.id, [b.id]);
    expect(st.field.news.at(-1)).toMatchObject({ who: lord.id, place: null });
    L.hearNews(st, at.id, [fact(st, { k: "swell", who: st.band.leader, reach }).id]);
    expect(group(st, "band")).toMatchObject({ level: 0, leader: null, mood: null });
    expect(person(st, st.band.leader)).toBeUndefined();
  });

  test("a rumour that names the wrong village stands until the party sees for itself", () => {
    const { st, grid } = world("fr-wrong");
    const [a, b] = st.places.filter((p: any) => p.kind === "village");
    a.found = b.found = true;
    const gate = st.places.find((p: any) => p.kind === "town");
    const f = fact(st, { k: "raid", who: st.band.leader, where: a.id, reach: { [gate.id]: { t: 0, u: far, w: b.id }, [b.id]: { t: 0, u: far, w: b.id } } });
    L.hearNews(st, gate.id, [f.id]);
    expect(place(st, b.id).news).toMatchObject([{ k: "raid", place: b.id, wrong: null }]);
    expect(JSON.stringify(placeCards(st))).not.toContain('"real"'); // the page is not told that it is wrong
    expect(place(st, a.id).news).toEqual([]);
    expect(L.hearNews(st, b.id, [f.id])).toBe(0); // nobody in b believes it of b
    // the party walks into b
    st.party.visited = [];
    st.party.at = [b.x - 1, b.y];
    const n = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].map(([x, y]) => [b.x + x, b.y + y]).find(([x, y]) => L.findPath(grid, [x, y], [b.x, b.y], null, null))!;
    st.party.at = n;
    st.party.dest = null;
    L.travelTo(st, grid, b.x, b.y);
    for (let i = 0; i < 30 && !st.party.visited.includes(b.id); i++) { L.advance(st, grid, 60); st.pause = null; }
    expect(st.party.visited).toContain(b.id);
    expect(place(st, b.id).news[0].wrong).toBeGreaterThan(0);
    // and a stale page cannot make it right again
    const stale = clone(st);
    delete stale.field.news[0].fixed;
    expect((L.mergeSnapshot(st, stale, grid) as any).field.news[0].fixed).toBe(st.field.news[0].fixed);
  });

  test("told right somewhere else, the wrong line is found out and the right one stands", () => {
    const { st } = world("fr-right");
    const [a, b, d] = st.places.filter((p: any) => p.kind === "village");
    const gate = st.places.find((p: any) => p.kind === "town");
    const f = fact(st, { k: "raid", who: st.band.leader, where: a.id, reach: { [gate.id]: { t: 0, u: far, w: b.id }, [d.id]: { t: 0, u: far } } });
    L.hearNews(st, gate.id, [f.id]);
    st.clock.t += 100;
    L.hearNews(st, d.id, [f.id]);
    expect(st.field.news.map((n: any) => [n.place, n.fixed ?? null])).toEqual([[b.id, st.clock.t], [a.id, null]]);
  });

  test("a place a traveller tells of keeps who told it", () => {
    const { st } = world("fr-told");
    const p = { ...clone(st.people[0]), id: "n900", role: "traveller", place: null, told: false, met: true };
    st.people.push(p);
    const r: any = L.topicEffect(st, p, "road");
    expect(place(st, r.found).opened).toEqual([{ t: st.clock.t, how: "heard", by: "talk", who: "n900" }, { t: st.clock.t, how: "found" }]);
  });
});

describe("the player's notes", () => {
  test("a note is kept, cut to its length, and taken away when emptied; a page without notes leaves them", () => {
    const { st, grid } = world("fr-note");
    expect(L.setNote(st, "person:n1", "  Owes me.\nAsk again.  ")).toBe(true);
    expect(L.setNote(st, "creature:wolf", "x".repeat(5000))).toBe(true);
    expect(L.setNote(st, "talk:n1", "no")).toBe(false);
    expect(noteOf(st, "person:n1")).toBe("Owes me.\nAsk again.");
    expect(noteOf(st, "wolf")).toHaveLength(L.BOOK_NOTE);
    const stale = clone(st);
    delete stale.field.notes;
    expect((L.mergeSnapshot(st, stale, grid) as any).field.notes).toEqual(st.field.notes);
    const page = clone(st);
    L.setNote(page, "person:n1", "");
    expect((L.mergeSnapshot(st, page, grid) as any).field.notes["person:n1"]).toBeUndefined();
  });
});

describe("the New marks", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  });
  test("what a world already holds is not news the first time; what comes after is", () => {
    const { st } = world("fr-marks");
    L.noteMeeting(st, { family: "wolves", strength: 3, t: 1, ground: "f", won: true });
    seedSeen("s1", bookEntries(st));
    // the creatures had their marks before the sections came
    expect(bookEntries(st).filter((e) => isUnseen(seenLevels("s1"), e.key, e.level)).map((e) => e.key)).toEqual(["wolf"]);
    const lord = st.people.find((p: any) => p.role === "lord");
    lord.met = true;
    seedSeen("s1", bookEntries(st));
    expect(isUnseen(seenLevels("s1"), `person:${lord.id}`, 0)).toBe(true);
    expect(bookUnseen(bookEntries(st), seenLevels("s1"))).toBe(true);
  });
  test("marks from before the lairs keep what was new, and take only the lairs in quietly", () => {
    const { st } = world("fr-marks2");
    st.lairs[0].found = true;
    const home = settle(st);
    store.set("km.book.seen", JSON.stringify({ s2: { "group:guild": 0 } }));
    seedSeen("s2", bookEntries(st));
    expect(isUnseen(seenLevels("s2"), `place:${st.lairs[0].id}`, 0)).toBe(false);
    expect(isUnseen(seenLevels("s2"), `place:${home.id}`, 0)).toBe(true);
  });
});
