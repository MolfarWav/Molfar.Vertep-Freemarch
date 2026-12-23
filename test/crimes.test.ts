// The road stage: the party may rob a caravan, a village's outing or a pilgrim it stands
// next to, by threat or by force; every crime is a deed against the victims' places and lords; with an ill name a lord's
// guards turn up on the road, and patrols and a lord's men fall on the party; a fine settles with them, losing to them
// costs a share of the purse.
import { describe, expect, test } from "bun:test";
import * as L from "../src/shared/land.js";
import * as B from "../src/shared/battle.js";

const clone = (x: any) => JSON.parse(JSON.stringify(x));
const world = (seed: string) => {
  const w: any = L.newWorld({ seed });
  return { grid: w.grid, st: w.state };
};
// A traveller of `kind` walking a road, and the party standing on its cell.
function nextTo(kind: string) {
  for (let i = 0; i < 20; i++) {
    const { st, grid } = world(`crime-${kind}-${i}`);
    for (let t = 60; t < 1440 * 3; t += 30) {
      st.clock.t = t;
      const m = L.travellers(st, grid).find((x: any) => x.kind === kind && x.moving);
      if (!m) continue;
      st.party.at = [Math.round(m.at[0]), Math.round(m.at[1])];
      if (!L.inSight(st, grid, m.at)) continue;
      st.pause = null;
      return { st, grid, m };
    }
  }
  throw new Error(`no ${kind}`);
}
const sumG = (st: any) => Object.values(st.standing?.g || {}).reduce((a: number, b: any) => a + Number(b), 0);
// an ill name: the places' gratitude pulled down far enough
const makeIll = (st: any, by = 60) => {
  st.standing ??= { v: 1, f: {}, g: {} };
  const villages = st.places.filter((p: any) => p.kind === "village");
  for (const v of villages) st.standing.g[v.id] = -Math.ceil(by / villages.length);
  expect(L.fameNow(st).bad).toBe(true);
};

