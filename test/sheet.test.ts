// The character sheet, section 9 step 2 of the design notes: data, migration, derived numbers, the battle's
// adapter. The start sheet must play exactly as the party did before the sheet existed.
import { describe, expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

const world = (seed = "sheet") => L.newWorld({ seed, lang: "en" });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const threes = () => Object.fromEntries(L.ATTRS.map((a: string) => [a, 3]));

function host() {
  const files = new Map<string, string>();
  return {
    files,
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
      exists: (p: string) => files.has(p),
      list: () => [],
    },
  };
}

describe("the hero's sheet", () => {
  test("a new world: a sellsword's skills, every attribute at 3, no free point, no old fields", () => {
    const { state } = world();
    expect(state.party.sheet).toEqual({ v: 1, calling: "sellsword", attrs: threes(), free: 0, skills: { blades: { rank: 1, marks: 0 }, shields: { rank: 1, marks: 0 } } });
    expect(state.party.fight).toBeUndefined();
    expect(state.party.skills).toBeUndefined();
  });
  test("the fight modifier is the old one: fight 1, half the rank, a tenth of the level", () => {
    const { state } = world();
    for (const [rank, level] of [["F", 1], ["F", 11], ["E", 1], ["D", 20], ["B", 20]] as const) {
      const old = 1 + Math.floor(L.RULES.ranks.indexOf(rank) / L.RULES.fightRanks) + Math.floor((level - 1) / L.RULES.fightLevels);
      expect(L.sheetMod(state.party.sheet, rank, level)).toBe(old);
    }
    expect(L.fightOdds(state, 6)).toEqual(L.bandOdds(1));
  });
  test("the best weapon skill with its attribute counts", () => {
    const sh = L.newSheet("hunter"); // AGI 5, Bows 1
    expect(L.checkMod(sh, "bows")).toBe(2);
    expect(L.sheetMod(sh, "F", 1)).toBe(2);
    const witch = L.newSheet("witch"); // no weapon skill, MIG and AGI 3
    expect(L.sheetMod(witch, "F", 1)).toBe(0);
  });
  test("a calling's sheet: its attribute changes and starting skills; an unknown calling is a sellsword", () => {
    const sh = L.newSheet("deserter");
    expect(sh.attrs).toEqual({ ...threes(), mig: 5, end: 4, wil: 2 });
    expect(sh.skills).toEqual({ polearms: { rank: 1, marks: 0 }, stealth: { rank: 1, marks: 0 } });
    expect(L.newSheet("wizard").calling).toBe("sellsword");
    for (const c of Object.keys(L.CALLINGS)) {
      const net = Object.values(L.CALLINGS[c].attrs as Record<string, number>).reduce((s, n) => s + n, 0);
      expect(net).toBe(2);
      for (const k of Object.keys(L.CALLINGS[c].skills)) expect(L.SKILLS).toContain(k);
    }
  });
});

describe("points from levels", () => {
  test("one every four levels counted across ranks, 25 by B20", () => {
    expect(L.pointsAt("F", 1)).toBe(0);
    expect(L.pointsAt("F", 4)).toBe(1);
    expect(L.pointsAt("E", 1)).toBe(5);
    expect(L.pointsAt("B", 20)).toBe(25);
  });
  test("experience grants them as levels come", () => {
    const { state } = world();
    let xp = 0;
    for (let lv = 1; lv < 8; lv++) xp += L.xpToNext("F", lv);
    L.awardXp(state, [], xp);
    expect(state.party.level).toBe(8);
    expect(state.party.sheet.free).toBe(2);
  });
  test("a point goes into an attribute, never past 10, never without a point", () => {
    const { state } = world();
    expect(L.spendPoint(state, "mig")).toEqual({ ok: false, error: "no points" });
    state.party.sheet.free = 9;
    expect(L.spendPoint(state, "luck")).toEqual({ ok: false, error: "bad attr" });
    for (let i = 0; i < 7; i++) expect(L.spendPoint(state, "mig").ok).toBe(true);
    expect(state.party.sheet.attrs.mig).toBe(10);
    expect(L.spendPoint(state, "mig")).toEqual({ ok: false, error: "at max" });
    expect(state.party.sheet.free).toBe(2);
  });
  test("the point route", () => {
    const h = host();
    const made = L.handleRoute({ method: "POST", path: "/land/saves", body: { seed: "pt", lang: "en" }, query: {} }, h);
    expect(made.status).toBe(201);
    const id = made.json.state.id;
    const st = JSON.parse(h.files.get(`saves/${id}/state.json`)!);
    st.party.sheet.free = 1;
    h.files.set(`saves/${id}/state.json`, JSON.stringify(st));
    const ok = L.handleRoute({ method: "POST", path: `/land/saves/${id}/point`, body: { attr: "wit" }, query: {} }, h);
    expect(ok.status).toBe(200);
    expect(ok.json.state.party.sheet.attrs.wit).toBe(4);
    expect(L.handleRoute({ method: "POST", path: `/land/saves/${id}/point`, body: { attr: "wit" }, query: {} }, h).status).toBe(409);
  });
});

