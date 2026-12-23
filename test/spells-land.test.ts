import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

// Base spells: the land side's catalogue, the staff's "in hand" rule and the marks of a mage's fight.
const clone = (x: any) => JSON.parse(JSON.stringify(x));
const SPELLS = ["fire_bolt", "fireball", "immolate", "frost_shard", "frost_bind", "healing_tide", "stone_shot", "shatter", "rockfall", "gust", "lightning", "chain_lightning", "evil_eye", "wither", "dread", "arcane_bolt", "hearth_glow",
  "wildfire", "firestorm", "ice_storm", "wellspring", "stone_skin", "earthquake", "thunderclap", "tempest", "life_drain", "pestilence", "circle_of_wards"];

test("every spell is a ready battle active of a magic school, ranks 1 to 5, for the mage alone", () => {
  for (const id of SPELLS) {
    const p = L.PERKS.find((x: any) => x.id === id);
    expect(p).toBeTruthy();
    expect(p.kind).toBe("active");
    expect(p.where).toBe("battle");
    expect(p.ready).toBe(true);
    expect(L.MAGIC_SCHOOLS).toContain(p.skill);
    expect(p.rank >= 1 && p.rank <= 5).toBe(true);
    expect(L.SKILL_READY[p.skill]).toBe(true);
    expect(L.QUICK_BATTLE_ACTIVES[id]).toEqual({ skill: p.skill, rank: p.rank, types: ["mage"] });
  }
  // every school has a spell at ranks 1 to 5 (Arcana's third is Ward, its fifth Flame wall)
  for (const k of L.MAGIC_SCHOOLS) for (const r of [1, 2, 3, 4, 5]) {
    expect(L.PERKS.some((p: any) => p.skill === k && p.rank === r && p.kind === "active" && p.where === "battle")).toBe(true);
  }
});

test("a staff in hand keeps every school's spells; a sword drops them", () => {
  const sheet = L.newSheet("witch", { attrs: false });
  sheet.skills.fire = { rank: 1, marks: 0 };
  sheet.skills.arcana = { rank: 3, marks: 0 };
  const staff = L.figureSkills(sheet, { skill: "arcana" }, "mage");
  expect(staff.type).toBe("mage");
  expect(staff.actives).toContain("fire_bolt");
  expect(staff.actives).toContain("arcane_bolt");
  expect(staff.actives).toContain("ward");
  expect(staff.actives).not.toContain("fireball");
  // no item in hand: a mage companion keeps its spells by its type
  expect(L.figureSkills(sheet, null, "mage").actives).toContain("fire_bolt");
  // a sword makes a line figure: spells are for the mage alone
  const sword = L.figureSkills(sheet, { skill: "blades" }, "mage");
  expect(sword.type).toBe("line");
  expect(sword.actives).not.toContain("fire_bolt");
});

test("otherSchool: the highest other school of rank 1 or more, the first in SKILLS on a tie", () => {
  const sheet = L.newSheet("witch", { attrs: false });
  expect(L.otherSchool(sheet, "blades")).toBe(null);
  sheet.skills.arcana = { rank: 2, marks: 0 };
  expect(L.otherSchool(sheet, "arcana")).toBe(null);
  sheet.skills.curses = { rank: 1, marks: 0 };
  sheet.skills.water = { rank: 1, marks: 0 };
  expect(L.otherSchool(sheet, "arcana")).toBe("water");
  sheet.skills.curses.rank = 2;
  expect(L.otherSchool(sheet, "arcana")).toBe("curses");
  expect(L.otherSchool(sheet, "curses")).toBe("arcana");
  expect(L.otherSchool(sheet, "fire")).toBe("arcana");
});

function fought(weapon: string, mateWeapon?: string) {
  const { state, grid } = L.newWorld({ seed: "spells-marks" });
  const st: any = clone(state);
  const staff = L.startKit("witch").worn.weapon;
  if (weapon === "staff") st.party.kit.worn.weapon = clone(staff);
  st.party.sheet.skills.fire = { rank: 1, marks: 0 };
  delete st.party.sheet.skills.arcana;
  const m = st.party.mates[0];
  const rec = (st.fighters || []).concat(st.people || []).find((x: any) => x.id === m.id);
  rec.fighter.sheet = rec.fighter.sheet || L.newSheet("hunter", { attrs: false });
  rec.fighter.sheet.skills.water = { rank: 1, marks: 0 };
  rec.fighter.kit = rec.fighter.kit || L.emptyKit();
  if (mateWeapon === "staff") rec.fighter.kit.worn.weapon = clone(staff);
  st.pause = { kind: "robbers", t: st.clock.t, strength: 4, count: 2, terrain: "." };
  expect(L.resolveBattle(st, grid, { band: "full", hero: 1 }).ok).toBe(true);
  return { st, mate: rec.fighter.sheet };
}

test("a fight with a staff marks Arcana and the hero's other school; a companion mage's too", () => {
  const { st, mate } = fought("staff", "staff");
  expect(st.party.sheet.skills.arcana.marks).toBe(1);
  expect(st.party.sheet.skills.fire.marks).toBe(1);
  expect(mate.skills.arcana.marks).toBeGreaterThanOrEqual(1);
  expect(mate.skills.water.marks).toBe(1);
});

test("a fight with a weapon marks no school", () => {
  const { st, mate } = fought("sword");
  expect(st.party.sheet.skills.fire.marks).toBe(0);
  expect(mate.skills.water.marks).toBe(0);
});