describe("robbing travellers on the road", () => {
  test("only caravans, villagers and pilgrims next to the party can be robbed", () => {
    for (const kind of ["caravan", "villagers", "pilgrim"]) {
      const { st, grid, m } = nextTo(kind);
      expect(L.robBlock(st, grid, m)).toBeNull();
    }
    const { st, grid, m } = nextTo("patrol");
    expect(L.robBlock(st, grid, m)).toBe("no_one");
    const far = nextTo("caravan");
    far.st.party.at = [far.st.party.at[0] + 4, far.st.party.at[1]];
    expect(L.robBlock(far.st, far.grid, far.m)).not.toBeNull();
  });

  test("an attack opens a fight against their guards; thinking better of it costs nothing", () => {
    const { st, grid, m } = nextTo("caravan");
    const before = clone(st.standing);
    expect(L.robTraveller(st, grid, m.id).ok).toBe(true);
    expect(st.pause).toMatchObject({ kind: "robbers", rob: m.id, victim: "caravan", strength: L.RULES.crime.rob.caravan.strength });
    expect(st.pause.size).toBeGreaterThanOrEqual(3);
    // the pause survives a page snapshot
    expect(L.mergeSnapshot(st, clone(st), grid).pause).toMatchObject({ rob: m.id, victim: "caravan" });
    expect(L.resolve(st, grid, "flee").ok).toBe(false); // nobody to run from: the party may only leave it
    expect(L.resolve(st, grid, "pass").ok).toBe(true);
    expect(st.pause).toBeNull();
    expect(st.standing).toEqual(before);
  });

  test("a won fight takes what they carry, takes them off the road and is a deed against their places and lords", () => {
    const { st, grid, m } = nextTo("caravan");
    const purse = st.party.purse;
    const g0 = sumG(st);
    L.robTraveller(st, grid, m.id);
    const out: any = L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
    expect(out.ok).toBe(true);
    const robbed = out.events.find((e: any) => e.k === "robbed");
    expect(robbed).toMatchObject({ a: "caravan" });
    expect(robbed.n).toBeGreaterThanOrEqual(L.RULES.crime.rob.caravan.coins[0]);
    expect(out.result.fight.loot).toBe(robbed.n); // no robbers' purse on top: they were the victims
    expect(st.party.purse).toBe(purse + robbed.n);
    expect(st.lost[m.id]).toBeGreaterThan(st.clock.t);
    expect(L.travellers(st, grid).some((x: any) => x.id === m.id)).toBe(false);
    expect(sumG(st)).toBeLessThan(g0);
    expect(L.fameNow(st).repute).toBeLessThan(0);
    expect(out.events.some((e: any) => e.k === "waylaid")).toBe(false); // the log tells it as the party's own deed
  });

  test("a lost attack lets them go, costs no purse, and still counts as a smaller crime", () => {
    const { st, grid, m } = nextTo("villagers");
    const purse = st.party.purse;
    const g0 = sumG(st);
    L.robTraveller(st, grid, m.id);
    const out: any = L.resolveBattle(st, grid, { band: "nobut", hero: 0.5 }, {});
    expect(out.events.some((e: any) => e.k === "robfailed")).toBe(true);
    expect(st.party.purse).toBe(purse);
    expect((st.lost || {})[m.id]).toBeUndefined();
    const lost = g0 - sumG(st);
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThan(-L.RULES.crime.standing.villagers.place);
  });

  test("a threat either works without a blow (a share of their coins, nobody lost) or comes to blows", () => {
    let ok = 0, failed = 0;
    for (let i = 0; i < 12 && (!ok || !failed); i++) {
      const { st, grid, m } = nextTo("pilgrim");
      st.rngN = i * 7;
      const purse = st.party.purse;
      L.robTraveller(st, grid, m.id);
      const out: any = L.resolve(st, grid, "threaten");
      expect(out.ok).toBe(true);
      expect(out.result.roll.need).toBe(L.RULES.crime.rob.pilgrim.need);
      if (out.result.ok) {
        ok++;
        expect(out.result.coins).toBeGreaterThan(0);
        expect(st.party.purse).toBe(purse + out.result.coins);
        expect((st.lost || {})[m.id]).toBeUndefined();
        expect(L.fameNow(st).repute).toBeLessThan(0);
      } else {
        failed++;
        expect(out.result.fight).toBeTruthy();
      }
      expect(st.pause).toBeNull();
    }
    expect(ok + failed).toBeGreaterThan(0);
  });
});

