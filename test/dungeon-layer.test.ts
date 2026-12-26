// The page's dungeon layer (src/game/dungeon.ts): entering puts the floor on screen and pauses the world,
// closing keeps the party standing inside with its run saved, coming back goes on from there, a step into a wall says
// so in the log, and the way out at the first floor's entrance closes the screen.
import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as D from "../plugins/dungeon/plugin.js";
import { game } from "@/game/store";
import { closeDungeon, dungeon, dungeonKind, enterDungeon, halt, leave, nearby, stepBy, viewOf, walking, walkTo, wayOut } from "@/game/dungeon";
import { translate as t } from "@/lib/i18n";

setDefaultTimeout(120_000);
const built = L.newWorld({ seed: "dungeon-layer" });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

/** the page holds a world where the party stands on a known dungeon's entrance */
function atDungeon() {
  const g = game();
  g.st = clone(built.state);
  g.grid = built.grid;
  g.encounter = null;
  const st = g.st;
  st.band.cooldown = 1e8;
  st.pause = null;
  st.party.rest = null;
  st.speed = 1;
  const place = st.places.find((p: any) => p.kind === "dungeon");
  if (!place) throw new Error("the test world has no dungeon");
  place.found = true;
  st.party.at = [place.x, place.y];
  return { g, st, place };
}
// the four steps from where the party stands; the first that the floor's plan calls a wall
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function wallBeside(): number[] | null {
  const d = dungeon()!;
  for (const [dx, dy] of DIRS) {
    const x = d.run.at[0] + dx, y = d.run.at[1] + dy;
    const res = D.step(clone(d.plan), clone(d.run), [x, y], { scouting: 0, thievery: 0 }, {});
    if (!res.ok && res.error === "wall") return [dx, dy];
  }
  return null;
}

// the layer saves the world as it goes: the engine's answer is a plain yes here
const realFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = (async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
});
afterAll(() => void (globalThis.fetch = realFetch));
afterEach(async () => {
  if (dungeon()) closeDungeon();
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); // a save in hand ends before the world goes
  const g = game();
  g.st = null as any;
  g.encounter = null;
});

describe("the dungeon layer of the page", () => {
  test("only a dungeon is entered, and only standing on it", () => {
    expect(dungeonKind("dungeon")).toBe(true);
    expect(dungeonKind("ruins")).toBe(false);
    const { st, place } = atDungeon();
    st.party.at = [place.x + 2, place.y];
    enterDungeon(place);
    expect(dungeon()).toBeNull();
    enterDungeon({ ...place, kind: "ruins" });
    expect(dungeon()).toBeNull();
  });

  test("entering shows the first floor, says where the party is and stops the world's clock", () => {
    const { st, place } = atDungeon();
    enterDungeon(place);
    const d = dungeon();
    expect(d).not.toBeNull();
    expect(d!.plan.floor).toBe(1);
    expect(d!.run).toBeTruthy();
    expect(d!.log[0]).toEqual({ text: t("dg.in", { name: place.name }), tone: "info" });
    expect(st.speed).toBe(0); // nothing else runs while the party is underground
    // the run is kept in the world's slot for the place
    expect(st.dungeons[place.id].runs[1]).toBe(d!.run);
    expect(walking()).toBe(false);
    expect(halt()).toBe(false); // no walk to stop
  });

  test("closing keeps the run; coming back goes on from the same cell", () => {
    const { st, place } = atDungeon();
    enterDungeon(place);
    const d = dungeon()!;
    const nb = nearby(d, viewOf(d));
    expect(nb.entrance).toBe(true);
    const at = [...d.run.at];
    closeDungeon();
    expect(dungeon()).toBeNull();
    expect(st.dungeons[place.id].runs[1].at).toEqual(at);
    enterDungeon(place);
    expect(dungeon()!.run.at).toEqual(at);
    expect(dungeon()!.run).toBe(st.dungeons[place.id].runs[1]);
  });

  test("a step into a wall goes nowhere and the log says why", () => {
    const { place } = atDungeon();
    enterDungeon(place);
    const dir = wallBeside();
    if (!dir) return; // an entrance with open ground on every side: nothing to check on this seed
    const at = [...dungeon()!.run.at];
    stepBy(dir[0], dir[1]);
    expect(dungeon()!.run.at).toEqual(at);
    expect(dungeon()!.log.at(-1)).toEqual({ text: t("dg.err.wall"), tone: "bad" });
  });

  test("the way out at the first floor's entrance closes the screen", () => {
    const { place } = atDungeon();
    enterDungeon(place);
    expect(nearby(dungeon()!, viewOf(dungeon()!)).entrance).toBe(true);
    leave();
    expect(dungeon()).toBeNull();
  });

  test("away from the entrance the way out is known and counted; walking it leads back to the entrance", async () => {
    const { place } = atDungeon();
    enterDungeon(place);
    const d = dungeon()!;
    expect(wayOut(d)).toBeNull(); // at the entrance the button to leave is there already
    const step = DIRS.find(([dx, dy]) => {
      stepBy(dx, dy);
      return !nearby(d, viewOf(d)).entrance;
    });
    expect(step).toBeDefined();
    const out = wayOut(d)!;
    expect(out.minutes).toBe(out.path.length * D.RULES.minutes.step);
    expect(out.path.at(-1)).toEqual(d.plan.entry);
    walkTo(d.plan.entry);
    for (let n = 0; n < 40 && walking(); n++) await new Promise((r) => setTimeout(r, 25));
    expect(nearby(d, viewOf(d)).entrance).toBe(true);
    expect(dungeon()).not.toBeNull(); // leaving is the player's own press
  });
});
