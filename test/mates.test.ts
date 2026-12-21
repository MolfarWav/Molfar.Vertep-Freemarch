// Companions: the two a new game starts with, trial jobs on a share, plain hire, joining for good, wounds,
// wages and the page's snapshot.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as B from "../plugins/battle/plugin.js";

function world(seed = "mates") {
  const w = L.newWorld({ seed, lang: "en" });
  return { st: w.state as any, grid: w.grid as any };
}
const days = (st: any, grid: any, n: number) => {
  for (let i = 0; i < n * 288; i++) {
    st.pause = null;
    L.advance(st, grid, L.RULES.substep);
  }
};
// the first fight is behind: both go their way, so a slot is free
function alone(seed?: string) {
  const w = world(seed);
  for (const m of w.st.party.mates) m.asked = true;
  expect(L.keepFirst(w.st, null).ok).toBe(true);
  return w;
}
// a job done and paid, as the guild does it
function job(st: any, grid: any, id: string) {
  st.guild.board.push({ id, kind: "carry", target: st.places.find((p: any) => p.kind === "village").id, rank: "F", reward: 12, due: st.clock.t + 1e5, taken: true, done: false, pay: { kind: "coins", coins: 12 } });
  st.party.active = [id];
  const v = st.places.find((p: any) => p.id === st.guild.board.at(-1).target);
  const town = st.places.find((p: any) => p.id === st.guild.place);
  const walk = (to: any) => {
    expect(L.travelTo(st, grid, to.x, to.y).ok).toBe(true);
    for (let i = 0; i < 4000 && (st.party.path.length || st.pause); i++) {
      st.pause = null;
      // these walk for days without camping: hold the bar at empty, so exhaustion (test/exhaustion.test.ts) does not stop them
      if (st.party.stamina < 0) st.party.stamina = 0;
      L.advance(st, grid, L.RULES.substep);
    }
  };
  walk(v);
  walk(town);
}

describe("the two at the start", () => {
  test("a new world has an archer and a mage who are people with a soul and a bond", () => {
    const { st } = world();
    const mates = L.companionsOf(st) as any[];
    expect(mates.map((m) => [m.who, m.type, m.hp])).toEqual([["c1", "arch", 1], ["c2", "mage", 1]]);
    for (const m of mates) {
      const p = L.personById(st, m.id);
      expect(p.name).toBe(m.name);
      expect(p.bond).toBeDefined();
      expect(st.people.some((x: any) => x.id === m.id)).toBe(false);
    }
    expect(L.recruitsOf(st)).toHaveLength(L.RULES.mates.candidates);
    expect(L.partingDue(st)).toBe(false);
    expect(L.keepFirst(st, "c1").error).toBe("no_parting");
  });
  test("after the first fight one may stay for a wage", () => {
    const { st, grid } = world();
    st.pause = { kind: "beasts", t: 5, strength: 3, count: 1 };
    L.resolve(st, grid, "fight");
    expect(L.partingDue(st)).toBe(true);
    expect(L.keepFirst(st, "c2").ok).toBe(true);
    expect(st.party.mates).toHaveLength(1);
    expect(st.party.mates[0]).toMatchObject({ who: "c2", terms: "hired", wage: L.RULES.mates.wage[0] });
    expect(L.recruitsOf(st).some((p: any) => p.id === "f1")).toBe(true);
    expect(L.partingDue(st)).toBe(false);
  });
});