describe("guards answer an ill name", () => {
  test("no guards on the road for a plain name; with an ill one a share of the foe rolls, more the worse", () => {
    const { st } = world("guards-chance");
    expect(L.guardsChance(st)).toBe(0);
    makeIll(st, 60);
    const some = L.guardsChance(st);
    expect(some).toBeGreaterThanOrEqual(L.RULES.crime.guards.base);
    makeIll(st, 200);
    expect(L.guardsChance(st)).toBeGreaterThan(some);
    expect(L.guardsChance(st)).toBeLessThanOrEqual(L.RULES.crime.guards.max);
  });

  test("a patrol next to a party with an ill name falls on it; not with a plain name, nor while they let it be", () => {
    const { st, grid, m } = nextTo("patrol");
    expect(L.guardsNear(st, grid, st.clock.t)).toBeNull();
    makeIll(st);
    expect(L.guardsNear(st, grid, st.clock.t)?.id).toBe(m.id);
    const ps: any = L.guardsPause(st, grid, st.clock.t, m);
    expect(ps).toMatchObject({ kind: "robbers", strength: L.RULES.crime.guards.strength });
    expect(ps.guards).toBe(m.lord || "");
    st.guardsCd = st.clock.t + 60;
    expect(L.guardsNear(st, grid, st.clock.t)).toBeNull();
  });

  test("a fine settles it and sets their lord a little kinder; a purse too thin cannot pay", () => {
    const { st, grid, m } = nextTo("patrol");
    makeIll(st);
    st.pause = L.guardsPause(st, grid, st.clock.t, m);
    expect(L.mergeSnapshot(st, clone(st), grid).pause.guards).toBe(st.pause.guards);
    const fine = L.fineOf(st);
    st.party.purse = fine - 1;
    st.ledger = null;
    expect(L.resolve(st, grid, "fine")).toMatchObject({ ok: false, error: "cannot_pay" });
    st.party.purse = fine + 10;
    st.ledger = null;
    const lord = st.pause.guards;
    const was = lord ? L.factionStanding(st, lord) : 0;
    const out: any = L.resolve(st, grid, "fine");
    expect(out.ok).toBe(true);
    expect(st.party.purse).toBe(10);
    if (lord) expect(L.factionStanding(st, lord)).toBe(was + L.RULES.crime.fine.back);
    expect(st.guardsCd).toBeGreaterThan(st.clock.t);
    expect(st.pause).toBeNull();
  });

  test("losing to the guards costs a third of the purse as a fine; beating them angers their lord", () => {
    const lost = nextTo("patrol");
    makeIll(lost.st);
    lost.st.party.purse = 90;
    lost.st.ledger = null;
    lost.st.pause = L.guardsPause(lost.st, lost.grid, lost.st.clock.t, lost.m);
    const out: any = L.resolveBattle(lost.st, lost.grid, { band: "nobut", hero: 0.4 }, {});
    expect(out.result.fight.fined).toBe(Math.ceil(90 * L.RULES.crime.fine.taken));
    expect(out.events.some((e: any) => e.k === "fined")).toBe(true);

    const won = nextTo("patrol");
    makeIll(won.st);
    won.st.pause = L.guardsPause(won.st, won.grid, won.st.clock.t, won.m);
    const lord = won.st.pause.guards;
    const was = lord ? L.factionStanding(won.st, lord) : 0;
    L.resolveBattle(won.st, won.grid, { band: "full", hero: 1 }, {});
    if (lord) expect(L.factionStanding(won.st, lord)).toBe(was + L.RULES.crime.standing.guards.lord);
    expect(won.st.guardsCd).toBeGreaterThan(won.st.clock.t);
  });

  test("guards met by the road's roll belong to the lord of the nearest seat", () => {
    const { st, grid } = world("guards-road");
    const seats = st.places.filter((p: any) => (p.kind === "castle" || p.kind === "fortress") && L.seatLord(st, p.id));
    expect(seats.length).toBeGreaterThan(0);
    st.party.at = [seats[0].x, seats[0].y];
    const ps: any = L.guardsPause(st, grid, st.clock.t, null);
    expect(ps.guards).toBe(L.seatLord(st, seats[0].id).id);
    expect(ps.size).toBeGreaterThanOrEqual(L.RULES.crime.guards.size[0]);
    expect(ps.size).toBeLessThanOrEqual(L.RULES.crime.guards.size[1]);
  });
});

// Stage 3: patrols and a lord's men give chase to a party with an ill name; a lord who hates the
// party puts a price on the hero's head, and a company hunts it.
const lordOf = (st: any) => st.people.find((p: any) => p.role === "lord");
const hate = (st: any, lordId: string, n: number) => {
  st.standing ??= { v: 1, f: {}, g: {} };
  st.standing.f[lordId] = n;
};

