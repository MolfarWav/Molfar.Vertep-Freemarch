// Titles (the design notes): code counts the deeds of the hero and of each companion, reads the titles
// from the counts alone, and the battle reads them for the hero, a companion and a foe alike.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as B from "../plugins/battle/plugin.js";
import { strings } from "../src/lib/strings";

const T = L.RULES.titles;
// the count a title row asks for, after `RULES.titles.scale` (one stays one)
const S = (n: number) => (n > 1 ? Math.ceil(n * T.scale) : n);
const TT = L.TITLES as Record<string, any>;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function world(seed = "titles") {
  const { state, grid } = L.newWorld({ seed, lang: "en" });
  state.band.cooldown = 1e8;
  return { st: state as any, grid };
}
const beasts = (st: any, family = "wolves", strength = 5) => {
  st.pause = { kind: "beasts", t: st.clock.t, strength, terrain: "f", family };
};

describe("the table of titles", () => {
  test("at least 150 titles, every one named in both languages, with fun and talk titles among them", () => {
    const ids = Object.keys(TT);
    const kinds = L.SLAIN_KEYS.flatMap((k: string) => [`slayer:${k}`, `dread:${k}`]);
    expect(ids.length + kinds.length).toBeGreaterThanOrEqual(150);
    expect(ids.filter((id) => TT[id].group === "fun").length).toBeGreaterThanOrEqual(20);
    expect(ids.filter((id) => TT[id].group === "word").length).toBeGreaterThanOrEqual(15);
    for (const id of [...ids.filter((id) => id !== "named"), ...kinds]) {
      expect(L.titleName(id, "en")).not.toBe(id);
      expect(L.titleName(id, "uk")).not.toBe(id);
      expect(L.titleName(id, "uk")).not.toBe(L.titleName(id, "en"));
    }
    // one name, one title: two rows of one name read as the same title on the sheet
    for (const lang of ["en", "uk"]) expect(new Set(ids.map((id) => TT[id][lang])).size).toBe(ids.length);
  });
  test("the battle's copy of the effects is the land's own", () => {
    for (const [id, t] of Object.entries(TT)) expect(B.TITLE_EFFECTS[id]).toEqual(t.b);
    expect(Object.keys(B.TITLE_EFFECTS).sort()).toEqual(Object.keys(TT).sort());
    expect(B.RULES.title.kind).toEqual(T.kind);
    const known = new Set(Object.keys(TT));
    for (const list of [B.RULES.title.foe.band, B.RULES.title.foe.beasts, B.RULES.title.foe.named]) for (const id of list) expect(known.has(id)).toBe(true);
  });
  test("every world and battle effect is a known number, and every count a title reads is one the code keeps", () => {
    const world_ = ["vibe", "flee", "persuade", "loot", "buy", "sell"];
    const board = ["hit", "dmg", "hp", "morale", "init", "agi", "fear"];
    const counts = ["won", "lost", "fled", "clean", "close", "night", "raids", "deep", "lairs", "big", "small", "named", "best", "talks", "persuaded", "rebuffed", "charmed", "slain", "met", "tone", "ev"];
    for (const t of Object.values(TT)) {
      for (const k of Object.keys(t.w)) expect(world_).toContain(k);
      for (const k of Object.keys(t.b)) expect(board).toContain(k);
      for (const term of t.earn) expect(counts).toContain(term.path[0]);
      if (t.group === "foe") expect(t.earn).toEqual([]);
      else expect(t.earn.length).toBeGreaterThan(0);
    }
  });
});

