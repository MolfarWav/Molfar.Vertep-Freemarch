import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as R from "../plugins/realm/plugin.js";

const SRC = readFileSync(join(import.meta.dir, "../plugins/realm/plugin.js"), "utf8");
const first = (st: any) => Object.fromEntries(st.matters.map((m: any) => [m.id, { opt: m.options.find((o: any) => R.canPay(st, o)).id, mode: "office" }]));
function play(seed: string, turns: number) {
  const st: any = R.newGame(seed);
  const trail: string[] = [];
  for (let i = 0; i < turns && !st.fallen; i++) {
    R.dawn(st);
    trail.push(JSON.stringify(R.resolve(st, first(st))));
    R.dusk(st);
  }
  return { st, trail };
}

describe("the sandbox can run it", () => {
  test("no imports and no Unicode property escapes", () => {
    expect(SRC).not.toMatch(/^\s*import\s/m);
    expect(SRC).not.toMatch(/\\p\{/);
    expect(SRC).not.toMatch(/Math\.random|Date\.now/);
  });
});

describe("dice", () => {
  test("bands meet at 5, 7 and 10", () => {
    expect([2, 5, 6, 7, 8, 10, 11, 15].map(R.bandOf)).toEqual(["miss", "miss", "nobut", "nobut", "yesbut", "yesbut", "full", "full"]);
  });
  test("odds of the four bands add up to one for any modifier", () => {
    for (const mod of [-3, 0, 2, 6]) {
      const o = R.bandOdds(mod);
      expect(o.miss + o.nobut + o.yesbut + o.full).toBeCloseTo(1, 9);
    }
    expect(R.bandOdds(3).full).toBeGreaterThan(R.bandOdds(0).full);
  });
  test("the same seed replays the same reign, another seed does not", () => {
    expect(play("a", 12).trail).toEqual(play("a", 12).trail);
    expect(play("a", 12).trail).not.toEqual(play("b", 12).trail);
  });
});

describe("a world a model wrote is clamped", () => {
  const st: any = R.cleanRealm(
    {
      res: { wealth: { name: "Gold", val: 99999 }, sway: { val: -50 } },
      ruler: { name: "X".repeat(500), skills: { force: 99, wealth: 99, sway: 99, intrigue: 99, lore: 99 } },
      people: Array.from({ length: 30 }, () => ({ name: "A\u0000B", skill: { force: 9999 }, loyalty: 999, drive: 77 })),
      fronts: Array.from({ length: 20 }, () => ({ size: 1000, power: 1000, stance: -1000, clock: 1000 })),
      offices: [{ domain: "force", holder: "nobody" }],
      holdings: Array.from({ length: 50 }, () => ({})),
    },
    "s",
  );
  test("numbers stay inside the starting ranges", () => {
    expect(st.res.wealth.val).toBe(90);
    expect(st.res.wealth.name).toBe("Gold");
    expect(st.res.sway.val).toBe(10);
    expect(Object.values(st.ruler.skills).reduce((a: number, b: any) => a + b, 0)).toBeLessThanOrEqual(8);
    expect(st.ruler.name.length).toBe(60);
  });
  test("lists are cut and every entry is within its budget", () => {
    expect(st.people.length).toBe(8);
    expect(st.fronts.length).toBe(6);
    expect(st.holdings.length).toBe(2);
    for (const p of st.people) {
      expect(p.skill.force).toBe(4);
      expect(p.loyalty).toBe(6);
      expect(p.drive).toBe(3);
      expect(p.name).toBe("A B");
    }
    for (const f of st.fronts) expect([f.size, f.power, f.stance, f.clock]).toEqual([8, 3, -6, 2]);
    expect(st.offices.find((o: any) => o.domain === "force").holder).toBeNull();
  });
  test("garbage instead of a world still gives a playable state", () => {
    const g: any = R.cleanRealm("nonsense", "");
    R.dawn(g);
    expect(g.matters.length).toBeGreaterThanOrEqual(2);
  });
});

describe("a turn", () => {
  test("dawn puts two to four matters, each with an option the ruler can take", () => {
    const st: any = R.newGame("t1");
    const { matters } = R.dawn(st);
    expect(matters.length).toBeGreaterThanOrEqual(2);
    expect(matters.length).toBeLessThanOrEqual(5);
    for (const m of matters) expect(m.options.some((o: any) => R.canPay(st, o))).toBe(true);
  });
  test("a matter left without an order is decided by the court", () => {
    const st: any = R.newGame("t2");
    R.dawn(st);
    const res = R.resolve(st, {});
    expect(res.every((x: any) => x.court)).toBe(true);
    expect(st.matters).toEqual([]);
  });
  test("an option the chest cannot pay is refused, not taken on credit", () => {
    const st: any = R.newGame("t3");
    R.dawn(st);
    st.res.wealth.val = 0;
    const m = st.matters.find((x: any) => x.options.some((o: any) => o.cost.wealth));
    if (!m) return;
    const o = m.options.find((x: any) => x.cost.wealth);
    const res = R.resolve(st, { [m.id]: { opt: o.id, mode: "office" } });
    expect(res.find((x: any) => x.matter === m.id).refused).toBe("cannot-pay");
    expect(st.res.wealth.val).toBe(0);
  });
  test("only two deeds in person fit in a turn; a third falls back to an office", () => {
    const st: any = R.newGame("t4");
    R.dawn(st);
    const deed = (id: string) => ({ id, kind: "x", options: [{ id: "go", cost: {}, check: "force", hard: 0, modes: ["office", "deed"], win: [], part: [], lose: [] }], fallback: [] });
    st.matters = [deed("a"), deed("b"), deed("c")];
    const res = R.resolve(st, { a: { opt: "go", mode: "deed" }, b: { opt: "go", mode: "deed" }, c: { opt: "go", mode: "deed" } });
    expect(res.map((x: any) => x.mode)).toEqual(["deed", "deed", "office"]);
  });
  test("a companion at the ruler's side helps a deed, wounds hinder it", () => {
    const st: any = R.newGame("t5");
    st.ruler.skills.force = 2;
    st.people = [{ id: "p1", name: "B", skill: { force: 3, wealth: 0, sway: 0, intrigue: 0, lore: 0 }, loyalty: 3, drive: 1, circle: true }];
    expect(R.modFor(st, "force", "deed")).toBe(3);
    st.ruler.wounds = [{ turns: 3 }];
    expect(R.modFor(st, "force", "deed")).toBe(2);
    st.people[0].loyalty = 0;
    expect(R.modFor(st, "force", "deed")).toBe(1);
  });
  test("a seat that is not open yet, or empty, checks at minus one", () => {
    const st: any = R.newGame("t6");
    expect(st.rank).toBe(0);
    expect(R.modFor(st, "force", "office")).toBe(-1);
    st.rank = 1;
    expect(R.modFor(st, "force", "office")).toBe(3);
  });
});

describe("falling", () => {
  test("a third wound kills", () => {
    const st: any = R.newGame("f1");
    R.dawn(st);
    st.ruler.wounds = [{ turns: 4 }, { turns: 4 }];
    st.ruler.skills.force = -20; // a certain miss
    st.matters = [{ id: "a", kind: "x", options: [{ id: "go", cost: {}, check: "force", hard: 0, modes: ["deed"], win: [], part: [], lose: [] }], fallback: [] }];
    R.resolve(st, { a: { opt: "go", mode: "deed" } });
    expect(st.fallen.how).toBe("killed");
    expect(R.dawn(st).matters).toEqual([]);
  });
  test("no sway left: deposed; no force left: defeated", () => {
    const a: any = R.newGame("f2");
    R.dawn(a);
    a.res.sway.val = 0;
    expect(R.dusk(a).fallen.how).toBe("deposed");
    const b: any = R.newGame("f3");
    R.dawn(b);
    b.res.force.val = R.RULES.routAt;
    expect(R.dusk(b).fallen.how).toBe("defeated");
  });
  test("a hostile front that fills its clock strikes and starts again stronger", () => {
    const st: any = R.newGame("f4");
    R.dawn(st);
    const f = st.fronts.find((x: any) => x.stance === null);
    const before = { force: st.res.force.val, power: f.power };
    f.clock = f.size;
    const { facts } = R.dusk(st);
    expect(facts.some((x: any) => x.kind === "front-struck")).toBe(true);
    expect(st.res.force.val).toBeLessThan(before.force);
    expect(f.clock).toBe(0);
    expect(f.power).toBe(before.power + 1);
  });
  test("the world stays: someone loyal can go on, a rank lower, with half the chest", () => {
    const st: any = R.newGame("f5");
    R.dawn(st);
    st.rank = 2;
    st.res.wealth.val = 100;
    st.people[0].loyalty = 5;
    st.res.sway.val = 0;
    R.dusk(st);
    const heir = R.heirs(st)[0];
    expect(heir).toBe(st.people[0].id);
    const name = st.people[0].name;
    expect(R.succeed(st, heir)).toBe(true);
    expect([st.fallen, st.reign, st.rank, st.res.wealth.val, st.ruler.name]).toEqual([null, 2, 1, 50, name]);
    expect(st.people.some((p: any) => p.id === heir)).toBe(false);
    expect(R.dawn(st).matters.length).toBeGreaterThan(0);
  });
});

describe("rising and names", () => {
  test("the next rank comes when sway, holdings and backing are all there", () => {
    const st: any = R.newGame("r1");
    R.dawn(st);
    st.res.sway.val = 60;
    expect(R.nextRank(st).ready).toBe(false);
    st.holdings.push({ id: "hx", name: "Second" });
    expect(R.nextRank(st).ready).toBe(true);
    const cool = st.fronts.filter((f: any) => f.stance != null).map((f: any) => f.stance);
    expect(R.dusk(st).rose).toBe(true);
    expect(st.rank).toBe(1);
    expect(st.fronts.filter((f: any) => f.stance != null).map((f: any) => f.stance).every((s: number, i: number) => s < cool[i])).toBe(true);
  });
  test("a deed of one kind repeated three times becomes a name", () => {
    const st: any = R.newGame("r2");
    R.dawn(st);
    R.applyEffects(st, [["tally", "generous"], ["tally", "generous"], ["tally", "generous"]]);
    R.dusk(st);
    expect(st.ruler.marks).toEqual(["generous"]);
    const p = st.people[0];
    const was = p.loyalty;
    R.applyEffects(st, [["loy", p.id, 1]]);
    expect(p.loyalty).toBe(Math.min(10, was + 2));
  });
  test("a broken promise costs loyalty and sway and is remembered", () => {
    const st: any = R.newGame("r3");
    R.dawn(st);
    st.promises = [{ amount: 9999, due: st.turn + 1 }];
    const loy = st.people.map((p: any) => p.loyalty);
    const { facts } = R.dawn(st);
    expect(facts.some((f: any) => f.kind === "promise-broken")).toBe(true);
    expect(st.ruler.tally.oathbreaker).toBe(1);
    expect(st.people.every((p: any, i: number) => p.loyalty < loy[i])).toBe(true);
  });
});

describe("long runs keep the state sane", () => {
  test("300 turns across seeds: every number stays in range, the state stays small", () => {
    for (const seed of ["l1", "l2", "l3", "l4", "l5", "l6"]) {
      const { st } = play(seed, 300);
      for (const k of R.RES) {
        expect(st.res[k].val).toBeGreaterThanOrEqual(0);
        expect(st.res[k].val).toBeLessThanOrEqual(R.RULES.resCap);
      }
      for (const p of st.people) expect(Math.abs(p.loyalty)).toBeLessThanOrEqual(10);
      for (const f of st.fronts) expect(f.clock).toBeLessThanOrEqual(f.size);
      expect(JSON.stringify(st).length).toBeLessThan(200_000);
    }
  });
});