describe("the chase", () => {
  // a patrol in sight a few cells off, the party standing in the open, the name ill
  function patrolInSight() {
    for (let i = 0; i < 20; i++) {
      const { st, grid } = world(`chase-${i}`);
      for (let t = 30; t < 1440 * 2; t += 30) {
        st.clock.t = t;
        const m = L.travellers(st, grid).find((x: any) => x.kind === "patrol" && x.moving);
        if (!m) continue;
        const at = [Math.round(m.at[0]), Math.round(m.at[1])];
        const spot = [[3, 0], [-3, 0], [0, 3], [0, -3]].map(([dx, dy]) => [at[0] + dx, at[1] + dy]).find(([x, y]) => x >= 0 && y >= 0 && x < grid.w && y < grid.h && !L.placeAtCell(st, x, y) && L.stepCost(grid, [x, y], [x, y]) < 99);
        if (!spot) continue;
        st.party.at = spot;
        if (!L.inSight(st, grid, m.at)) continue;
        makeIll(st);
        st.pause = null;
        return { st, grid, m };
      }
    }
    throw new Error("no patrol");
  }

  test("a patrol that sees a party with an ill name leaves its round and gives chase, and gives up out of sight", () => {
    const { st, grid, m } = patrolInSight();
    const events: any[] = [];
    L.chaseStep(st, grid, events);
    expect(st.chasers).toHaveLength(1);
    const c = st.chasers[0];
    expect(c).toMatchObject({ kind: "patrol", from: m.id });
    expect(events.some((e) => e.k === "chased")).toBe(true);
    expect(L.travellers(st, grid).some((x: any) => x.id === m.id)).toBe(false); // off its round meanwhile
    // the chase survives a snapshot
    expect(L.mergeSnapshot(st, clone(st), grid).chasers[0]).toMatchObject({ id: c.id, kind: "patrol", from: m.id });
    // a party far away and out of sight for long enough: they turn back, and the patrol walks its round again
    st.party.at = [c.at[0] < grid.w / 2 ? grid.w - 2 : 1, c.at[1] < grid.h / 2 ? grid.h - 2 : 1];
    st.clock.t += L.RULES.crime.chase.lose + 1;
    const later: any[] = [];
    L.chaseStep(st, grid, later);
    expect(st.chasers).toHaveLength(0);
    expect(later.some((e) => e.k === "chaselost")).toBe(true);
    expect(st.lost[m.id]).toBeUndefined();
  });

  test("no chase for a plain name", () => {
    const { st, grid } = patrolInSight();
    st.standing.g = {};
    L.chaseStep(st, grid, []);
    expect(st.chasers || []).toHaveLength(0);
  });

  test("chasers who reach the party make a guards' meeting; after a flight they keep after it, a fine sends them home", () => {
    const { st, grid } = patrolInSight();
    L.chaseStep(st, grid, []);
    const c = st.chasers[0];
    c.at = st.party.at.slice();
    c.path = [];
    const events: any[] = [];
    L.chaseStep(st, grid, events);
    expect(st.pause).toMatchObject({ kind: "robbers", chaser: c.id });
    expect(st.pause.guards).toBeDefined();
    // a flight that works leaves them on the trail, a while later
    let fled = false;
    for (let i = 0; i < 20 && !fled; i++) {
      const save = clone(st);
      save.rngN = i;
      const out: any = L.resolve(save, grid, "flee");
      if (out.result.ok) {
        fled = true;
        expect(save.chasers).toHaveLength(1);
        expect(save.chasers[0].cd).toBeGreaterThan(save.clock.t);
      }
    }
    expect(fled).toBe(true);
    st.party.purse = 200;
    st.ledger = null;
    expect(L.resolve(st, grid, "fine").ok).toBe(true);
    expect(st.chasers).toHaveLength(0);
  });
});