describe("titles from the counts", () => {
  test("each title needs its count; a coward is never unbroken", () => {
    expect(L.titlesOf(undefined)).toEqual([]);
    expect(L.titlesOf({ won: S(10) })).toEqual(expect.arrayContaining(["unbroken", "seasoned"]));
    expect(L.titlesOf({ won: S(10), fled: 1 })).not.toContain("unbroken");
    expect(L.titlesOf({ won: 2, fled: S(5) })).toContain("coward");
    // a coward who has since won far more than fled is no longer called one
    expect(L.titlesOf({ won: S(5) * 2, fled: S(5) })).not.toContain("coward");
    expect(L.titlesOf({ won: 3, lost: S(5) })).toContain("scarred");
    // an unknown kind earns nothing
    expect(L.titlesOf({ won: 40, fled: 1, slain: { dragons: 40 } }).some((id: string) => id.includes("dragons"))).toBe(false);
  });
  test("a ladder shows its highest rung only, and the kinds go from slayer to dread", () => {
    const vet = L.titlesOf({ won: S(30) + 5, fled: 1 });
    expect(vet).toContain("veteran");
    for (const id of ["blooded", "seasoned", "warhorse"]) expect(vet).not.toContain(id);
    expect(L.titlesOf({ won: T.slayer, slain: { wolves: T.slayer } })).toContain("slayer:wolves");
    const dread = L.titlesOf({ won: T.dread, slain: { wolves: T.dread } });
    expect(dread).toContain("dread:wolves");
    expect(dread).not.toContain("slayer:wolves");
    // the most telling first
    expect(dread[0]).toBe("dread:wolves");
  });
  test("talks, tones and journal events earn the hero's titles; a companion earns fight titles only", () => {
    expect(L.titlesOf({ tone: { warm: S(50) } })).toContain("honey_mouth");
    expect(L.titlesOf({ tone: { warm: S(150) } })).toContain("sugar_lips");
    expect(L.titlesOf({ tone: { warm: S(150) } })).not.toContain("honey_mouth");
    expect(L.titlesOf({ ev: { stew: S(20) } })).toContain("stew_lord");
    expect(L.titlesOf({ ev: { hungry: S(10) } })).toContain("hollow_belly");
    expect(L.titlesOf({ tone: { warm: S(50) } }, "c")).toEqual([]);
    expect(L.titlesOf({ won: S(15), fled: 0 }, "c")).toContain("loyal_hand");
    expect(L.titlesOf({ won: S(15), fled: 0 }, "h")).not.toContain("loyal_hand");
  });
  test("promises kept and broken name the hero, and a breaker's name ends once more are kept", () => {
    expect(L.titlesOf({ ev: { vowkept: S(2) } })).toContain("word_keeper");
    expect(L.titlesOf({ ev: { vowkept: S(2), vowbroken: S(2) } })).not.toContain("word_keeper");
    const oath = L.titlesOf({ ev: { vowkept: S(6), vowbroken: 1 } });
    expect(oath).toContain("oathkeeper");
    expect(oath).not.toContain("word_keeper"); // the lower rung of a ladder does not show
    expect(L.titlesOf({ ev: { vowkept: S(6), vowbroken: 2 } })).not.toContain("oathkeeper");
    expect(L.titlesOf({ ev: { vowbroken: 1 } })).toContain("promise_breaker");
    expect(L.titlesOf({ ev: { vowbroken: 1, vowkept: 1 } })).not.toContain("promise_breaker");
    expect(L.titlesOf({ ev: { vowbroken: S(3) } })).toContain("faithless");
    expect(L.titlesOf({ ev: { vowbroken: S(3), vowkept: S(3) } })).not.toContain("faithless");
    expect(L.titlesOf({ ev: { vowkept: S(6) } }, "c")).toEqual([]);
  });
  test("the world numbers a hero's titles add are held to their caps", () => {
    const { st } = world();
    st.party.feats = { tone: { rude: S(20), threat: S(60) }, ev: { offended: S(15) }, fled: S(25), won: 0 };
    expect(L.titleWorld(st, "vibe")).toBe(-T.cap.vibe);
    expect(L.titleWorld(st, "flee")).toBe(T.cap.flee);
    st.party.feats = {};
    expect(L.titleWorld(st, "vibe")).toBe(0);
  });
});

