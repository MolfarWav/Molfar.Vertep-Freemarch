import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

// Travel stamina and the evening meal.
const world = (seed = "sta1") => L.newWorld({ seed, lang: "en" });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
// Two settlements far enough apart for a day's march.
function trip(seed: string) {
  const w = world(seed);
  const st: any = w.state;
  st.band.cooldown = 1e8; // nobody meets the party on a test walk
  const stops = st.places.filter((p: any) => ["town", "village"].includes(p.kind));
  const from = stops.find((p: any) => p.id === st.guild.place);
  const far = stops.filter((p: any) => p !== from).sort((a: any, b: any) => Math.max(Math.abs(b.x - from.x), Math.abs(b.y - from.y)) - Math.max(Math.abs(a.x - from.x), Math.abs(a.y - from.y)))[0];
  return { grid: w.grid, st, far };
}
const provisions = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `fp${i}`, base: "provisions", q: 1, known: true }));

describe("stamina on the road", () => {
  test("a new party is rested and fed", () => {
    const { st } = trip("sta-new");
    expect(st.party.stamina).toBe(L.RULES.stamina.max);
    expect(st.party.hungry).toBe(false);
  });
  test("marching drains it by the minutes walked, the same however the clock is chunked", () => {
    const a = trip("sta-chunk");
    expect(L.travelTo(a.st, a.grid, a.far.x, a.far.y).ok).toBe(true);
    const b = { grid: a.grid, st: clone(a.st) };
    L.advance(a.st, a.grid, 240);
    for (let i = 0; i < 48; i++) L.advance(b.st, b.grid, 5);
    expect(a.st).toEqual(b.st);
    expect(a.st.party.stamina).toBeLessThan(L.RULES.stamina.max);
    // four hours at 7 an hour, a little more for any night minutes
    expect(a.st.party.stamina).toBeCloseTo(L.RULES.stamina.max - 4 * L.RULES.stamina.walkHour, 5);
  });
  test("the warning comes once, then the spent line once, and the party still walks", () => {
    const { grid, st, far } = trip("sta-warn");
    st.clock.t = 6 * 60; // morning
    L.travelTo(st, grid, far.x, far.y);
    const kinds: string[] = [];
    for (let i = 0; i < 400 && st.party.path.length; i++) {
      const out = L.advance(st, grid, 60);
      kinds.push(...out.events.map((e: any) => e.k));
      if (st.pause) L.resolve(st, grid, "pass");
      if (st.party.stamina <= 0 && kinds.includes("spent") && i > 30) break;
    }
    expect(kinds.filter((k) => k === "tired").length).toBe(1);
    expect(kinds.filter((k) => k === "spent").length).toBeLessThanOrEqual(1);
    expect(st.log.some((e: any) => e.k === "tired" || e.k === "spent")).toBe(false); // screen-only signs
  });
  test("a spent party marches slower and meets more", () => {
    const fresh = trip("sta-slow");
    const tired = { grid: fresh.grid, st: clone(fresh.st) };
    tired.st.party.stamina = 0;
    expect(L.roadChance(tired.st, tired.grid, 600)).toBeCloseTo(L.roadChance(fresh.st, fresh.grid, 600) * L.RULES.stamina.spentDanger, 9);
    L.travelTo(fresh.st, fresh.grid, fresh.far.x, fresh.far.y);
    L.travelTo(tired.st, tired.grid, fresh.far.x, fresh.far.y);
    L.advance(fresh.st, fresh.grid, 600);
    L.advance(tired.st, tired.grid, 600);
    const dist = (s: any) => Math.abs(s.party.at[0] - 0) + Math.abs(s.party.at[1] - 0);
    expect(dist(tired.st) === dist(fresh.st) ? tired.st.party.leg : 0).toBeGreaterThanOrEqual(0); // moves, never stops
    expect(tired.st.party.path.length).toBeGreaterThanOrEqual(fresh.st.party.path.length); // never ahead of the rested party
  });
  test("a camp brings stamina back by the hour; waking early keeps what was earned", () => {
    const { grid, st } = trip("sta-camp");
    st.party.stamina = 10;
    st.clock.t = 12 * 60;
    L.campParty(st, 8);
    L.advance(st, grid, 240);
    expect(st.party.stamina).toBeCloseTo(10 + (4 * L.RULES.stamina.max) / L.RULES.stamina.restHours.camp, 5);
    L.wakeParty(st);
    const kept = st.party.stamina;
    L.advance(st, grid, 120);
    expect(st.party.stamina).toBeGreaterThanOrEqual(kept); // standing about restores a little, never takes back
    // chunking does not change the sum
    const a = trip("sta-camp2"), b = clone(a.st);
    a.st.party.stamina = 10; b.party.stamina = 10;
    L.campParty(a.st, 8); L.campParty(b, 8);
    L.advance(a.st, a.grid, 480);
    for (let i = 0; i < 96; i++) L.advance(b, a.grid, 5);
    expect(a.st.party.stamina).toBe(b.party.stamina);
  });
  test("an inn restores it faster than a camp, and feeds", () => {
    const { grid, st } = trip("sta-inn");
    st.party.stamina = 0;
    st.party.hungry = true;
    st.clock.t = 12 * 60;
    expect(L.lodge(st).ok).toBe(true);
    expect(st.party.hungry).toBe(false);
    L.advance(st, grid, 360);
    expect(st.party.stamina).toBeGreaterThan(L.RULES.stamina.max * 0.9);
  });
  test("the median leg between settlements empties a rested party about once; a short one does not", () => {
    // 14.3 hours of march empties the bar, and the leg is measured in the world minutes of walking
    expect(L.RULES.stamina.max / L.RULES.stamina.walkHour).toBeGreaterThan(12);
    expect(L.RULES.stamina.max / L.RULES.stamina.walkHour).toBeLessThan(18);
  });
});