describe("a price on the hero's head", () => {
  test("a lord who hates a party with an ill name sets one; a company takes it later; it is called off when he cools", () => {
    const { st, grid } = world("bounty-1");
    const lord = lordOf(st);
    makeIll(st);
    hate(st, lord.id, -30);
    const events: any[] = [];
    L.bountiesDay(st, grid, events);
    expect(L.bountyBy(st, lord.id)).toMatchObject({ n: L.bountyOf(-30) });
    expect(L.bountyOf(-30)).toBe(L.RULES.crime.bounty.base + 10 * L.RULES.crime.bounty.per);
    expect(events.some((e) => e.k === "bounty")).toBe(true);
    expect(st.chasers || []).toHaveLength(0); // nobody takes it at once
    // a company of the province takes it once its time has come, and comes looking for the party
    let taken = false;
    for (let t = st.clock.t + L.RULES.crime.bounty.take * 1440; t < st.clock.t + 10 * 1440 && !taken; t += 60) {
      const save = clone(st);
      save.clock.t = t;
      const ev: any[] = [];
      L.bountiesDay(save, grid, ev);
      if (save.chasers?.length) {
        taken = true;
        const c = save.chasers[0];
        expect(c).toMatchObject({ kind: "bounty", lord: lord.id });
        expect(L.companyById(save, c.co)).toBeTruthy();
        expect(ev.some((e) => e.k === "bountytaken")).toBe(true);
        // the lord comes round: the price is called off and the company goes back to its round
        hate(save, lord.id, -5);
        const off: any[] = [];
        L.bountiesDay(save, grid, off);
        expect(L.bountyBy(save, lord.id)).toBeNull();
        expect(save.chasers).toHaveLength(0);
        expect(save.lost[c.from]).toBeUndefined();
        expect(off.some((e) => e.k === "bountyoff")).toBe(true);
      }
    }
    expect(taken).toBe(true);
  });

  test("no price for a lord who only dislikes the party, nor for a plain name", () => {
    const { st, grid } = world("bounty-2");
    const lord = lordOf(st);
    hate(st, lord.id, -40);
    // the lord's hatred alone would make the name ill: the villages' gratitude keeps it plain
    const v = st.places.find((p: any) => p.kind === "village");
    st.standing.g[v.id] = 60;
    expect(L.fameNow(st).bad).toBe(false);
    L.bountiesDay(st, grid, []);
    expect(L.bountyBy(st, lord.id)).toBeNull();
    makeIll(st);
    hate(st, lord.id, -15);
    L.bountiesDay(st, grid, []);
    expect(L.bountyBy(st, lord.id)).toBeNull();
  });

  // bounty hunters standing next to the party
  function hunted(seed: string) {
    const { st, grid } = world(seed);
    const lord = lordOf(st);
    makeIll(st);
    hate(st, lord.id, -30);
    L.bountiesDay(st, grid, []);
    const co = st.companies.find((c: any) => c.broken == null);
    st.seq += 1;
    st.chasers = [{ id: `ch${st.seq}`, kind: "bounty", from: null, lord: lord.id, co: co.id, level: 1, at: st.party.at.slice(), path: [], leg: 0, seen: st.clock.t, cd: 0 }];
    st.party.at = st.party.at.slice();
    // out of the town: a party in a settlement meets nobody
    const free = [[1, 0], [0, 1], [-1, 0], [0, -1], [2, 0], [0, 2]].map(([dx, dy]) => [st.party.at[0] + dx, st.party.at[1] + dy]).find(([x, y]) => !L.placeAtCell(st, x, y) && L.stepCost(grid, [x, y], [x, y]) < 99);
    st.party.at = free;
    st.chasers[0].at = free.slice();
    st.party.rest = null;
    const events: any[] = [];
    L.chaseStep(st, grid, events);
    expect(events.some((e) => e.k === "hunters")).toBe(true);
    return { st, grid, lord, co };
  }

  test("hunters ask the price on the hero's head; paying it ends the bounty", () => {
    const { st, grid, lord } = hunted("bounty-3");
    expect(st.pause).toMatchObject({ kind: "robbers", bounty: L.bountyOf(-30), guards: lord.id });
    expect(L.mergeSnapshot(st, clone(st), grid).pause).toMatchObject({ bounty: L.bountyOf(-30) });
    st.party.purse = 300;
    st.ledger = null;
    const out: any = L.resolve(st, grid, "fine");
    expect(out.result).toMatchObject({ kind: "fine", n: L.bountyOf(-30), bounty: true });
    expect(st.party.purse).toBe(300 - L.bountyOf(-30));
    expect(L.bountyBy(st, lord.id)).toBeNull();
    expect(st.chasers).toHaveLength(0);
  });

  test("losing to the hunters costs a third of the purse and they claim the bounty; beating them lets another take it later", () => {
    const lost = hunted("bounty-4");
    lost.st.party.purse = 90;
    lost.st.ledger = null;
    const out: any = L.resolveBattle(lost.st, lost.grid, { band: "miss", hero: 0.2 }, {});
    expect(out.result.fight.fined).toBe(Math.ceil(90 * L.RULES.crime.fine.taken));
    expect(L.bountyBy(lost.st, lost.lord.id)).toBeNull();
    expect(out.events.some((e: any) => e.k === "bountyclaimed")).toBe(true);

    const won = hunted("bounty-5");
    const wins = Number(won.co.wins);
    L.resolveBattle(won.st, won.grid, { band: "full", hero: 1 }, {});
    const b = L.bountyBy(won.st, won.lord.id);
    expect(b).toBeTruthy();
    expect(b.next).toBe(won.st.clock.t + L.RULES.crime.bounty.gap * 1440);
    expect(won.st.chasers).toHaveLength(0);
    const rec = L.companyById(won.st, won.co.id);
    expect(rec.broken != null || Number(rec.wins) < wins).toBe(true);
  });
});