describe("the deeds are counted", () => {
  test("won fights count against their kind, and the title is said in the journal once", () => {
    const { st, grid } = world();
    const said: any[] = [];
    for (let i = 0; i < T.slayer; i++) {
      beasts(st);
      const out: any = L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
      said.push(...out.events.filter((e: any) => e.k === "title"));
    }
    expect(st.party.feats).toMatchObject({ won: T.slayer, clean: T.slayer, slain: { wolves: T.slayer }, met: { beasts: T.slayer }, streak: T.slayer, best: T.slayer });
    expect(L.heroTitles(st)).toContain("slayer:wolves");
    expect(said.filter((e) => e.a === "hero" && e.b === "slayer:wolves")).toHaveLength(1);
    expect(L.eventText(st, said.find((e) => e.b === "slayer:wolves"), "en")).toBe("You are called Wolf-slayer now.");
    expect(L.partyOf(st).titles).toContain("slayer:wolves");
  });
  test("a fled battle counts as fled, a lost one as lost and breaks the streak; a coward starts a talk cooler", () => {
    const { st, grid } = world("titles-2");
    const someone = st.people.find((p: any) => p.role === "lord");
    const warm = L.vibeStart(st, someone.id);
    beasts(st);
    L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
    for (let i = 0; i < S(5); i++) {
      beasts(st);
      L.resolveBattle(st, grid, { band: "nobut", hero: 0.6, fled: true }, {});
    }
    beasts(st);
    L.resolveBattle(st, grid, { band: "miss", hero: 0.4 }, {});
    expect(st.party.feats).toMatchObject({ won: 1, lost: 1, fled: S(5), best: 1 });
    expect(st.party.feats.streak || 0).toBe(0);
    expect(L.heroTitles(st)).toContain("coward");
    const shift = L.titleWorld(st, "vibe");
    expect(shift).toBeLessThan(0);
    expect(L.vibeStart(st, someone.id)).toBeCloseTo(Math.max(-L.RULES.talk.vibe.startMax, warm + shift), 5);
  });
  test("a companion in the fight counts it too", () => {
    const { st, grid } = world("titles-3");
    const [a] = L.recruitsOf(st).filter((p: any) => !p.fighter.jobs && !p.met) as any[];
    st.party.purse = 100;
    st.party.mates = [];
    expect(L.hireMate(st, a.id).ok).toBe(true);
    for (let i = 0; i < 3; i++) {
      st.pause = { kind: "robbers", t: st.clock.t, strength: 4 };
      L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
    }
    expect(L.personById(st, a.id).fighter.feats).toMatchObject({ won: 3, slain: { men: 3 }, met: { robbers: 3 } });
    expect(L.companionsOf(st)[0].titles).toEqual(["blooded"]);
  });
  test("talks, tones and the journal's counted events are counted for the hero", () => {
    const { st } = world("titles-5");
    const someone = st.people.find((p: any) => p.role === "lord");
    L.greet(st, someone.id);
    L.talkVibe(st, someone.id, 0, {}, { tone: "warm" });
    L.talkVibe(st, someone.id, 0, {}, { tone: "rude" });
    // the journal's one door counts what a title reads
    for (let i = 0; i < S(5); i++) L.talkOffended(st, someone.id);
    expect(st.party.feats).toMatchObject({ talks: 1, tone: { warm: 1, rude: 1 }, ev: { offended: S(5) } });
    expect(L.heroTitles(st)).toContain("walking_insult");
    expect(st.log.some((e: any) => e.k === "title" && e.b === "walking_insult")).toBe(true);
  });
  test("a snapshot keeps the counts, cannot shrink them and cannot leap them", () => {
    const { st, grid } = world("titles-4");
    beasts(st);
    L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
    const raw = clone(st);
    raw.party.feats = { won: 0, lost: 0, fled: 0, slain: {} };
    expect(L.mergeSnapshot(st, raw, grid)!.party.feats.won).toBe(1);
    raw.party.feats = { won: 500, clean: 900, lost: 0, fled: 0, streak: 300, best: 2, slain: { wolves: 500, dragons: 9 }, ev: { stew: 5, magic: 4 }, tone: { warm: 3, sly: 2 } };
    const merged: any = L.mergeSnapshot(st, raw, grid)!;
    const f = merged.party.feats;
    expect(f.won).toBeLessThan(10);
    expect(f.clean).toBeLessThanOrEqual(f.won);
    expect(f.streak).toBeLessThanOrEqual(f.best);
    expect(f.slain.dragons).toBeUndefined();
    expect(f.slain.wolves).toBeLessThanOrEqual(f.won);
    expect(f.ev.stew).toBe(5);
    expect(f.ev.magic).toBeUndefined();
    expect(f.tone).toEqual({ warm: 3 });
    raw.party.feats = undefined;
    expect(L.mergeSnapshot(st, raw, grid)!.party.feats.won).toBe(1);
  });
});

