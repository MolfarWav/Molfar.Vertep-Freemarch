// What a choice may cost, said before it is made (src/game/stakes.ts).
import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { haggleOdds, inTen, retreatCost, stakesOf } from "@/game/stakes";

function world(pause: any) {
  const { state: st, grid } = L.newWorld({ seed: "stakes", lang: "en" });
  st.party.purse = 100;
  st.party.hp = st.party.hpMax;
  st.pause = { t: st.clock.t, strength: 4, terrain: "plains", ...pause };
  return { st, grid };
}

test("a chance is said in tenths, and never as sure when it is not", () => {
  expect([0, 0.01, 0.42, 0.99, 1].map(inTen)).toEqual([0, 1, 4, 9, 10]);
});

test("the run's chance is the run's own roll", () => {
  const { st } = world({ kind: "robbers", size: 3 });
  const said = stakesOf(st, false, 0.5).flee.chance!;
  let won = 0;
  const N = 600;
  for (let i = 0; i < N; i++) {
    const s = structuredClone(st);
    s.rngN = i * 7;
    s.clock.t += i;
    if ((L.resolve(s, null, "flee").result as any).ok) won += 1;
  }
  expect(Math.abs(won / N - said)).toBeLessThan(0.08);
});

test("a lost quick fight takes what the button said", () => {
  const { st, grid } = world({ kind: "robbers", size: 3, strength: 9 });
  const said = stakesOf(st, false, 0.1).fight;
  for (let i = 0; i < 80; i++) {
    const s = structuredClone(st);
    s.rngN = i * 11;
    const f = (L.resolve(s, grid, "fight").result as any).fight;
    if (f.band !== "miss") continue;
    expect(-f.dPurse).toBe(said.coins!);
    expect(-f.dHp).toBe(said.hp!);
    return;
  }
  throw new Error("no lost fight in 80 rolls");
});

test("to the end, a lost fight is death and the purse is not counted", () => {
  const { st } = world({ kind: "robbers", size: 3 });
  const s = stakesOf(st, true, 0.5);
  expect(s.fight.death).toBe(true);
  expect(s.battle.death).toBe(true);
  expect(s.fight.coins).toBeUndefined();
});

test("a lord's guards mean the jail, a caravan is lost with the run", () => {
  expect(stakesOf(world({ kind: "robbers", size: 3, guards: "" }).st, false, 0.5).battle.jail).toBe(true);
  expect(stakesOf(world({ kind: "robbers", size: 3, escort: "e" }).st, false, 0.5).flee.wagon).toBe(true);
});

test("hiding from a raid may cost a share of the purse", () => {
  const { st } = world({ kind: "raid", place: "p1" });
  expect(stakesOf(st, false, 0.5).hide).toEqual({ night: true, coins: Math.ceil(100 * L.RULES.raidHide.frac) });
});

test("a retreat and a haggle say their price", () => {
  const { st } = world({ kind: "robbers", size: 3 });
  expect(retreatCost(st)).toEqual({ coins: 20, cargo: false, wagon: false });
  const h = haggleOdds(st);
  expect(h.chance).toBe(L.rollChance(L.RULES.shop.haggle, L.checkMod(st.party.sheet, "haggling")));
  expect(h.worse).toBe(5);
});