// A fight lost to guards, hunters or a settlement's watch ends in a seat's jail;
// a townsman may be attacked (the watch comes, houses on the board); a village or a merchant may be squeezed for coins.
describe("capture", () => {
  // guards next to the party, the name ill, the escape roll chosen by the dice counter
  function guarded(seed: string, rngN?: number) {
    const s = nextTo("patrol");
    makeIll(s.st);
    s.st.pause = L.guardsPause(s.st, s.grid, s.st.clock.t, s.m);
    if (rngN != null) s.st.rngN = rngN;
    return s;
  }

  test("losing to the guards takes the party to the jail of the nearest seat, purse fined, gear kept", () => {
    let sawOut = false, sawIn = false;
    for (let n = 0; n < 40 && !(sawOut && sawIn); n++) {
      const { st, grid } = guarded("jail", n * 7);
      st.party.purse = 90;
      st.ledger = null;
      const gear = (k: any) => JSON.stringify(k, (key, v) => (key === "hp" ? undefined : v)); // a fight wears the gear, it does not take it
      const kit = gear(st.party.kit);
      const seat = L.jailOf(st);
      expect(seat).toBeTruthy();
      const days = L.jailDays(st);
      expect(days).toBeGreaterThanOrEqual(L.RULES.crime.jail.days[0]);
      expect(days).toBeLessThanOrEqual(L.RULES.crime.jail.days[1]);
      const lord = L.seatLord(st, seat.id);
      const was = L.factionStanding(st, lord.id);
      const t0 = st.clock.t;
      const out: any = L.resolveBattle(st, grid, { band: "nobut", hero: 0.4 }, {});
      const f = out.result.fight;
      expect(f.fined).toBe(Math.ceil(90 * L.RULES.crime.fine.taken));
      expect(f.downed).toBe(false);
      expect(f.died).toBe(false);
      expect(f.jailed).toMatchObject({ place: seat.id });
      expect(st.party.at).toEqual([seat.x, seat.y]);
      expect(gear(st.party.kit)).toBe(kit);
      expect(out.events.some((e: any) => e.k === "jailed")).toBe(true);
      if (f.jailed.escaped) {
        sawOut = true;
        expect(f.jailed.roll.total).toBeGreaterThanOrEqual(L.RULES.crime.jail.escape);
        expect(L.clockOf(st.clock.t).hour).toBe(L.RULES.nightStart);
        expect(st.clock.t - t0).toBeLessThan(1440);
        expect(L.factionStanding(st, lord.id)).toBeLessThan(was);
        expect(out.events.some((e: any) => e.k === "escaped")).toBe(true);
      } else {
        sawIn = true;
        expect(f.jailed.days).toBe(days + L.RULES.crime.jail.fail);
        expect(st.clock.t - t0).toBe(f.jailed.days * 1440);
        expect(st.party.hp).toBeGreaterThanOrEqual(Math.ceil(st.party.hpMax / 2));
        expect(out.events.find((e: any) => e.k === "released")).toMatchObject({ a: seat.id, n: f.jailed.days });
      }
      expect(st.guardsCd).toBeGreaterThan(st.clock.t);
    }
    expect(sawOut && sawIn).toBe(true);
  });

  test("a fight to the end lost outright is death, a fled one is no capture, a won one is no capture", () => {
    const dead = guarded("jail-dead");
    const out: any = L.resolveBattle(dead.st, dead.grid, { band: "miss", hero: 0 }, { toEnd: true });
    expect(out.result.fight.died).toBe(true);
    expect(out.result.fight.jailed).toBeUndefined();

    const ran = guarded("jail-ran");
    const at = ran.st.party.at.slice();
    const fled: any = L.resolveBattle(ran.st, ran.grid, { band: "nobut", hero: 0.6, fled: true }, {});
    expect(fled.result.fight.jailed).toBeUndefined();
    expect(ran.st.party.at).toEqual(at);

    const won = guarded("jail-won");
    expect(L.resolveBattle(won.st, won.grid, { band: "full", hero: 1 }, {}).result.fight.jailed).toBeUndefined();
  });

  test("losing to robbers or beasts is still the old defeat, not a jail", () => {
    const { st, grid } = world("jail-robbers");
    st.pause = { kind: "robbers", t: st.clock.t, strength: 5, terrain: ".", size: 4 };
    const out: any = L.resolveBattle(st, grid, { band: "miss", hero: 0 }, {});
    expect(out.result.fight.jailed).toBeUndefined();
    expect(out.result.fight.downed).toBe(true);
  });
});

