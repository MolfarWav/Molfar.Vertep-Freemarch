// The field book's Creatures section: an entry opens on the first meeting, wins open more of it, the Bestiary
// skill makes that faster, a full entry hits harder on the board, and a page snapshot can neither forget nor inflate it.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as B from "../plugins/battle/plugin.js";
import { strings } from "../src/lib/strings";
import { BOOK_TEXT, KNOWN_TALKS, bookEntries, groupCards, personCards, placeCards } from "../src/game/field-book";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function world(seed = "fb") {
  const { state, grid } = L.newWorld({ seed, lang: "uk" });
  state.band.cooldown = 1e8;
  return { st: state as any, grid };
}
// a beasts pause at noon of the first day (the clock starts at 06:00)
const meet = (st: any, family: string, strength: number, count?: number, t = 6 * 60) => {
  st.pause = { kind: "beasts", t, strength, terrain: "f", family, ...(count ? { count } : {}) };
};

describe("the field book: creatures", () => {
  test("the pack in a fight is the battle's own: a small group is the many, a full pack brings its big one from 6", () => {
    expect(L.packIn("wolves", 8, 2)).toEqual([["wolf", 2]]);
    expect(L.packIn("wolves", 4)).toEqual([["wolf", 3]]);
    expect(L.packIn("wolves", 5)).toEqual([["wolf", 4]]);
    expect(L.packIn("wolves", 8)).toEqual([["wolf", 3], ["bear", 1]]);
    expect(L.packIn("dead", 8)).toEqual([["dead", 4]]);
    // the same as the battle builds
    const beasts = (strength: number) => B.createBattle({ seed: "s", ground: ".", foe: { kind: "beasts", strength, family: "goblins" }, party: {}, deploy: false }).units.filter((u: any) => u.side === "them").map((u: any) => u.beast);
    for (const s of [3, 5, 8]) {
      const want = L.packIn("goblins", s).flatMap(([id, n]: any) => Array(n).fill(id)).sort();
      expect(beasts(s).sort()).toEqual(want);
    }
  });

  test("a first meeting opens the entry even when the party flees; only wins count", () => {
    const { st, grid } = world();
    expect(L.bookLevel(st, "wolf")).toBe(-1);
    meet(st, "wolves", 3, 2);
    const out: any = L.resolve(st, grid, "flee");
    expect(out.ok).toBe(true);
    const e = st.field.creatures.wolf;
    expect(e.met).toBe(6 * 60);
    expect(e.fights).toBe(1);
    expect(L.bookLevel(st, "wolf")).toBe(0);
    expect(st.field.creatures.bear).toBeUndefined(); // a small group has no big one
    expect(e.ground).toEqual(["f"]);
    expect(e.day).toBe(1);
    expect(e.lo).toBe(2);
    expect(e.hi).toBe(2);
  });

  test("wins open the levels at the rank's thresholds; the big one opens only with a full pack", () => {
    const { st, grid } = world();
    const win = (strength: number, count?: number) => {
      meet(st, "wolves", strength, count);
      const out: any = L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
      expect(out.ok).toBe(true);
      return out.result.fight.book;
    };
    expect(L.bookNeeds("wolf", st.party.sheet)).toEqual([0, 2, 5, 10]); // rank F
    expect(L.bookNeeds("bear", st.party.sheet)).toEqual([0, 2, 5, 10]); // rank E
    expect(L.bookNeeds("golem", st.party.sheet)).toEqual([0, 2, 4, 7]); // rank C
    expect(win(3, 2)).toEqual([{ id: "wolf", level: "met" }]);
    expect(win(3, 2)).toEqual([{ id: "wolf", level: "known" }]);
    expect(st.field.creatures.bear).toBeUndefined();
    expect(win(8)).toEqual([{ id: "bear", level: "met" }]);
    expect(st.field.creatures.bear.lo).toBe(1);
    expect(st.field.creatures.wolf.hi).toBe(3);
    for (let i = 0; i < 6; i++) win(3);
    expect(L.bookLevel(st, "wolf")).toBe(2);
    win(3);
    expect(L.bookLevel(st, "wolf")).toBe(3);
    expect(L.bookFull(st)).toEqual(["wolf"]);
    expect(L.partyOf(st).known).toEqual(["wolf"]);
  });

  test("a lost or fled board fight opens the entry but counts no win", () => {
    const { st, grid } = world();
    meet(st, "goblins", 8);
    L.resolveBattle(st, grid, { band: "nobut", hero: 0.6, fled: true }, {});
    expect(st.field.creatures.goblin.wins).toBe(0);
    expect(st.field.creatures["goblin-chief"].fights).toBe(1);
    meet(st, "goblins", 8, 0, 17 * 60); // 23:00: the clock starts at 06:00
    L.resolveBattle(st, grid, { band: "full", hero: 1, fled: true }, {});
    expect(st.field.creatures.goblin.wins).toBe(0);
    expect(st.field.creatures.goblin.day).toBe(1);
    expect(st.field.creatures.goblin.night).toBe(1);
  });

  test("the Bestiary skill takes one win off each level per two ranks, never below one", () => {
    const { st } = world();
    st.party.sheet.skills.bestiary = { rank: 2, marks: 0 };
    expect(L.bookNeeds("wolf", st.party.sheet)).toEqual([0, 1, 4, 9]);
    st.party.sheet.skills.bestiary = { rank: 5, marks: 0 };
    expect(L.bookNeeds("wolf", st.party.sheet)).toEqual([0, 1, 3, 8]);
    st.party.sheet.skills.bestiary = { rank: 4, marks: 0 };
    expect(L.bookNeeds("mythic-big", st.party.sheet)).toEqual([0, 1, 2, 5]);
    expect(L.bookNeeds("no-such", st.party.sheet)).toEqual([0, 1, 3, 8]);
  });

  test("a quick fight counts as the board does", () => {
    const { st, grid } = world();
    let won = 0;
    for (let i = 0; i < 12; i++) {
      meet(st, "spiders", 4, 1, 6 * 60 + i);
      const out: any = L.resolve(st, grid, "fight");
      if (["yesbut", "full"].includes(out.result.fight.band)) won++;
      st.party.hp = st.party.hpMax;
      st.dead = null;
    }
    expect(st.field.creatures.spider.fights).toBe(12);
    expect(st.field.creatures.spider.wins).toBe(won);
  });

  test("a dungeon room writes its creatures, on the ground of a dungeon", () => {
    const { st, grid } = world("fb-d");
    const place = st.places.find((p: any) => p.kind === "dungeon");
    const out: any = L.resolveDungeonBattle(st, grid, place.id, { family: "orcs", strength: 8, boss: true }, { band: "full", hero: 1 });
    expect(out.ok).toBe(true);
    expect(out.fight.book.map((x: any) => x.id).sort()).toEqual(["orc", "orc-chief"]);
    expect(st.field.creatures.orc.ground).toEqual(["d"]);
    expect(st.field.creatures.orc.day + st.field.creatures.orc.night).toBe(0);
    L.resolveDungeonBattle(st, grid, place.id, { family: "orcs", strength: 8, count: 2 }, { band: "miss", hero: 0.5 });
    expect(st.field.creatures.orc.fights).toBe(2);
    expect(st.field.creatures.orc.wins).toBe(1);
    expect(st.field.creatures["orc-chief"].fights).toBe(1);
  });

  test("a full entry adds a tenth to the party's blows at that creature, and only theirs", () => {
    const setup = (known: string[]) => ({ seed: "k", ground: ".", foe: { kind: "beasts", strength: 8, family: "wolves" }, party: { known }, deploy: false });
    const plain: any = B.createBattle(setup([]));
    const known: any = B.createBattle(setup(["wolf", "bad id!", 3]));
    expect(known.known).toEqual(["wolf"]);
    const hero = (b: any) => b.units.find((u: any) => u.side === "us");
    const foe = (b: any, beast: string) => b.units.find((u: any) => u.side === "them" && u.beast === beast);
    const a = B.preview(plain, hero(plain), foe(plain, "wolf"));
    const k = B.preview(known, hero(known), foe(known, "wolf"));
    expect(k.mods).toContainEqual({ k: "bestiary", v: 10, damage: true });
    expect(k.hi).toBeGreaterThan(a.hi);
    expect(B.preview(known, hero(known), foe(known, "bear")).mods.some((m: any) => m.k === "bestiary")).toBe(false);
    // the wolves do not hit the hero harder for it
    expect(B.preview(known, foe(known, "wolf"), hero(known))).toEqual(B.preview(plain, foe(plain, "wolf"), hero(plain)));
    expect(strings.en["battle.mod.bestiary"]).toBeDefined();
  });

  test("a page snapshot keeps the book: it cannot forget, move the first meeting or add more than time allows", () => {
    const { st, grid } = world();
    meet(st, "wolves", 3, 2);
    L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
    const kept: any = L.mergeSnapshot(st, clone(st), grid);
    expect(kept.field).toEqual(st.field);
    // a stale page that never saw the book
    const stale: any = clone(st);
    delete stale.field;
    expect((L.mergeSnapshot(st, stale, grid) as any).field).toEqual(st.field);
    // a page that tries to inflate it, at the same clock
    const bad: any = clone(st);
    bad.field.creatures.wolf = { met: 0, fights: 500, wins: 900, ground: ["x", "h", "h"], day: -3, night: 99, lo: 0, hi: 40 };
    bad.field.creatures.dragon = { met: 1, fights: 1, wins: 1 };
    const m: any = L.mergeSnapshot(st, bad, grid);
    const w = m.field.creatures.wolf;
    expect(w.met).toBe(st.field.creatures.wolf.met);
    expect(w.fights).toBeLessThanOrEqual(1 + 2);
    expect(w.wins).toBeLessThanOrEqual(w.fights);
    expect(w.ground).toEqual(["f", "h"]);
    expect(w.day).toBe(1);
    expect(w.lo).toBe(1);
    expect(w.hi).toBe(4);
    expect(m.field.creatures.dragon).toBeUndefined();
    // a creature the page met while running on its own is taken, inside the bounds
    const fresh: any = clone(st);
    fresh.clock.t = st.clock.t + 120;
    fresh.field.creatures.boar = { met: st.clock.t + 60, fights: 1, wins: 1, ground: ["."], day: 1, night: 0, lo: 3, hi: 3 };
    const f: any = L.mergeSnapshot(st, fresh, grid);
    expect(f.field.creatures.boar).toEqual({ met: st.clock.t + 60, fights: 1, wins: 1, ground: ["."], day: 1, night: 0, lo: 3, hi: 3 });
  });

  test("every creature has its words in both languages, and the page's copy of the levels matches the rules", () => {
    for (const id of Object.keys(L.CREATURES)) {
      expect(strings.en[`battle.beast.${id}`]).toBeDefined();
      for (const lang of ["en", "uk"] as const) for (const part of ["look", "habits", "weakness"] as const) expect((BOOK_TEXT as any)[lang][id]?.[part]?.length).toBeGreaterThan(10);
    }
    expect(L.BOOK_LEVELS).toEqual(["met", "known", "studied", "full"]);
  });
});