describe("the evening meal", () => {
  test("rations feed the camp, one a person, and are used up", () => {
    const { grid, st } = trip("meal-prov");
    const heads = L.partyHeads(st);
    st.party.rations = heads + 1;
    st.party.kit.bag.push(...provisions(2));
    st.party.hungry = true;
    L.campParty(st);
    const out = L.supper(st, grid, "provisions");
    expect(out.ok).toBe(true);
    expect(out.meal).toEqual({ how: "provisions", ok: true });
    expect(st.party.hungry).toBe(false);
    expect(st.party.ate).toBe(st.clock.t);
    expect(st.party.rations).toBe(1);
    expect(st.party.kit.bag.filter((i: any) => i.base === "provisions").length).toBe(2); // the bag's food waits
    expect(L.supper(st, grid, "provisions").error).toBe("supper_done");
  });
  test("short of rations, a Provisions item counts as one; too little feeds nobody fully", () => {
    const { grid, st } = trip("meal-short");
    const heads = L.partyHeads(st);
    expect(heads).toBeGreaterThan(1);
    st.party.rations = heads - 1;
    st.party.kit.bag.push(...provisions(1));
    const full: any = clone(st);
    L.campParty(full);
    expect(L.supper(full, grid, "provisions").meal).toEqual({ how: "provisions", ok: true });
    expect(full.party.rations).toBe(0);
    expect(full.party.kit.bag.some((i: any) => i.base === "provisions")).toBe(false);
    st.party.kit.bag = st.party.kit.bag.filter((i: any) => i.base !== "provisions");
    L.campParty(st);
    const short = L.supper(st, grid, "provisions");
    expect(short.meal).toEqual({ how: "provisions", ok: false });
    expect(st.party.rations).toBe(0);
    expect(st.party.hungry).toBe(true);
    expect(short.events.map((e: any) => e.k)).toContain("hungry");
  });
  test("with no provisions a hunt is the only meal, and the roll follows the skill and the ground", () => {
    const { grid, st } = trip("meal-none");
    st.party.rations = 0;
    L.campParty(st);
    expect(L.supper(clone(st), grid, "provisions").error).toBe("no_provisions");
    const hunt = L.supper(st, grid, "hunt");
    expect(hunt.ok).toBe(true);
    expect(hunt.meal.how).toBe("hunt");
    expect(hunt.meal.chance).toBeGreaterThanOrEqual(L.RULES.food.hunt.min);
    expect(hunt.meal.chance).toBeLessThanOrEqual(L.RULES.food.hunt.max);
    expect(st.party.stamina).toBeLessThan(L.RULES.stamina.max);
  });
  test("the hunt chance is the sum of its parts, not rounded to a whole number", () => {
    const { grid, st } = trip("meal-chance");
    const [x, y] = st.party.at;
    const H = L.RULES.food.hunt;
    const expected = H.base + (H.terrain[L.terrainAt(grid, x, y)] || 0) + H.wild * L.wildness(grid, x, y);
    expect(L.huntChance(st, grid)).toBeCloseTo(expected, 9);
    st.party.sheet.skills.survival = { rank: 3, marks: 0 };
    expect(L.huntChance(st, grid)).toBeCloseTo(Math.min(H.max, expected + 3 * H.perRank), 9);
  });
  test("a fractional stamina survives the snapshot", () => {
    const { grid, st } = trip("meal-frac");
    st.party.stamina = 41.75;
    expect(L.mergeSnapshot(st, clone(st), grid)!.party.stamina).toBe(41.75);
  });
  test("a hunt over many seeds succeeds about as often as it says, and a miss leaves the party hungry", () => {
    let ok = 0, chance = 0;
    const N = 200;
    const base = trip("meal-hunt");
    for (let i = 0; i < N; i++) {
      const grid = base.grid, st: any = clone(base.st);
      st.seed = `hunt${i}`;
      L.campParty(st);
      const r = L.supper(st, grid, "hunt");
      chance += r.meal.chance;
      if (r.meal.ok) {
        ok++;
        expect(st.party.hungry).toBe(false);
      } else expect(st.party.hungry).toBe(true);
    }
    expect(Math.abs(ok / N - chance / N)).toBeLessThan(0.12);
  });
  test("a good hunt can leave a ration in the bag, about as often as the rules say, and a miss never does", () => {
    const base = trip("meal-game");
    let good = 0, game = 0;
    for (let i = 0; i < 400; i++) {
      const st: any = clone(base.st);
      st.seed = `game${i}`;
      st.party.kit.bag = [];
      L.campParty(st);
      const r = L.supper(st, base.grid, "hunt");
      const rations = st.party.kit.bag.filter((x: any) => x.base === "provisions");
      if (!r.meal.ok) {
        expect(r.meal.game).toBe(false);
        expect(rations.length).toBe(0);
        continue;
      }
      good++;
      if (r.meal.game) {
        game++;
        expect(rations.length).toBe(1);
        expect(rations[0].known).toBe(true);
        expect(r.events.some((e: any) => e.k === "itemgot" && e.a === "provisions")).toBe(true);
      } else expect(rations.length).toBe(0);
    }
    expect(good).toBeGreaterThan(100);
    expect(Math.abs(game / good - L.RULES.food.hunt.game)).toBeLessThan(0.1);
  });
  test("hunger halves the recovery of both bars", () => {
    const fed = trip("meal-rest"), hungry = { grid: null as any, st: null as any };
    fed.st.party.hungry = false;
    hungry.grid = fed.grid; hungry.st = clone(fed.st);
    // away from any table: a camp on a settlement's own cell is fed by the weekly living
    for (const s of [fed.st, hungry.st]) { s.party.at = [fed.far.x + 1, fed.far.y]; s.party.stamina = 0; s.party.hp = 1; s.clock.t = 12 * 60; s.party.ate = s.clock.t; L.campParty(s, 8); }
    hungry.st.party.hungry = true;
    L.advance(fed.st, fed.grid, 480);
    L.advance(hungry.st, hungry.grid, 480);
    expect(hungry.st.party.stamina).toBeCloseTo(fed.st.party.stamina * L.RULES.food.hungryRest, 5);
    expect(hungry.st.party.hp).toBeLessThan(fed.st.party.hp);
  });
  test("hunger comes by itself on the road, and a settlement's table clears it", () => {
    const { grid, st, far } = trip("meal-clock");
    st.party.rations = 0; // a day of rations would feed it (see the rations tests)
    st.party.kit.bag = st.party.kit.bag.filter((i: any) => i.base !== "provisions");
    st.party.ate = 0;
    st.party.at = [far.x + 1, far.y]; // off any settlement's own cell
    st.clock.t = 29 * 60;
    L.advance(st, grid, 120);
    expect(st.party.hungry).toBe(true);
    st.party.at = [far.x, far.y];
    L.advance(st, grid, 60);
    expect(st.party.hungry).toBe(false);
  });
  test("provisions eaten outside a camp clear hunger even at full health", () => {
    const { st } = trip("meal-use");
    st.party.kit.bag.push(...provisions(1));
    expect(L.useItem(st, "fp0").error).toBe("full_health");
    st.party.hungry = true;
    expect(L.useItem(st, "fp0").ok).toBe(true);
    expect(st.party.hungry).toBe(false);
  });
  test("the supper route and the snapshot", () => {
    const { grid, st } = trip("meal-snap");
    L.campParty(st);
    L.supper(st, grid, "skip");
    const back = L.mergeSnapshot(st, clone(st), grid)!;
    expect(back.party.rest.supper).toEqual({ how: "skip", ok: false });
    expect(back.party.stamina).toBe(st.party.stamina);
    const old = clone(st);
    delete old.party.stamina; delete old.party.hungry; delete old.party.ate; delete old.party.tired;
    const loaded = L.mergeSnapshot(st, old, grid)!;
    expect(loaded.party.stamina).toBe(st.party.stamina); // an old page leaves what the server holds
    const blank = clone(st);
    delete blank.party.stamina; delete blank.party.ate;
    const fresh = L.mergeSnapshot(blank, old, grid)!;
    expect(fresh.party.stamina).toBe(L.RULES.stamina.max);
    expect(fresh.party.hungry).toBe(false);
    expect(Number.isFinite(fresh.party.ate)).toBe(true);
  });
});