// The party standing in a settlement of `kind`, with a townsman of `trade` met there.
function inSettlement(kind: string, trade = "smith", seed = `town-${kind}`) {
  const { st, grid } = world(seed);
  const place = st.places.find((p: any) => p.kind === kind);
  st.party.at = [place.x, place.y];
  st.party.rest = null;
  st.pause = null;
  const key = trade === "merchant" ? "markethall-market:0" : "smithy-market:0";
  const r: any = L.meetFolk(st, place.id, key, trade);
  expect(r.ok).toBe(true);
  return { st, grid, place, man: L.personById(st, r.id) };
}

describe("attack in a settlement", () => {
  test("a village's militia or a town's guards come; thinking better of it costs nothing", () => {
    const v = inSettlement("village");
    expect(L.attackBlock(v.st, v.man.id)).toBeNull();
    expect(L.attackFolk(v.st, v.grid, v.man.id).ok).toBe(true);
    expect(v.st.pause).toMatchObject({ kind: "robbers", town: v.place.id, target: v.man.id, strength: L.RULES.crime.town.militia.strength });
    expect(v.st.pause.count).toBeGreaterThanOrEqual(2);
    expect(v.st.pause.count).toBeLessThanOrEqual(3);
    expect(L.mergeSnapshot(v.st, clone(v.st), v.grid).pause).toMatchObject({ town: v.place.id, target: v.man.id });
    expect(L.attackBlock(v.st, v.man.id)).toBe("busy");
    const before = clone(v.st.standing);
    expect(L.resolve(v.st, v.grid, "flee").ok).toBe(false);
    expect(L.resolve(v.st, v.grid, "pass").ok).toBe(true);
    expect(v.st.pause).toBeNull();
    expect(v.st.standing).toEqual(before);

    const tw = inSettlement("town");
    L.attackFolk(tw.st, tw.grid, tw.man.id);
    expect(tw.st.pause).toMatchObject({ town: tw.place.id, strength: L.RULES.crime.town.guards.strength });
    expect(tw.st.pause.size).toBeGreaterThanOrEqual(4);
    expect(tw.st.pause.size).toBeLessThanOrEqual(6);
    // the grid battle stands among houses
    const setup: any = L.battleSetup(tw.st, tw.grid);
    expect(setup.town).toBe(true);
    const b: any = B.createBattle(setup);
    expect(Object.values(b.blockers).filter((k) => k === "house").length).toBeGreaterThanOrEqual(4);
  });

  test("nobody can be attacked from outside their settlement, nor a companion", () => {
    const v = inSettlement("village", "smith", "town-away");
    v.st.party.at = [v.place.x + 1, v.place.y];
    expect(L.attackBlock(v.st, v.man.id)).toBe("not_here");
    expect(L.attackBlock(v.st, "nobody")).toBe("no_one");
  });

  test("winning breaks out: the place, its lord and the repute drop hard, the person turns hostile", () => {
    const { st, grid, place, man } = inSettlement("village", "smith", "town-win");
    const g0 = Number(st.standing?.g?.[place.id] || 0);
    const r0 = L.fameNow(st).repute;
    L.attackFolk(st, grid, man.id);
    const out: any = L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
    expect(out.events.some((e: any) => e.k === "brokeout")).toBe(true);
    expect(out.result.fight.jailed).toBeUndefined();
    expect(Number(st.standing.g[place.id])).toBeLessThanOrEqual(g0 + L.RULES.crime.standing.town.place + 1);
    expect(L.fameNow(st).repute).toBeLessThan(r0 - 10);
    expect(L.standingOf(man.bond).tier).toBeLessThanOrEqual(-4);
  });

  test("losing is capture", () => {
    const { st, grid, man } = inSettlement("town", "smith", "town-lose");
    L.attackFolk(st, grid, man.id);
    const out: any = L.resolveBattle(st, grid, { band: "miss", hero: 0.1 }, {});
    expect(out.result.fight.jailed).toBeTruthy();
    expect(L.standingOf(man.bond).tier).toBeLessThanOrEqual(-4);
  });
});

