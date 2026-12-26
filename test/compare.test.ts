// An item against what is worn now (src/game/compare.ts).
import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { compareItem } from "../src/game/compare";

const world = (): any => {
  const st = (L.newWorld({ seed: "cmp", lang: "en" }) as any).state;
  for (const s of L.WORN_SLOTS as string[]) st.party.kit.worn[s] = null;
  return st;
};
const item = (id: string, base: string, q = 1, more = {}): any => ({ id, base, q, known: true, ...more });
const diff = (c: any, k: string, id?: string) => c.diffs.find((d: any) => d.k === k && (!id || d.id === id));

test("a weapon against the one in hand: the strike, the other skill's rank and the weight", () => {
  const st = world();
  st.party.kit.worn.weapon = item("a", "sword");
  st.party.sheet.skills.blades = { rank: 1, marks: 0 };
  const mace = item("b", "mace", 2);
  const c = compareItem(st, "hero", mace)!;
  expect(c.worn.map((x) => x.id)).toEqual(["a"]);
  const S = (x: any) => L.itemStats(x) as any;
  expect(diff(c, "atk")).toMatchObject({ now: Math.round(S(st.party.kit.worn.weapon).atk * 100) / 100, next: Math.round(S(mace).atk * 100) / 100 });
  expect(diff(c, "skill")).toMatchObject({ next: 0, good: false });
  expect(diff(c, "weight").good).toBe(S(mace).weight < S(st.party.kit.worn.weapon).weight); // lighter is better
});
test("a two-handed weapon is weighed against both hands", () => {
  const st = world();
  st.party.kit.worn.weapon = item("a", "sword");
  st.party.kit.worn.offhand = item("s", "shield");
  const c = compareItem(st, "hero", item("b", "halberd"))!;
  expect(c.worn.map((x) => x.id)).toEqual(["a", "s"]);
  expect(diff(c, "armour")).toMatchObject({ next: 0, good: false });
});
test("a shield while both hands are taken is said to be blocked", () => {
  const st = world();
  st.party.kit.worn.weapon = item("a", "halberd");
  expect(compareItem(st, "hero", item("s", "shield"))!.blocked).toBe(true);
});
test("an empty place: everything is a gain, and nothing comes off", () => {
  const c = compareItem(world(), "hero", item("b", "boots"))!;
  expect(c.worn).toHaveLength(0);
  expect(c.diffs.filter((d) => d.k !== "weight").every((d) => d.good)).toBe(true);
});
test("an unrecognised worn piece keeps its numbers to itself; a flask and an unknown item are not compared", () => {
  const st = world();
  st.party.kit.worn.boots = item("a", "boots", 2, { known: false });
  expect(compareItem(st, "hero", item("b", "boots"))!.hidden).toBe(true);
  expect(compareItem(st, "hero", item("c", "draught"))).toBeNull();
  expect(compareItem(st, "hero", item("d", "boots", 1, { known: false }))).toBeNull();
});
