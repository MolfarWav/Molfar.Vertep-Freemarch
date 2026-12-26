// The price of a walk shown before it starts (src/game/trip.ts,  and).
import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { DANGER_FROM, tripTo } from "@/game/trip";

function world() {
  const { state: st, grid } = L.newWorld({ seed: "trip", lang: "en" });
  const town = L.placeById(st, st.guild.place);
  const goal = st.places.filter((p: any) => p.kind === "village").find((p: any) => L.planPath(st, grid, [p.x, p.y])?.path.length);
  return { st, grid, town, goal };
}

test("the walk costs what the walk itself will take", () => {
  const { st, grid, goal } = world();
  const trip = tripTo(st, grid, [goal.x, goal.y])!;
  const plan = L.planPath(st, grid, [goal.x, goal.y]);
  expect(trip.minutes).toBe(plan.minutes);
  expect(trip.path).toEqual(plan.path);
  expect(trip.danger).toBeGreaterThanOrEqual(0);
  expect(trip.danger).toBeLessThan(DANGER_FROM.length);
});

test("a road through land nobody has seen is a guess, and the card gives nothing away", () => {
  const { st, grid, goal } = world();
  const hidden = tripTo(st, grid, [goal.x, goal.y])!;
  expect(hidden.guess).toBe(true);
  st.seen = st.seen.map((row: string) => "1".repeat(row.length));
  expect(tripTo(st, grid, [goal.x, goal.y])!.guess).toBe(false);
});

test("the meals on the way are counted, and a short supply is said", () => {
  const { st, grid, goal } = world();
  st.party.ate = st.clock.t - (L.RULES.rations.every * 60 - 1); // the next meal is due in a minute
  st.party.rations = 0;
  const hungry = tripTo(st, grid, [goal.x, goal.y])!;
  expect(hungry.rations).toBeGreaterThanOrEqual(L.partyHeads(st));
  expect(hungry.short).toBe(true);
  st.party.rations = 60;
  expect(tripTo(st, grid, [goal.x, goal.y])!.short).toBe(false);
});

test("the place the party stands in costs nothing", () => {
  const { st, grid } = world();
  const here = tripTo(st, grid, [st.party.at[0], st.party.at[1]])!;
  expect(here.path).toEqual([]);
  expect(here.minutes).toBe(0);
  expect(here.danger).toBe(0);
});