describe("extortion", () => {
  test("every band of the roll does what it says, and every attempt is a deed", () => {
    const seen = new Set<string>();
    for (let n = 0; n < 60 && seen.size < 4; n++) {
      const { st, grid, place } = inSettlement("village", "smith", "squeeze");
      st.rngN = n * 5;
      st.ledger = null;
      const purse = st.party.purse;
      const g0 = Number(st.standing?.g?.[place.id] || 0);
      expect(L.extortBlock(st, place.id)).toBeNull();
      const out: any = L.extort(st, grid, place.id);
      expect(out.ok).toBe(true);
      const r = out.result;
      seen.add(r.band);
      expect(Number(st.standing.g[place.id])).toBeLessThan(g0);
      const [lo, hi] = L.RULES.crime.extort.village;
      if (r.band === "full") {
        expect(r.coins).toBeGreaterThanOrEqual(lo);
        expect(r.coins).toBeLessThanOrEqual(hi);
      } else if (r.band === "yesbut") {
        expect(r.coins).toBeGreaterThanOrEqual(Math.round(lo / 2));
        expect(r.coins).toBeLessThanOrEqual(Math.round(hi / 2));
      } else expect(r.coins).toBe(0);
      expect(st.party.purse).toBe(purse + r.coins);
      if (r.band === "miss") {
        expect(st.pause).toMatchObject({ kind: "robbers", town: place.id, extort: 1 });
        expect(L.resolve(st, grid, "pass").ok).toBe(false); // the watch is called: run or fight
        expect(L.resolve(st, grid, "flee").ok).toBe(true);
      } else expect(st.pause).toBeNull();
      expect(L.extortBlock(st, place.id)).toBe("soon");
      expect(L.mergeSnapshot(st, clone(st), grid).extorted[place.id]).toBeGreaterThan(st.clock.t);
    }
    expect([...seen].sort()).toEqual(["full", "miss", "nobut", "yesbut"]);
  });

  test("a merchant may be squeezed, a smith may not, and only where the party stands", () => {
    const m = inSettlement("town", "merchant", "squeeze-m");
    expect(L.extortBlock(m.st, m.man.id)).toBeNull();
    const out: any = L.extort(m.st, m.grid, m.man.id);
    expect(out.ok).toBe(true);
    if (out.result.coins) {
      expect(out.result.coins).toBeLessThanOrEqual(L.RULES.crime.extort.merchant[1]);
    }
    const s = inSettlement("town", "smith", "squeeze-s");
    expect(L.extortBlock(s.st, s.man.id)).toBe("no_one");
    expect(L.extortBlock(s.st, s.place.id)).toBe("no_one"); // a town is not squeezed whole
    const away = inSettlement("village", "smith", "squeeze-away");
    away.st.party.at = [away.place.x + 1, away.place.y];
    expect(L.extortBlock(away.st, away.place.id)).toBe("not_here");
  });
});
