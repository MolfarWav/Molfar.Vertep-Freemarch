import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const copy = (value: any) => JSON.parse(JSON.stringify(value));

test("a snapshot cannot write skill ranks or marks its clock did not earn", () => {
  const { state, grid } = L.newWorld({ seed: "skill-snapshot" });
  const stored = copy(state.party.sheet.skills);
  const raw = copy(state);
  raw.party.sheet.skills.haggling = { rank: 0, marks: 40 };
  raw.party.sheet.skills.stealth = { rank: 2, marks: 0 };
  raw.party.sheet.skills.cooking = { rank: 5, marks: 0 };
  raw.party.sheet.skillUses = { haggling: { hour: 0, encounter: -1 } };
  const m = L.mergeSnapshot(state, raw, grid);
  expect(m.party.sheet.skills.haggling).toEqual(stored.haggling ? { ...stored.haggling, marks: stored.haggling.marks + 1 } : { rank: 0, marks: 1 });
  expect(m.party.sheet.skills.stealth).toEqual(stored.stealth);
  expect(m.party.sheet.skills.cooking).toEqual(stored.cooking);
  // the same claim sent again at the same clock earns nothing more
  const again = L.mergeSnapshot(m, raw, grid);
  expect(again.party.sheet.skills.haggling).toEqual(m.party.sheet.skills.haggling);
  // nor does a page that rewinds its last-counted hour
  raw.party.sheet.skillUses = { haggling: { hour: -1, encounter: -1 } };
  expect(L.mergeSnapshot(m, raw, grid).party.sheet.skills.haggling).toEqual(m.party.sheet.skills.haggling);
});

test("marks earned by the page's own clock and encounters survive the snapshot", () => {
  const { state, grid } = L.newWorld({ seed: "skill-snapshot-play" });
  const page = copy(state);
  page.party.hp = 1;
  L.campParty(page, 8);
  L.advance(page, grid, 480);
  const events: any[] = [];
  L.markSkill(page, events, "blades", page.clock.t);
  expect(page.party.sheet.skills.healing.marks).toBeGreaterThan(0);
  const m = L.mergeSnapshot(state, copy(page), grid);
  expect(m.party.sheet.skills.healing).toEqual(page.party.sheet.skills.healing);
  expect(m.party.sheet.skills.blades).toEqual(page.party.sheet.skills.blades);
  expect(m.party.sheet.skillUses).toEqual(page.party.sheet.skillUses);
});

test("a rank bought by training or tied to a chosen perk is kept against a page that lowers it", () => {
  const { state, grid } = L.newWorld({ seed: "skill-snapshot-keep" });
  state.party.sheet.skills.scouting = { rank: 2, marks: 0 };
  const raw = copy(state);
  raw.party.sheet.skills.scouting = { rank: 0, marks: 0 };
  expect(L.mergeSnapshot(state, raw, grid).party.sheet.skills.scouting).toEqual({ rank: 2, marks: 0 });
});

// The page owns the clock, as it owns XP and the purse: a page that forges its clock and use keys can still claim
// marks. Whether a snapshot should be trusted less as a whole is an open question, not a skills bug.
test.todo("a page that forges its clock cannot claim skill marks");