describe("old saves and snapshots", () => {
  test("a world from before the sheet gets the start sheet and the points its levels earned", () => {
    const { state, grid } = world();
    const old = clone(state);
    delete old.party.sheet;
    old.party.skills = {};
    old.party.fight = 1;
    old.party.xp = 0;
    for (let lv = 1; lv < 12; lv++) old.party.xp += L.xpToNext("F", lv);
    const h = host();
    h.files.set("saves/w1/state.json", JSON.stringify(old));
    h.files.set("saves/w1/grid.json", JSON.stringify(grid));
    const got = L.handleRoute({ method: "GET", path: "/land/saves/w1", body: {}, query: {} }, h).json.state;
    expect(got.party.level).toBe(12);
    expect(got.party.sheet).toMatchObject({ v: 1, calling: "sellsword", attrs: threes(), free: 3 });
    expect(got.party.fight).toBeUndefined();
    expect(got.party.skills).toBeUndefined();
  });
  test("a snapshot's sheet is clamped against the closed lists; a missing one keeps the stored sheet", () => {
    const { state, grid } = world();
    const raw = clone(state);
    raw.party.sheet = { v: 1, calling: "pirate", attrs: { mig: 99, agi: -5, wit: "x" }, free: 999, skills: { blades: { rank: 9, marks: -3 }, cooking: { rank: 5 }, bows: "no" } };
    const m = L.mergeSnapshot(state, raw, grid);
    expect(m.party.sheet).toEqual({ v: 1, calling: "sellsword", attrs: threes(), free: 0, skills: state.party.sheet.skills });
    const none = clone(state);
    delete none.party.sheet;
    expect(L.mergeSnapshot(state, none, grid).party.sheet).toEqual(state.party.sheet);
  });
  test("a snapshot may spend points and earn them by level, never make them", () => {
    const { state, grid } = world();
    const stored = clone(state);
    stored.party.sheet.free = 2;
    const sent = (attrs: object, free: number, xp = stored.party.xp) => {
      const raw = clone(stored);
      raw.party.xp = xp;
      raw.party.sheet = { ...raw.party.sheet, attrs: { ...threes(), ...attrs }, free };
      return L.mergeSnapshot(stored, raw, grid).party;
    };
    // spent, and moved between attributes: the sum is the same
    expect(sent({ mig: 5 }, 0).sheet).toMatchObject({ attrs: { ...threes(), mig: 5 }, free: 0 });
    expect(sent({ mig: 4, agi: 2 }, 2).sheet).toMatchObject({ attrs: { ...threes(), mig: 4, agi: 2 }, free: 2 });
    // one more than the sheet holds
    expect(sent({ mig: 4 }, 2).sheet).toMatchObject({ attrs: threes(), free: 2 });
    expect(sent({}, 3).sheet).toMatchObject({ attrs: threes(), free: 2 });
    // levels gained in the same snapshot bring their points: enough XP for rank F level 9, two points
    const xp = [1, 2, 3, 4, 5, 6, 7, 8].reduce((sum, level) => sum + L.xpToNext("F", level), 0);
    const up = sent({}, 0, xp);
    const gained = L.pointsAt(up.rank, up.level) - L.pointsAt(stored.party.rank, stored.party.level);
    expect(gained).toBe(2);
    expect(sent({ end: 3 + gained }, 2, xp).sheet).toMatchObject({ attrs: { ...threes(), end: 3 + gained }, free: 2 });
    expect(sent({ end: 3 + gained }, 3, xp).sheet).toMatchObject({ attrs: threes(), free: 2 + gained });
  });
});