describe("named monsters", () => {
  test("a strong pack's leader may be named, by its own seed; a weak pack, a group or a band never", () => {
    const { st } = world("named");
    const names = new Set<string>();
    let n = 0;
    for (let t = 0; t < 300; t++) {
      const ps = { kind: "beasts", t, strength: 9, family: "orcs" };
      const id = L.namedMonster(st, ps);
      if (!id) continue;
      n++;
      expect(id).toBe(L.namedMonster(st, { ...ps }));
      names.add(L.monsterName(id, "uk"));
      expect(L.monsterName(id, "en")).toBeTruthy();
    }
    expect(n).toBeGreaterThan(60);
    expect(n).toBeLessThan(150);
    expect(names.size).toBe(3);
    for (let t = 0; t < 100; t++) {
      expect(L.namedMonster(st, { kind: "beasts", t, strength: 5, family: "orcs" })).toBeNull();
      expect(L.namedMonster(st, { kind: "beasts", t, strength: 9, family: "orcs", count: 2 })).toBeNull();
      expect(L.namedMonster(st, { kind: "band", t, strength: 9 })).toBeNull();
    }
  });
  test("on the board a named monster wears its name, 'named' and one more title", () => {
    const b = B.createBattle({ seed: "n1", ground: ".", foe: { kind: "beasts", strength: 9, family: "wolves", named: "wolves:0", leaderName: "Greyfang" }, party: {}, deploy: false });
    const lead = b.units.find((u: any) => u.id === "foe0");
    expect(lead.name).toBe("Greyfang");
    expect(lead.titles[0]).toBe("named");
    expect(B.RULES.title.foe.named).toContain(lead.titles[1]);
  });
  test("beating a named monster counts toward the monster-hunter", () => {
    const { st, grid } = world("named-2");
    let t = 0;
    while (!L.namedMonster(st, { kind: "beasts", t, strength: 9, family: "wolves" })) t++;
    st.pause = { kind: "beasts", t, strength: 9, terrain: "f", family: "wolves" };
    L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
    expect(st.party.feats).toMatchObject({ named: 1, big: 1 });
    expect(L.heroTitles(st)).toContain("monster_hunter");
  });
});

describe("a lair of a named monster", () => {
  // the lair is given its name by hand: a new world's lairs are too weak for one
  function lairWorld() {
    const { st, grid } = world("named-lair");
    const lair = st.lairs[0];
    Object.assign(lair, { ri: 4, foe: { kind: "beasts", family: "wolves", strength: 9 }, found: true, boss: "wolves:1" });
    return { st, grid, lair };
  }
  test("the lair's own monster is met there at every visit, and nowhere else", () => {
    const { st, lair } = lairWorld();
    for (const t of [10, 500, 9000]) expect(L.namedMonster(st, { kind: "beasts", t, strength: 9, family: "wolves", lair: lair.id })).toBe("wolves:1");
    for (let t = 0; t < 400; t++) expect(L.namedMonster(st, { kind: "beasts", t, strength: 9, family: "wolves" })).not.toBe("wolves:1");
    lair.boss = undefined;
    expect(L.namedMonster(st, { kind: "beasts", t: 10, strength: 9, family: "wolves", lair: lair.id })).toBeNull();
  });
  test("its name is known only once the party has stood before it", () => {
    const { st, lair } = lairWorld();
    expect(L.lairBossKnown(st, lair)).toBeNull();
    st.field = { creatures: {}, places: { [lair.id]: { opened: [{ t: 5, how: "told" }] } } };
    expect(L.lairBossKnown(st, lair)).toBeNull();
    st.field.places[lair.id].opened.push({ t: 6, how: "seen" });
    expect(L.lairBossKnown(st, lair)).toBe("wolves:1");
  });
  test("a beaten one is written down and does not come back under that name", () => {
    const { st, grid, lair } = lairWorld();
    lair.boss = undefined;
    let t = 0;
    while (!L.namedMonster(st, { kind: "beasts", t, strength: 9, family: "wolves" })) t++;
    st.pause = { kind: "beasts", t, strength: 9, terrain: "f", family: "wolves" };
    const id = L.namedMonster(st)!;
    L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
    expect(L.monsterMet(st, id)!.won).toBeNumber();
    for (let i = 0; i < 400; i++) expect(L.namedMonster(st, { kind: "beasts", t: i, strength: 9, family: "wolves" })).not.toBe(id);
    // and the snapshot keeps it, whatever the page sends
    const raw = clone(st);
    for (const c of Object.values(raw.field.creatures) as any[]) delete c.named;
    expect(L.monsterMet(L.mergeSnapshot(st, raw, grid), id)!.won).toBeNumber();
  });
  test("a snapshot keeps the lair's stored name and takes no other for it", () => {
    const { st, grid, lair } = lairWorld();
    const raw = clone(st);
    raw.lairs[0].boss = "wolves:2";
    expect((L.mergeSnapshot(st, raw, grid) as any).lairs.find((l: any) => l.id === lair.id).boss).toBe("wolves:1");
    raw.lairs[0].boss = "dragons:9";
    expect((L.mergeSnapshot(st, raw, grid) as any).lairs.find((l: any) => l.id === lair.id).boss).toBe("wolves:1");
  });
});

