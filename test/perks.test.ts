import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const copy = (value: any) => JSON.parse(JSON.stringify(value));
test("catalogue has every named perk and stays disabled until its hook exists", () => {
  expect(L.PERKS.length).toBe(101);
  expect(new Set(L.PERKS.map((p: any) => p.id)).size).toBe(101);
  expect(L.PERKS.every((p: any) => p.name.en && p.name.uk && p.line.en && p.line.uk)).toBe(true);
  // a ready active is one the grid battle can use (`BATTLE_ACTIVES`, test/battle-skills.test.ts) or a world active the
  // Hero screen uses (`WORLD_ACTIVES`, test/world-actives.test.ts)
  expect(L.PERKS.filter((p: any) => p.ready && p.kind === "active").every((p: any) => p.where === "battle" || L.WORLD_ACTIVES.includes(p.id))).toBe(true);
  expect(L.PERKS.filter((p: any) => p.skill === "haggling" && p.id === "buy_them_off")[0].where).toBe("battle");
});

test("one ready passive per eligible pair, and active perks follow rank", () => {
  const { state } = L.newWorld({ seed: "perks" });
  const a = L.PERKS.find((p: any) => p.id === "riposte");
  const b = L.PERKS.find((p: any) => p.id === "cleave");
  const active = L.PERKS.find((p: any) => p.id === "lunge");
  const original = [a.ready, b.ready, active.ready];
  a.ready = false; b.ready = false; active.ready = false;
  expect(L.choosePerk(state, "riposte").error).toBe("bad perk");
  const atThree = copy(state.party.sheet);
  atThree.skills.blades.rank = 3;
  expect(L.learnedPerks(atThree)).toContain("lunge"); // learned even before its action is implemented
  try {
    a.ready = true;
    expect(L.choosePerk(state, "riposte").error).toBe("pair unavailable");
    a.ready = b.ready = active.ready = true;
    expect(L.choosePerk(state, "riposte").error).toBe("rank");
    state.party.sheet.skills.blades.rank = 2;
    expect(L.choosePerk(state, "riposte").ok).toBe(true);
    expect(L.choosePerk(state, "cleave").error).toBe("already chosen");
    expect(L.learnedPerks(state.party.sheet)).not.toContain("lunge");
    state.party.sheet.skills.blades.rank = 3;
    expect(L.learnedPerks(state.party.sheet)).toContain("lunge");
    const raw = copy(state.party.sheet);
    raw.perks = ["riposte", "cleave", "not_a_perk"];
    expect(L.cleanSheet(raw).perks).toEqual(["riposte"]);
    raw.skills.blades.rank = 1;
    expect(L.cleanSheet(raw).perks).toEqual([]);
  } finally { [a.ready, b.ready, active.ready] = original; }
});

test("a snapshot cannot create or replace a permanent choice", () => {
  const { state, grid } = L.newWorld({ seed: "perk-snapshot" });
  state.party.sheet.skills.blades.rank = 2;
  const raw = copy(state);
  raw.party.sheet.perks = ["riposte"];
  expect(L.mergeSnapshot(state, raw, grid).party.sheet.perks).toEqual([]);
  state.party.sheet.perks = ["riposte"];
  raw.party.sheet.perks = ["cleave"];
  expect(L.mergeSnapshot(state, raw, grid).party.sheet.perks).toEqual(["riposte"]);
});
