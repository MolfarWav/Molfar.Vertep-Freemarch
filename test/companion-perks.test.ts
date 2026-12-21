import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as B from "../plugins/battle/plugin.js";

// A companion's world passive works for the party, as the hero's does (only the hero's sheet was read).
function withMateSkill(skill: string, rank: number, perk?: string) {
  const w = L.newWorld({ seed: "mate-perks" });
  const m = w.state.party.mates[0];
  const rec = (w.state.fighters || []).concat(w.state.people || []).find((x: any) => x.id === m.id);
  rec.fighter.sheet = rec.fighter.sheet || L.newSheet("hunter", { attrs: false });
  rec.fighter.sheet.skills[skill] = { rank, marks: 8 };
  if (perk) rec.fighter.sheet.perks = [perk];
  return { ...w, m, rec };
}

test("a companion's Keen eye widens the party's sight", () => {
  const plain = L.newWorld({ seed: "mate-perks" });
  const { state, m, rec } = withMateSkill("scouting", 2, "keen_eye");
  expect(L.partyHasPerk(state, "keen_eye")).toBe(true);
  expect(L.sightOf(state)).toBe(L.sightOf(plain.state) + 1);
  // a companion who is away does not count
  m.away = 0;
  expect(L.partyHasPerk(state, "keen_eye")).toBe(false);
  expect(rec.fighter.sheet.perks).toEqual(["keen_eye"]);
});

test("a companion's Hardy makes the party's camp heal like an inn", () => {
  const a = L.newWorld({ seed: "mate-perks" });
  const b = withMateSkill("survival", 2, "hardy");
  for (const w of [a, b]) {
    w.state.band.cooldown = 100000;
    w.state.party.hp = 1;
    L.campParty(w.state, 8);
    L.advance(w.state, w.grid, 480);
  }
  expect(b.state.party.hp).toBeGreaterThan(a.state.party.hp);
});

test("Drill from a companion quickens the others", () => {
  const sh = L.newSheet("sellsword", { attrs: false });
  sh.skills.leadership = { rank: 2, marks: 8 };
  sh.perks = ["drill"];
  const make = (sheet: any) => B.createBattle({ seed: "drill-mate", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, companions: [{ type: "arch", sheet }, { type: "line" }] }, deploy: false });
  const a = make(null), b = make(sh);
  expect(B.unitById(b, "hero").init).toBe(B.unitById(a, "hero").init + B.RULES.perk.drill);
  expect(B.unitById(b, "ally2").init).toBe(B.unitById(a, "ally2").init + B.RULES.perk.drill);
  expect(B.unitById(b, "ally1").init).toBe(B.unitById(a, "ally1").init);
});