describe("the Shield of a settlement", () => {
  const held = (st: any, id: string, n = T.town) => { st.party.feats = { won: n, towns: { [id]: n } }; };
  test("raids beaten off are counted by the settlement they came to, and enough of them name the hero its Shield", () => {
    const { st, grid } = world("shield");
    const p = st.places.find((x: any) => x.kind === "village");
    st.party.at = [p.x, p.y];
    for (let i = 0; i < T.town; i++) {
      expect(L.heroTitles(st)).not.toContain(`shield:${p.id}`);
      st.pause = { kind: "raid", t: st.clock.t + i, strength: 1, place: p.id, terrain: "." };
      st.party.hp = st.party.hpMax;
      L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
    }
    expect(st.party.feats.towns).toEqual({ [p.id]: T.town });
    expect(L.heroTitles(st)).toContain(`shield:${p.id}`);
    expect(L.titleName(`shield:${p.id}`, "en", st)).toContain(p.name);
    expect(st.log.concat(st.journal || []).some((e: any) => e.k === "title" && e.b === `shield:${p.id}`)).toBe(true);
  });
  test("its people open a talk warmer, others do not", () => {
    const { st } = world("shield-2");
    const [a, b] = st.places.filter((x: any) => x.kind === "village");
    const of = (place: any) => st.people.find((x: any) => x.place === place.id);
    const pa = of(a), pb = of(b);
    const before = [L.vibeStart(st, pa.id), L.vibeStart(st, pb.id)];
    held(st, a.id);
    const add = [L.vibeStart(st, pa.id) - before[0], L.vibeStart(st, pb.id) - before[1]];
    expect(add[0] - add[1]).toBeCloseTo(T.townVibe, 5);
  });
  test("a snapshot counts only real settlements, never more than the wins, and never shrinks them", () => {
    const { st, grid } = world("shield-3");
    const p = st.places[0];
    held(st, p.id, 3);
    const raw = clone(st);
    raw.party.feats = { won: 4, towns: { [p.id]: 0, nowhere: 3 } };
    expect((L.mergeSnapshot(st, raw, grid) as any).party.feats.towns).toEqual({ [p.id]: 3 });
    raw.party.feats.towns[p.id] = 900;
    const f = (L.mergeSnapshot(st, raw, grid) as any).party.feats;
    expect(f.towns[p.id]).toBeLessThanOrEqual(f.won);
  });
  test("a companion earns none, and a name comes from the page's settlement when it has its own", () => {
    expect(L.titlesOf({ won: 40, towns: { p1: 40 } }, "c").some((x: string) => x.startsWith("shield:"))).toBe(false);
    const { st } = world("shield-4");
    const p = st.places.find((x: any) => x.kind === "town");
    const { titleNamed } = require("../src/game/hero") as typeof import("../src/game/hero");
    expect(titleNamed(st, `shield:${p.id}`, "en", () => "Amber Ford")).toBe("the Shield of Amber Ford");
  });
});