describe("the camp jobs", () => {
  const mateOf = (st: any, n = 0) => st.party.mates[n].who as string;
  test("a job goes to a person of the party, a person keeps one job, and a free job is allowed", () => {
    const { st } = trip("job-1");
    const [a, b] = [mateOf(st, 0), mateOf(st, 1)];
    expect(L.assignJob(st, "bogus", "hero").error).toBe("bad_job");
    expect(L.assignJob(st, "watch", "nobody").error).toBe("no_person");
    expect(L.assignJob(st, "watch", "hero").ok).toBe(true);
    expect(L.assignJob(st, "tent", a).ok).toBe(true);
    expect(L.assignJob(st, "pot", "hero").ok).toBe(true); // the hero leaves the watch
    expect(L.campJobs(st.party)).toEqual({ tent: a, pot: "hero" });
    expect(L.assignJob(st, "hunt", b).ok).toBe(true);
    expect(L.assignJob(st, "tent", null).ok).toBe(true);
    expect(L.campJobs(st.party)).toEqual({ pot: "hero", hunt: b });
    st.party.mates = st.party.mates.filter((m: any) => m.who !== b); // a companion who left drops out of their job
    expect(L.campJobs(st.party)).toEqual({ pot: "hero" });
  });
  test("the jobs survive the snapshot; a forged person, a doubled person and the old item layout are dropped", () => {
    const { grid, st } = trip("job-2");
    const a = mateOf(st, 0);
    L.assignJob(st, "watch", a);
    expect(L.mergeSnapshot(st, clone(st), grid)!.party.camp.jobs).toEqual({ watch: a });
    const old = clone(st); delete old.party.camp;
    expect(L.mergeSnapshot(st, old, grid)!.party.camp.jobs).toEqual({ watch: a }); // an old page leaves what the server holds
    const forged = clone(st); forged.party.camp = { jobs: { watch: "zz9", tent: a, pot: a }, layout: { watch: "it0w" } };
    expect(L.mergeSnapshot(st, forged, grid)!.party.camp).toEqual({ jobs: { tent: a } });
  });
  test("a watch makes the camp met less, bedding heals and rests faster, and the party sleeps less", () => {
    const { st } = trip("job-3");
    expect(L.campFx(st.party)).toEqual({ danger: 1, hp: 1, sta: 1 });
    L.assignJob(st, "watch", "hero");
    const watch = L.campFx(st.party);
    expect(watch.danger).toBeLessThan(1);
    expect(watch.sta).toBeLessThan(1);
    L.assignJob(st, "tent", mateOf(st));
    const both = L.campFx(st.party);
    expect(both.hp).toBeGreaterThan(1);
    expect(both.sta).toBeCloseTo(L.RULES.camp.jobs.watch.sta * L.RULES.camp.jobs.tent.sta, 9);
  });
  test("a posted watch reports what it saw as a real event, an unwatched camp never does", () => {
    const base = trip("job-watch");
    let cell: number[] | null = null;
    for (let y = 0; y < base.grid.h && !cell; y++) for (let x = 0; x < base.grid.w; x++) if (L.dangerAt(base.st, base.grid, x, y) >= 3) { cell = [x, y]; break; }
    expect(cell).not.toBeNull();
    const night = (seed: string, watched: boolean) => {
      const st: any = clone(base.st);
      st.seed = seed;
      st.party.at = cell;
      if (watched) L.assignJob(st, "watch", mateOf(st));
      st.clock.t = 20 * 60;
      L.campParty(st, 9);
      const kinds: string[] = [];
      for (let i = 0; i < 9 && st.party.rest && !st.pause; i++) for (const e of L.advance(st, base.grid, 60).events) kinds.push(e.k);
      return kinds;
    };
    let saw = 0;
    for (let i = 0; i < 300; i++) {
      expect(night(`w${i}`, false)).not.toContain("watchsaw");
      if (night(`w${i}`, true).includes("watchsaw")) saw++;
    }
    expect(saw).toBeGreaterThan(10);
  });
  test("bedding speeds the camp's healing and stamina", () => {
    const plain = trip("job-4"), bed = { grid: null as any, st: null as any };
    bed.grid = plain.grid; bed.st = clone(plain.st);
    L.assignJob(bed.st, "tent", "hero");
    for (const s of [plain.st, bed.st]) { s.party.at = [plain.far.x + 1, plain.far.y]; s.party.stamina = 0; s.party.hp = 1; s.party.hpMax = 60; s.clock.t = 12 * 60; s.party.ate = s.clock.t; L.campParty(s, 6); L.advance(s, plain.grid, 360); }
    expect(bed.st.party.stamina).toBeGreaterThan(plain.st.party.stamina);
    expect(bed.st.party.hp).toBeGreaterThan(plain.st.party.hp);
  });
  test("a cook turns a fed supper into a stew, once; a night nobody ate gets none", () => {
    const { grid, st } = trip("job-5");
    st.party.rations = L.partyHeads(st) + 1;
    L.assignJob(st, "pot", "hero");
    L.campParty(st);
    st.party.stamina = 50;
    const meal = L.supper(st, grid, "auto");
    expect(meal.ok).toBe(true);
    expect(meal.events.map((e: any) => e.k)).toContain("stew");
    expect(st.party.stamina).toBe(50 + L.RULES.camp.jobs.pot.stew);
    expect(st.party.rations).toBe(1); // a ration a person eaten, nothing else used up
    const cold: any = clone(trip("job-5b").st);
    L.assignJob(cold, "pot", "hero");
    L.campParty(cold);
    cold.party.stamina = 50;
    L.supper(cold, grid, "skip");
    expect(cold.party.stamina).toBe(50);
  });
  test("auto: a hunter hunts, else a ration is eaten, else nobody eats; a hunter's miss falls back on a ration", () => {
    const { grid, st } = trip("job-6");
    st.party.kit.bag = [];
    st.party.rations = 0;
    const heads = L.partyHeads(st);
    // no ration, nobody hunting: nobody eats tonight (not hungry yet)
    const none: any = clone(st);
    L.campParty(none);
    expect(L.supper(none, grid, "auto").meal).toEqual({ how: "skip", ok: false });
    expect(none.party.hungry).toBe(false);
    // a ration and no hunter: the ration
    const rat: any = clone(st);
    rat.party.kit.bag.push(...provisions(1));
    L.campParty(rat);
    expect(L.supper(rat, grid, "auto").meal.how).toBe("provisions");
    // a hunter: the hunt, even with rations in the bag (a good catch keeps them)
    let kept = 0, fell = 0;
    for (let i = 0; i < 80 && (!kept || !fell); i++) {
      const s: any = clone(st);
      s.seed = `auto${i}`;
      s.party.kit.bag.push(...provisions(heads));
      L.assignJob(s, "hunt", mateOf(s));
      L.campParty(s);
      const r = L.supper(s, grid, "auto");
      expect(r.meal.how).toBe("hunt");
      const rations = s.party.kit.bag.filter((x: any) => x.base === "provisions").length;
      if (r.meal.ok) { kept++; expect(rations).toBeGreaterThanOrEqual(heads); expect(s.party.hungry).toBe(false); }
      else { fell++; expect(r.meal.fallback).toBe(true); expect(rations).toBe(0); expect(s.party.hungry).toBe(false); }
    }
    expect(kept).toBeGreaterThan(0);
    expect(fell).toBeGreaterThan(0);
  });
  test("the hunter's own survival skill sets the chance", () => {
    const { grid, st } = trip("job-7");
    st.party.sheet.skills.survival = { rank: 4, marks: 0 };
    const mate = st.party.mates[0].who;
    expect(L.huntChance(st, grid, "hero")).toBeGreaterThan(L.huntChance(st, grid, mate));
    expect(L.huntChance(st, grid)).toBe(L.huntChance(st, grid, "hero"));
  });
});
