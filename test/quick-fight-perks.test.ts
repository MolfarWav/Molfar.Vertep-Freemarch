import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as B from "../plugins/battle/plugin.js";

// The quick fight's perk modifier: the battle perks and actives the party brings add a little to the roll.
const Q = L.RULES.quickPerks;

function world() {
  const w: any = L.newWorld({ seed: "quick-perks" });
  const st = w.state;
  st.pause = { kind: "band", t: 0 };
  st.band.size = 6;
  const m = st.party.mates[0];
  const rec = (st.fighters || []).concat(st.people || []).find((x: any) => x.id === m.id);
  rec.fighter.sheet = rec.fighter.sheet || L.newSheet("hunter", { attrs: false });
  return { ...w, st, m, rec };
}
const learn = (sheet: any, skills: Record<string, number>, perks: string[] = []) => {
  for (const [k, r] of Object.entries(skills)) sheet.skills[k] = { rank: r, marks: 40 };
  sheet.perks = perks;
  return sheet;
};

test("the copies in land agree with the battle plugin", () => {
  expect(L.QUICK_BATTLE_PERKS).toEqual(B.BATTLE_PERKS);
  expect(L.QUICK_GEAR_TYPES).toEqual(B.GEAR_TYPES);
  expect(Object.keys(L.QUICK_BATTLE_ACTIVES)).toEqual(Object.keys(B.BATTLE_ACTIVES));
  for (const [id, a] of Object.entries(B.BATTLE_ACTIVES) as any) expect(L.QUICK_BATTLE_ACTIVES[id]).toEqual({ skill: a.skill, rank: a.rank, types: a.types });
  // every weighted id is a battle perk or active
  for (const id of [...Object.keys(Q.gain), ...Object.keys(Q.beasts)]) expect(id in B.BATTLE_PERKS || id in B.BATTLE_ACTIVES).toBe(true);
});

test("a figure brings what the battle gives it", () => {
  // the battle's own figure for the same sheet holds the same perks and actives
  const sheet = learn(L.newSheet("sellsword", { attrs: false }), { blades: 4, leadership: 5, shields: 4 }, ["duellist", "iron_discipline"]);
  const b: any = B.createBattle({ seed: "qp", ground: ".", foe: { kind: "band", size: 6, strength: 6 }, party: { mod: 1, sheet, companions: [] } });
  const hero = B.unitById(b, "hero");
  const mine = L.figureSkills(sheet, null, "line");
  expect([...mine.perks].sort()).toEqual([...hero.perks].sort());
  expect([...mine.actives].sort()).toEqual(Object.keys(hero.skills).sort());
});

test("no perks: the quick fight's modifier is what it was", () => {
  const { st } = world();
  expect(L.perkFightMod(st)).toBe(0);
  const p = st.party;
  const was = L.sheetMod(p.sheet, p.rank, p.level) - (6 - 6) + L.quickCountAdjustment(st.band.size, 1 + L.companionsOf(st).length);
  expect(L.quickFightMod(st, 6)).toBe(was);
  expect(L.fightOdds(st, 6)).toEqual(L.bandOdds(was));
});

test("the hero's battle perks and actives raise it by their gain over perMod", () => {
  const { st } = world();
  // Duellist and Iron discipline are picks; Orders comes with Leadership 5; Lunge and Hold the line weigh nothing
  learn(st.party.sheet, { blades: 4, leadership: 5 }, ["duellist", "iron_discipline"]);
  const parts = L.perkFightParts(L.perkFightFigures(st), "band");
  expect(parts.gain).toBe(Q.gain.duellist + Q.gain.iron_discipline + Q.gain.orders);
  expect(parts.items.sort()).toEqual(["duellist", "iron_discipline", "orders"]);
  expect(L.perkFightMod(st)).toBe(Math.min(Q.cap, Math.floor(parts.gain / Q.perMod)));
  expect(L.perkFightMod(st)).toBe(1);
  // the rest of the modifier is the sheet's and the count's, as before
  const p = st.party;
  expect(L.quickFightMod(st, 6)).toBe(L.sheetMod(p.sheet, p.rank, p.level) + L.quickCountAdjustment(st.band.size, 1 + L.companionsOf(st).length) + 1);
  expect(L.fightOdds(st, 6)).toEqual(L.bandOdds(L.quickFightMod(st, 6)));
});

