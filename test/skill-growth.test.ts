import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

test("deeds count once per hour or encounter, respect the cap, and catch up at promotion", () => {
  const { state } = L.newWorld({ seed: "skill-growth" });
  const events: any[] = [];
  const top = L.SKILL_THRESHOLDS[L.SKILL_THRESHOLDS.length - 1];
  for (let i = 0; i < top; i++) {
    state.clock.t = i * 60;
    expect(L.markSkill(state, events, "scouting")).toBe(true);
    expect(L.markSkill(state, events, "scouting")).toBe(false);
  }
  // the F cap holds the rank at 2 though the marks earn the top
  expect(state.party.sheet.skills.scouting).toEqual({ rank: 2, marks: top });
  state.party.rank = "E";
  L.refreshSkills(state, events);
  expect(state.party.sheet.skills.scouting.rank).toBe(3);
  state.party.rank = "B";
  L.refreshSkills(state, events);
  expect(state.party.sheet.skills.scouting.rank).toBe(5);
  expect(L.markSkill(state, events, "cooking")).toBe(false);
  expect(L.markSkill(state, events, "blades", 99)).toBe(true);
  expect(L.markSkill(state, events, "blades", 99)).toBe(false);
  expect(L.markSkill(state, events, "blades")).toBe(true);
  expect(L.markSkill(state, events, "blades", 99)).toBe(false);
  expect(L.markSkill(state, events, "blades")).toBe(false);
  const clean = L.cleanSheet(state.party.sheet);
  expect(clean.skillUses).toEqual(state.party.sheet.skillUses);
});

test("rest with earned marks is identical across advance chunks", () => {
  const a = L.newWorld({ seed: "skill-rest-chunks" });
  const b = L.newWorld({ seed: "skill-rest-chunks" });
  for (const w of [a, b]) {
    w.state.party.hp = 1;
    L.campParty(w.state, 8);
  }
  L.advance(a.state, a.grid, 480);
  for (let i = 0; i < 8 && !b.state.pause; i++) L.advance(b.state, b.grid, 60);
  expect(b.state).toEqual(a.state);
  expect(a.state.party.sheet.skills.healing.marks).toBeGreaterThan(0);
});