describe("titles on the board", () => {
  const them = (b: any) => b.units.filter((u: any) => u.side === "them");
  test("a slayer hits its own kind harder and shows it as a line; others it does not", () => {
    const with_ = B.createBattle({ seed: "t1", ground: ".", foe: { kind: "beasts", strength: 4, family: "wolves" }, party: { titles: ["slayer:wolves"] }, deploy: false });
    const hero = with_.units.find((u: any) => u.id === "hero");
    const wolf = them(with_)[0];
    const p: any = B.preview(with_, hero, wolf, null, "strike");
    expect(p.mods).toContainEqual({ k: "title", v: B.RULES.title.kind.slayer.hit });
    expect(p.mods.find((m: any) => m.k === "title_dmg")).toMatchObject({ v: 10, damage: true });
    const boars = B.createBattle({ seed: "t1", ground: ".", foe: { kind: "beasts", strength: 4, family: "boars" }, party: { titles: ["slayer:wolves"] }, deploy: false });
    const q: any = B.preview(boars, boars.units.find((u: any) => u.id === "hero"), them(boars)[0], null, "strike");
    expect(q.mods.some((m: any) => m.k === "title" || m.k === "title_dmg")).toBe(false);
  });
  test("morale and health titles change the figure; a word outside the list is dropped", () => {
    const plain = B.createBattle({ seed: "t2", ground: ".", foe: { kind: "band", size: 3, strength: 4 }, party: {}, deploy: false }).units[0];
    const vet = B.createBattle({ seed: "t2", ground: ".", foe: { kind: "band", size: 3, strength: 4 }, party: { titles: ["veteran", "scarred", "king"] }, deploy: false }).units[0];
    expect(vet.morale).toBe(Math.min(100, plain.morale + B.TITLE_EFFECTS.veteran.morale));
    expect(vet.init).toBe(plain.init + B.TITLE_EFFECTS.veteran.init);
    expect(vet.per).toBeGreaterThan(plain.per);
    expect(vet.titles).toEqual(["veteran", "scarred"]);
  });
  test("many titles add up to no more than the caps", () => {
    const all = Object.keys(B.TITLE_EFFECTS).filter((id) => (B.TITLE_EFFECTS[id].hit || 0) > 0);
    const plain = B.createBattle({ seed: "t3", ground: ".", foe: { kind: "band", size: 3, strength: 4 }, party: {}, deploy: false });
    const many = B.createBattle({ seed: "t3", ground: ".", foe: { kind: "band", size: 3, strength: 4 }, party: { titles: all }, deploy: false });
    const p: any = B.preview(many, many.units[0], them(many)[0], null, "strike");
    expect(p.mods.find((m: any) => m.k === "title").v).toBe(B.RULES.title.cap.hit[1]);
    expect(many.units[0].per).toBeLessThanOrEqual(Math.ceil(plain.units[0].per * B.RULES.title.cap.hp[1]) + 1);
  });
  test("a foe's leader wears a title only from its strength, by the seed, and never in a small group", () => {
    const drawn = (strength: number, extra: any = {}) =>
      Array.from({ length: 200 }, (_, i) => B.createBattle({ seed: `f${i}`, ground: ".", foe: { kind: "band", size: 6, strength, ...extra }, party: {}, deploy: false }))
        .filter((b: any) => them(b).some((u: any) => u.titles));
    expect(drawn(5)).toHaveLength(0);
    expect(drawn(6, { count: 2 })).toHaveLength(0);
    const titled = drawn(8);
    expect(titled.length).toBeGreaterThan(30);
    expect(titled.length).toBeLessThan(90);
    for (const b of titled) {
      const leaders = them(b).filter((u: any) => u.titles);
      expect(leaders).toHaveLength(1);
      expect(leaders[0].id).toBe("foe0");
      expect(B.RULES.title.foe.band).toContain(leaders[0].titles[0]);
    }
    const again = B.createBattle({ seed: titled[0].seed, ground: ".", foe: { kind: "band", size: 6, strength: 8 }, party: {}, deploy: false });
    expect(them(again)[0].titles).toEqual(them(titled[0])[0].titles);
  });
  test("the preview's title lines have words in both languages", () => {
    for (const lang of ["en", "uk"] as const) for (const k of ["title", "title_dmg"]) expect(strings[lang][`battle.mod.${k}`]).toBeTruthy();
  });
});