// People, Groups and Places: read from what the world keeps; facets open one by one.
describe("the field book: people, groups and places", () => {
  test("a person opens when met; a talk opens how they regard the party; a few talks or the party open their manner", () => {
    const { st } = world("fb-people");
    const lord = st.people.find((p: any) => p.role === "lord");
    const mates = new Set(st.party.mates.map((m: any) => m.id));
    expect(personCards(st).filter((c) => !mates.has(c.id)).map((c) => c.id)).not.toContain(lord.id);
    lord.met = true;
    let c = personCards(st).find((x) => x.id === lord.id)!;
    expect(c).toMatchObject({ level: 0, tier: null, traits: null, talks: 0, place: lord.place, role: "lord" });
    L.greet(st, lord.id);
    c = personCards(st).find((x) => x.id === lord.id)!;
    expect(c.level).toBe(1);
    expect(c.talks).toBe(1);
    expect(typeof c.tier).toBe("number");
    expect(c.traits).toBeNull();
    for (let i = 1; i < KNOWN_TALKS; i++) L.greet(st, lord.id);
    c = personCards(st).find((x) => x.id === lord.id)!;
    expect(c.level).toBe(2);
    expect(c.traits).toEqual(lord.traits);
    // one who walks with the party is known at once, and has no home on the map while they do
    for (const id of mates) {
      const m = personCards(st).find((x) => x.id === id)!;
      expect(m).toMatchObject({ level: 2, mate: true, place: null });
    }
  });

  test("the guild is always there; the band, a lord's household and a people open by meeting and dealing with them", () => {
    const { st } = world("fb-groups");
    const ids = () => groupCards(st).map((g) => g.id);
    expect(ids()).toEqual(["guild"]);
    const guild = groupCards(st)[0];
    expect(guild).toMatchObject({ level: 0, leader: null, mood: null, places: [st.guild.place] });
    // the band: dealt with (a toll), its mood opens, the leader still unmet
    st.log.push({ t: 10, k: "paid", a: "band" });
    L.standingFromEvent(st, { t: 10, k: "paid", a: "band" });
    const band = groupCards(st).find((g) => g.id === "band")!;
    expect(band).toMatchObject({ level: 1, leader: null });
    expect(band.mood).toBeGreaterThan(0);
    // the leader met: known well
    L.personById(st, st.band.leader).met = true;
    expect(groupCards(st).find((g) => g.id === "band")).toMatchObject({ level: 2, leader: st.band.leader });
    // a lord, met: their household, with the leader and the mood (neutral until dealt with)
    const lord = st.people.find((p: any) => p.role === "lord");
    lord.met = true;
    expect(groupCards(st).find((g) => g.id === lord.id)).toMatchObject({ kind: "lord", level: 2, leader: lord.id, mood: 0 });
    // a people: once one of its settlements is visited
    const home = st.places.find((p: any) => p.found && (p.kind === "village" || p.kind === "town"));
    st.party.visited = [home.id];
    const folk = groupCards(st).find((g) => g.kind === "people")!;
    expect(folk.id).toBe(`people.${L.raceOf(home.race)}`);
    expect(folk.places).toContain(home.id);
  });

  test("a place opens when found, the rest once the party has been there; places of interest come after", () => {
    const { st } = world("fb-places");
    const found = st.places.filter((p: any) => p.found);
    expect(placeCards(st).filter((c) => !c.site).map((c) => c.id).sort()).toEqual(found.map((p: any) => p.id).sort());
    const home = found[0];
    st.party.visited = [];
    expect(placeCards(st).find((c) => c.id === home.id)).toMatchObject({ level: 0, attitude: null, lord: null, people: [] });
    st.party.visited = [home.id];
    const head = st.people.find((p: any) => p.place === home.id);
    if (head) head.met = true;
    const c = placeCards(st).find((x) => x.id === home.id)!;
    expect(c.level).toBe(1);
    expect(c.attitude).toBe(L.placeAttitude(st, home.id));
    if (head) expect(c.people).toContain(head.id);
    expect(placeCards(st)[0].id).toBe(home.id); // been there: first
    st.sites = [{ id: "s1", x: 1, y: 1, kind: "shrine", name: "The Shepherd's shrine", found: true, used: false, gone: false, log: [] }, { id: "s2", x: 2, y: 2, kind: "cache", name: "x", found: false, log: [] }];
    const sites = placeCards(st).filter((x) => x.site);
    expect(sites.map((x) => x.id)).toEqual(["s1"]);
    expect(sites[0]).toMatchObject({ level: 0, name: "The Shepherd's shrine" });
  });

  test("every entry has a key of its section, so new marks of one section never hide another's", () => {
    const { st } = world("fb-keys");
    st.people[0].met = true;
    const keys = bookEntries(st).map((e) => e.key);
    expect(keys).toContain(`person:${st.people[0].id}`);
    expect(keys).toContain("group:guild");
    expect(keys.some((k) => k.startsWith("place:"))).toBe(true);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("every new string is in both languages", () => {
    const keys = Object.keys(strings.en).filter((k) => /^field\.(people|groups|places|p\.|g\.|pl\.)/.test(k));
    expect(keys.length).toBeGreaterThan(40);
    for (const k of keys) expect((strings.uk as Record<string, string>)[k]).toBeTruthy();
  });
});