describe("hire and trial", () => {
  test("plain hire costs a fee, a slot and a weekly wage", () => {
    const { st, grid } = alone();
    const [a, b] = L.recruitsOf(st).filter((p: any) => !p.fighter.jobs && !p.met) as any[];
    st.party.purse = 100;
    expect(L.hireMate(st, a.id).ok).toBe(true);
    expect(st.party.purse).toBe(100 - L.RULES.mates.fee[0]);
    expect(L.hireMate(st, b.id).error).toBe("full");
    st.party.purse = 100;
    days(st, grid, L.RULES.livingWeekDays);
    expect(st.log.some((e: any) => e.k === "matepaid")).toBe(true);
    expect(st.ledger.out.wages).toBeGreaterThan(0);
  });
  test("an unpaid wage is warned about, then they leave", () => {
    const { st, grid } = alone();
    st.party.purse = L.RULES.mates.fee[0];
    expect(L.hireMate(st, (L.recruitsOf(st).at(-1) as any).id).ok).toBe(true);
    st.party.living.due = 1e7; // keep living costs out of the way
    days(st, grid, L.RULES.livingWeekDays + L.RULES.mates.wageGrace + 1);
    expect(st.log.map((e: any) => e.k)).toContain("mateowed");
    expect(st.log.find((e: any) => e.k === "mateleft" && e.b === "unpaid")).toBeDefined();
    expect(st.party.mates).toHaveLength(0);
  });
  test("a share is haggled once, taken from the job's pay, and the partner goes after it", () => {
    const { st, grid } = alone();
    const p = L.recruitsOf(st).at(-1) as any;
    expect(L.takeMate(st, p.id).error).toBe("no_offer");
    const out: any = L.haggleMate(st, p.id);
    expect([1, L.RULES.mates.ask]).toContain(out.w);
    expect(L.haggleMate(st, p.id).error).toBe("offered");
    expect(L.takeMate(st, p.id).ok).toBe(true);
    expect(st.party.mates[0]).toMatchObject({ terms: "trial", w: out.w });
    job(st, grid, "c900");
    expect(st.log.find((e: any) => e.k === "mateshare")?.n).toBe(Math.floor((12 * out.w) / (1 + out.w)));
    expect(st.log.find((e: any) => e.k === "mateleft" && e.b === "done")).toBeDefined();
    expect(L.personById(st, p.id).fighter.jobs).toBe(1);
    expect(L.recruitsOf(st).some((x: any) => x.id === p.id)).toBe(true);
  });
  test("a trial partner far from any settlement warns, then leaves", () => {
    const { st, grid } = alone();
    const p = L.recruitsOf(st).at(-1) as any;
    L.haggleMate(st, p.id);
    L.takeMate(st, p.id);
    const far = st.places.find((x: any) => x.kind === "castle");
    st.party.at = [far.x, far.y];
    days(st, grid, L.RULES.mates.awayWarn + 1);
    expect(st.log.map((e: any) => e.k)).toContain("matewarn");
    days(st, grid, L.RULES.mates.awayLeave - L.RULES.mates.awayWarn + 1);
    expect(st.log.find((e: any) => e.k === "mateleft" && e.b === "away")).toBeDefined();
  });
  test("a few jobs together make them friendly enough to be asked to stay", () => {
    let friendly = 0, joined = 0;
    for (let n = 0; n < 12; n++) {
      const { st, grid } = alone(`join-${n}`);
      const p = L.recruitsOf(st).at(-1) as any;
      expect(L.joinBlock(st, p.id)).toBe("jobs");
      let jobs = 0;
      while (jobs < L.RULES.mates.askJobs && (jobs < L.RULES.mates.joinJobs || L.joinBlock(st, p.id) === "bond")) {
        days(st, grid, L.RULES.mates.retryDays);
        const again = L.personById(st, p.id);
        L.haggleMate(st, again.id);
        expect(L.takeMate(st, again.id).ok).toBe(true);
        job(st, grid, `c9${n}${jobs}`);
        jobs++;
      }
      if (L.joinBlock(st, p.id) !== null) continue;
      friendly++;
      const out: any = L.askJoin(st, p.id);
      if (out.joined) {
        joined++;
        expect(st.party.mates[0]).toMatchObject({ id: p.id, terms: "member", w: 1 });
      } else expect(L.joinBlock(st, p.id)).toBe("later");
    }
    expect(friendly).toBeGreaterThanOrEqual(9);
    expect(joined).toBeGreaterThan(0);
  }, 20_000); // twelve worlds played for weeks: past bun's 5-second default on a slow machine
});

describe("wounds", () => {
  test("a grid battle takes each companion's health and gives back what is left", () => {
    const { st, grid } = world();
    st.party.mates[0].hp = 0.4;
    st.pause = { kind: "beasts", t: 5, strength: 3, count: 1 };
    const b: any = B.createBattle(L.battleSetup(st, grid));
    const archer = b.units.find((u: any) => u.who === "c1");
    expect(archer.pool / (archer.per * archer.max)).toBeCloseTo(0.4, 1);
    L.resolveBattle(st, grid, { band: "yesbut", hero: 0.8, allies: { c1: 0.2, c2: 0 } });
    expect(st.party.mates.map((m: any) => m.hp)).toEqual([0.2, L.RULES.mates.minHp]);
    days(st, grid, 1);
    expect(st.party.mates[0].hp).toBeCloseTo(0.2 + L.RULES.mates.healDay, 2);
  });
  test("a lost one-roll fight wounds them too", () => {
    const { st, grid } = world();
    st.pause = { kind: "beasts", t: 5, strength: 12, count: 3 };
    const out: any = L.resolve(st, grid, "fight");
    for (const m of st.party.mates) expect(m.hp).toBeCloseTo(1 - L.RULES.mates.hurt[out.result.fight.band as "miss"], 2);
  });
});

describe("saves", () => {
  test("the snapshot keeps fighters and mates, and clamps them", () => {
    const { st, grid } = alone();
    const p = L.recruitsOf(st).at(-1) as any;
    L.haggleMate(st, p.id);
    L.takeMate(st, p.id);
    const page = JSON.parse(JSON.stringify(st));
    page.party.mates[0].hp = 7;
    page.party.mates[0].w = 99;
    page.party.mates.push({ who: "c9", id: "f999", terms: "member" });
    const out: any = L.mergeSnapshot(world().st, page, grid);
    expect(out.party.mates).toHaveLength(1);
    expect(out.party.mates[0]).toMatchObject({ id: p.id, terms: "trial", hp: 1, w: L.RULES.mates.ask });
    expect(L.personById(out, p.id).name).toBe(p.name);
    expect(out.mateSeq).toBe(st.mateSeq);
  });
  test("a world from before this was added gets the same two people, and the parting once a fight is in the log", () => {
    const { st, grid } = world("old");
    const names = (L.companionsOf(st) as any[]).map((m) => m.name);
    const old = JSON.parse(JSON.stringify(st));
    delete old.party.mates;
    delete old.fighters;
    delete old.mateSeq;
    delete old.whoSeq;
    old.log.push({ t: 0, k: "fight", a: "beasts", b: "full", n: 0 });
    const out: any = L.mergeSnapshot(old, old, grid);
    expect((L.companionsOf(out) as any[]).map((m) => m.name)).toEqual(names);
    expect(L.partingDue(out)).toBe(true);
  });
  test("a new hero after a death starts alone", () => {
    const { st, grid } = world();
    st.dead = { t: 0, by: "band", at: null };
    expect(L.restartParty(st, grid).ok).toBe(true);
    expect(st.party.mates).toHaveLength(0);
    expect(L.recruitsOf(st)).toHaveLength(L.RULES.mates.candidates);
  });
});