describe("derived numbers on the map", () => {
  test("sight: 4 at Wits 3, one more from Wits 4 and from each Scouting rank", () => {
    const { state } = world();
    expect(L.sightOf(state)).toBe(L.RULES.sight);
    state.party.sheet.attrs.wit = 4;
    expect(L.sightOf(state)).toBe(L.RULES.sight + 1);
    state.party.sheet.attrs.wit = 8;
    state.party.sheet.skills.scouting = { rank: 2, marks: 0 };
    expect(L.sightOf(state)).toBe(L.RULES.sight + 4);
  });
  test("a wider sight reveals more of the map", () => {
    const a = world(), b = world();
    b.state.party.sheet.attrs.wit = 8;
    const [x, y] = a.state.party.at;
    L.reveal(a.state, a.grid, x, y);
    L.reveal(b.state, b.grid, x, y);
    const count = (st: any) => st.seen.join("").split("1").length - 1;
    expect(count(b.state)).toBeGreaterThan(count(a.state));
  });
  test("Endurance heals a camp faster", () => {
    const hpAfter = (end: number) => {
      const { state, grid } = world("heal");
      state.party.sheet.attrs.end = end;
      state.party.hp = 0;
      state.band.at = [0, 0]; // far away
      L.campParty(state, 8);
      L.advance(state, grid, 8 * 60);
      return state.party.hp;
    };
    expect(hpAfter(3)).toBe(3); // a camp heals the bar in 16 hours
    expect(hpAfter(10)).toBeGreaterThan(3);
  });
});

describe("the battle's adapter", () => {
  const setup = (party: any) => B.createBattle({ seed: "adapter", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party, deploy: false });
  test("a sheet of threes, or none, adds nothing", () => {
    expect(B.unitFromSheet(null, "line")).toEqual({ hpAdd: 0, init: 0, agi: 0, atkMul: 1, morale: 0, wil: 0, aura: 0 });
    expect(B.unitFromSheet({ attrs: threes() }, "mage")).toEqual({ hpAdd: 0, init: 0, agi: 0, atkMul: 1, morale: 0, wil: 0, aura: 0 });
  });
  test("the start sheets play the same battle as before the sheet", () => {
    const { state } = world();
    const comps = [{ who: "c1", name: "A", type: "arch" }, { who: "c2", name: "B", type: "mage" }];
    const withSheets = comps.map((c, i) => ({ ...c, sheet: L.newSheet(i ? "witch" : "hunter", { attrs: false }) }));
    // a start witch's Arcana 1 now carries Arcane bolt; without it the sheet plays as before
    withSheets[1].sheet.skills.arcana.rank = 0;
    const a = setup({ mod: 1, companions: comps });
    const b = setup({ mod: 1, sheet: state.party.sheet, companions: withSheets });
    expect(b.units).toEqual(a.units);
    B.autoBattle(a);
    B.autoBattle(b);
    expect(B.outcomeOf(b)).toEqual(B.outcomeOf(a));
    expect(b.round).toBe(a.round);
  });
  test("attributes move health, initiative, the strike, morale and the aura", () => {
    const strong = { attrs: { ...threes(), end: 8, agi: 6, mig: 7, wil: 5, pre: 7 } };
    const s = B.unitFromSheet(strong, "line");
    expect(s).toEqual({ hpAdd: 10, init: 3, agi: 3, atkMul: 1.2, morale: 6, wil: 2, aura: 2 });
    expect(B.unitFromSheet(strong, "arch").atkMul).toBeCloseTo(1.15);
    expect(B.unitFromSheet(strong, "mage").atkMul).toBeCloseTo(1.1);
    const base = B.unitById(setup({ mod: 1 }), "hero");
    const hero = B.unitById(setup({ mod: 1, sheet: strong }), "hero");
    expect(hero.per).toBeGreaterThan(base.per);
    expect(hero.init).toBe(base.init + 3);
    expect(hero.pw).toBeCloseTo(base.pw * 1.2);
    expect(hero.morale).toBe(base.morale + 6);
    expect(hero.aura).toBe(base.aura + 2);
    expect(hero.agi).toBe(base.agi + 3);
  });
  test("land hands the hero's sheet and the companions' sheets to the battle", () => {
    const { state, grid } = world();
    state.pause = { kind: "band", t: state.clock.t, strength: 6 };
    const s = L.battleSetup(state, grid);
    expect(s.party.sheet).toBe(state.party.sheet);
    expect(s.party.companions.map((c: any) => c.sheet.calling)).toEqual(["hunter", "witch"]);
    expect(s.party.mod).toBe(1);
  });
  test("the grid battle's modifier leaves the attributes to the figure; the one-roll fight counts them", () => {
    const sh = L.newSheet("sellsword"); // MIG 5, Blades 1
    expect(L.sheetMod(sh, "F", 1)).toBe(2);
    expect(L.battleMod(sh, "F", 1)).toBe(1);
    expect(L.battleMod(sh, "D", 11)).toBe(L.sheetMod(sh, "D", 11) - 1);
    const { state, grid } = world();
    state.party.sheet = sh;
    state.pause = { kind: "band", t: state.clock.t, strength: 6 };
    expect(L.battleSetup(state, grid).party.mod).toBe(1);
    expect(L.fightOdds(state, 6)).toEqual(L.bandOdds(L.quickFightMod(state, 6)));
  });
});
