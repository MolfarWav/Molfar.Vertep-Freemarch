// The places of a settlement (src/game/town.ts): the list by quarter, and the walk to a building of
// any quarter that opens its card, or the guild's board, at the door.
import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as T from "../plugins/town/plugin.js";
import { closeGuild, game } from "@/game/store";
import { enterTown, goToPlace, leaveTown, showPlaces, town, townPlaces, townWalking, walkTo } from "@/game/town";

setDefaultTimeout(60_000);
const built = L.newWorld({ seed: "places" }) as any;
const real = { fetch: globalThis.fetch, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
const puts: string[] = [];
beforeAll(() => {
  globalThis.fetch = (async (url: any, o: any) => {
    if (o?.method === "PUT" && String(url).includes("/town/")) puts.push(String(o.body));
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  // a frame a millisecond, each as long as a frame may count
  let now = performance.now();
  globalThis.requestAnimationFrame = ((fn: FrameRequestCallback) => setTimeout(() => fn((now += 500)), 1)) as any;
  globalThis.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as any;
});
afterAll(() => void Object.assign(globalThis, { fetch: real.fetch, requestAnimationFrame: real.raf, cancelAnimationFrame: real.caf }));
afterEach(async () => {
  leaveTown();
  closeGuild();
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  game().st = null as any;
});
async function visit() {
  const g = game();
  g.st = JSON.parse(JSON.stringify(built.state));
  g.grid = built.grid;
  g.encounter = null;
  g.st.pause = null;
  g.st.party.rest = null;
  g.st.party.path = [];
  g.st.band.cooldown = 1e8;
  const place = g.st.places.find((p: any) => p.id === g.st.guild.place);
  g.st.party.at = [place.x, place.y];
  puts.length = 0;
  await enterTown(place);
  return town()!;
}
const arrive = async () => {
  for (let n = 0; n < 4000 && (townWalking() || town()?.goal); n++) await new Promise((r) => setTimeout(r, 1));
};

test("the list has every quarter, the party's own first, the guild once, and no family's house", async () => {
  const t = await visit();
  const list = townPlaces(t);
  expect(list.map((q) => q.quarter).sort()).toEqual(t.graph.quarters.map((q: any) => q.id).sort());
  expect(list[0].quarter).toBe(t.quarter);
  const kinds = list.flatMap((q) => q.places.map((p) => p.kind));
  expect(kinds.filter((k) => k === "guild")).toHaveLength(1);
  for (const k of ["house", "cottage", "farmhouse", "barn", "hayloft", "coop", "gazebo"]) expect(kinds).not.toContain(k);
  expect(puts).toHaveLength(1); // reading the other quarters' plans saves none of them
});
test("a place of another quarter: the party walks there and its card opens at the door", async () => {
  const t = await visit();
  const far = townPlaces(t).at(-1)!;
  expect(far.quarter).not.toBe(t.quarter);
  const to = far.places[0];
  showPlaces(true);
  goToPlace(far.quarter, to.id);
  expect(town()!.places).toBe(false);
  await arrive();
  expect(town()!.quarter).toBe(far.quarter);
  expect(town()!.card).toEqual({ building: to.id });
  const b = town()!.plan.buildings.find((x: any) => x.id === to.id);
  expect(T.findPath(town()!.plan, town()!.walk.at, b.door)).toHaveLength(0);
});
test("the guild's board opens at its door, and a walk elsewhere forgets it", async () => {
  const t = await visit();
  const q = townPlaces(t).find((x) => x.places.some((p) => p.kind === "guild"))!;
  const hall = q.places.find((p) => p.kind === "guild")!;
  goToPlace(q.quarter, hall.id, "board");
  expect(game().guildOpen).toBe(false);
  await arrive();
  expect(game().guildOpen).toBe(true);
  closeGuild();
  leaveTown();
  const again = await visit();
  goToPlace(q.quarter, hall.id, "board");
  walkTo(T.nearestWalk(again.plan, again.walk.at) as [number, number]);
  await arrive();
  expect(game().guildOpen).toBe(false);
  expect(town()!.card).toBeNull();
});