test("a companion's perk counts only while the companion is with the party", () => {
  const { st, m, rec } = world();
  learn(st.party.sheet, { blades: 4 }, ["duellist"]); // 6 alone: nothing yet
  expect(L.perkFightMod(st)).toBe(0);
  rec.fighter.type = "spear";
  rec.fighter.kit = null;
  learn(rec.fighter.sheet, { polearms: 2 }, ["long_guard"]);
  expect(L.perkFightParts(L.perkFightFigures(st), "band").gain).toBe(Q.gain.duellist + Q.gain.long_guard);
  expect(L.perkFightMod(st)).toBe(Math.floor((Q.gain.duellist + Q.gain.long_guard) / Q.perMod));
  expect(L.perkFightMod(st)).toBe(0); // 14 points: still below one
  learn(rec.fighter.sheet, { polearms: 4 }, ["long_guard", "hook"]);
  expect(L.perkFightMod(st)).toBe(1);
  // a quick fight checked for the hero alone leaves the companion out
  expect(L.perkFightMod(st, 0)).toBe(0);
  st.party.mates = st.party.mates.filter((x: any) => x !== m);
  expect(L.perkFightMod(st)).toBe(0);
});

test("a perk that would not reach its figure adds nothing", () => {
  const { st, rec } = world();
  const gain = () => L.perkFightParts(L.perkFightFigures(st), st.pause.kind).gain;
  // a rank too low for the pick
  learn(st.party.sheet, { blades: 3 }, ["duellist"]);
  expect(gain()).toBe(0);
  // the right rank, but its pair is not picked
  learn(st.party.sheet, { blades: 4 }, []);
  expect(gain()).toBe(0);
  // picked, but a spear in hand makes the hero a spear figure: the sword's perk rests
  learn(st.party.sheet, { blades: 4 }, ["duellist"]);
  expect(gain()).toBe(Q.gain.duellist);
  st.party.kit.worn.weapon = { id: "qpspear", base: "spear", q: 1, known: true };
  expect(L.gearOf(st.party.kit).skill).toBe("polearms");
  expect(gain()).toBe(0);
  // a spearman's perk on a mage companion
  st.party.kit.worn.weapon = null;
  learn(st.party.sheet, { blades: 1 }, []);
  rec.fighter.type = "mage";
  rec.fighter.kit = null;
  learn(rec.fighter.sheet, { polearms: 4 }, ["long_guard", "hook"]);
  expect(gain()).toBe(0);
  // Beast lore counts against beasts only
  learn(rec.fighter.sheet, { lore: 2 }, []);
  expect(gain()).toBe(0);
  st.pause = { kind: "beasts", t: 0, strength: 4, family: "wolves", count: 3 };
  expect(gain()).toBe(Q.beasts.beast_lore);
});

test("the perk part never passes the cap", () => {
  const { st, rec } = world();
  learn(st.party.sheet, { blades: 4, leadership: 5 }, ["duellist", "iron_discipline"]);
  rec.fighter.type = "spear";
  rec.fighter.kit = null;
  learn(rec.fighter.sheet, { polearms: 5, leadership: 5 }, ["long_guard", "hook", "iron_discipline"]);
  expect(L.perkFightMod(st)).toBe(Q.cap);
  // twice the figures would be worth more than the cap: it still holds
  const twice = L.perkFightParts([...L.perkFightFigures(st), ...L.perkFightFigures(st)], "band");
  expect(Math.floor(twice.gain / Q.perMod)).toBeGreaterThan(Q.cap);
  expect(twice.mod).toBe(Q.cap);
});
