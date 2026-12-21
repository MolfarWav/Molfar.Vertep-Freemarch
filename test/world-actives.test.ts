// The seven world actives: learned by rank from the hero or a companion, one use a day (a week for Live off
// the land), an effect kept with its end time on the party, and gone by the clock.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const copy = (value: any) => JSON.parse(JSON.stringify(value));
const SKILL: Record<string, [string, number]> = {
  read_the_land: ["scouting", 3], forced_march: ["scouting", 5], hidden_camp: ["survival", 3], live_off_the_land: ["survival", 5],
  name_your_price: ["haggling", 3], vanish: ["stealth", 5], recall: ["lore", 3],
};

// A world with the band, the prowlers and the hourly roadside rolls out of the way unless a test brings them back.
function world(seed = "world-actives") {
  const w: any = L.newWorld({ seed });
  w.state.band.cooldown = 1e8;
  w.state.prowlers = [];
  return w;
}
function heroWith(id: string, seed?: string) {
  const w = world(seed);
  const [skill, rank] = SKILL[id];
  w.state.party.sheet.skills[skill] = { rank, marks: 40 };
  return w;
}
const mateRec = (st: any, m: any) => (st.fighters || []).concat(st.people || []).find((x: any) => x.id === m.id);
// A cell far from every settlement (a camp there is out in the wild), with an open neighbour.
function wildCell(st: any, grid: any): number[] {
  for (let y = 2; y < grid.h - 2; y++) for (let x = 2; x < grid.w - 2; x++) {
    if (!L.passable(grid, x, y) || !L.passable(grid, x + 1, y)) continue;
    if (st.places.every((p: any) => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) > 6) && L.dangerAt(st, grid, x, y) >= 1) return [x, y];
  }
  throw new Error("no wild cell");
}

describe("learning and the wait", () => {
  test("every world active is ready in the catalogue and in WORLD_ACTIVES", () => {
    expect([...L.WORLD_ACTIVES].sort()).toEqual(Object.keys(SKILL).sort());
    for (const id of L.WORLD_ACTIVES) {
      const p = L.PERKS.find((x: any) => x.id === id);
      expect([p.skill, p.rank, p.where, p.kind, p.ready]).toEqual([...SKILL[id], "world", "active", true]);
    }
  });

  test("the hero learns each by rank, with no pick", () => {
    for (const id of L.WORLD_ACTIVES) {
      const w = world();
      const [skill, rank] = SKILL[id];
      w.state.party.sheet.skills[skill] = { rank: rank - 1, marks: 40 };
      expect(L.worldActives(w.state).some((a: any) => a.id === id)).toBe(false);
      expect(L.useWorldActive(w.state, w.grid, id)).toEqual({ ok: false, error: "not_learned" });
      w.state.party.sheet.skills[skill].rank = rank;
      expect(L.worldActives(w.state).find((a: any) => a.id === id)).toEqual({ id, ready: true, by: "hero" });
      expect(L.useWorldActive(w.state, w.grid, id).ok).toBe(true);
    }
    expect(L.useWorldActive(world().state, world().grid, "lunge")).toEqual({ ok: false, error: "unknown" });
  });

  test("a companion with the rank lends it to the party; one who is away does not", () => {
    for (const id of L.WORLD_ACTIVES) {
      const w = world();
      const m = w.state.party.mates[0];
      const rec = mateRec(w.state, m);
      rec.fighter.sheet = rec.fighter.sheet || L.newSheet("hunter", { attrs: false });
      const [skill, rank] = SKILL[id];
      rec.fighter.sheet.skills[skill] = { rank, marks: 40 };
      expect(L.worldActives(w.state).find((a: any) => a.id === id)?.by).toBe(m.who);
      m.away = 0;
      expect(L.partyKnowsActive(w.state, id)).toBe(false);
      expect(L.useWorldActive(w.state, w.grid, id).error).toBe("not_learned");
      delete m.away;
      expect(L.useWorldActive(w.state, w.grid, id).ok).toBe(true);
    }
  });

  test("a daily one waits a world day, the weekly one a week", () => {
    for (const id of L.WORLD_ACTIVES) {
      const w = heroWith(id);
      const st = w.state;
      const t0 = st.clock.t;
      expect(L.useWorldActive(st, w.grid, id).ok).toBe(true);
      const wait = id === "live_off_the_land" ? L.RULES.perkCooldown.weekly : L.RULES.perkCooldown.daily;
      expect(L.useWorldActive(st, w.grid, id)).toEqual({ ok: false, error: "cooldown", readyAt: t0 + wait });
      expect(L.worldActives(st).find((a: any) => a.id === id)).toMatchObject({ ready: false, readyAt: t0 + wait });
      st.clock.t = t0 + wait - 5;
      expect(L.useWorldActive(st, w.grid, id).error).toBe("cooldown");
      st.clock.t = t0 + wait;
      expect(L.worldActives(st).find((a: any) => a.id === id).ready).toBe(true);
      expect(L.useWorldActive(st, w.grid, id).ok).toBe(true);
    }
    expect(L.RULES.perkCooldown).toEqual({ daily: 1440, weekly: 10080 });
  });

  test("not during an encounter, nor once the party is dead; each use writes a journal line", () => {
    const w = heroWith("vanish");
    w.state.pause = { kind: "band", t: 0 };
    expect(L.useWorldActive(w.state, w.grid, "vanish").error).toBe("paused_by_event");
    w.state.pause = null;
    const r: any = L.useWorldActive(w.state, w.grid, "vanish");
    expect(w.state.log.at(-1)).toMatchObject({ k: "perkused", a: "vanish" });
    expect(L.eventText(w.state, r.events[0], "en")).toContain("cover your tracks");
    expect(L.eventText(w.state, r.events[0], "uk")).toContain("замітаєте сліди");
    const f = heroWith("forced_march");
    f.state.party.collapsed = true;
    expect(L.useWorldActive(f.state, f.grid, "forced_march").error).toBe("not_now");
  });
});

describe("the effects and their end", () => {
  test("Read the land reports the way ahead, and the report runs out after a day", () => {
    const w = heroWith("read_the_land");
    const st = w.state;
    const village = st.places.find((p: any) => p.kind === "village");
    expect(L.travelTo(st, w.grid, village.x, village.y).ok).toBe(true);
    const plain: any = L.useWorldActive(st, w.grid, "read_the_land");
    expect(plain.report.route).toBe(true);
    expect(plain.report.cells).toBeGreaterThan(0);
    expect(plain.report.notes.some((n: any) => n.k === "lair")).toBe(false);
    // a lair beside the way is in the report, and raises the level
    const again = heroWith("read_the_land");
    L.travelTo(again.state, again.grid, village.x, village.y);
    const mid = again.state.party.path[Math.floor(again.state.party.path.length / 2)];
    again.state.lairs.push({ id: "l99", x: mid[0], y: mid[1] + 1, ri: 0, foe: { kind: "beasts", strength: 3, family: "wolves" }, found: false, cd: 0 });
    const r: any = L.useWorldActive(again.state, again.grid, "read_the_land");
    expect(r.report.notes).toContainEqual({ k: "lair", n: 1 });
    expect(r.report.level).toBe(Math.min(3, plain.report.level + 1));
    expect(again.state.lairs.find((l: any) => l.id === "l99").found).toBe(false); // reading the land marks nothing
    // not walking: the land around the party
    const still = heroWith("read_the_land");
    const around: any = L.useWorldActive(still.state, still.grid, "read_the_land");
    expect(around.report).toMatchObject({ route: false, cells: 0, until: still.state.clock.t + 1440 });
    expect(still.state.party.readLand).toEqual(around.report);
    // the party stands in its town: nothing comes, and the report is gone after its day
    L.advance(still.state, still.grid, 1435);
    expect(still.state.party.readLand).toBeDefined();
    L.advance(still.state, still.grid, 5);
    expect(still.state.party.readLand).toBeUndefined();
  });

  test("Forced march: half again as fast for a day, then the party is tired", () => {
    const go = (on: boolean) => {
      const w = heroWith("forced_march");
      const village = w.state.places.find((p: any) => p.kind === "village");
      L.travelTo(w.state, w.grid, village.x, village.y);
      if (on) expect(L.useWorldActive(w.state, w.grid, "forced_march").ok).toBe(true);
      L.advance(w.state, w.grid, 5);
      return w.state.party.leg;
    };
    expect(L.RULES.worldActive.march).toBe(1.5);
    expect(go(true)).toBeCloseTo(go(false) * 1.5, 6);
    // its day runs out where the party stands still: the bar drops to the warning line
    const w = heroWith("forced_march");
    w.state.party.stamina = 100;
    const r: any = L.useWorldActive(w.state, w.grid, "forced_march");
    expect(r.until).toBe(w.state.clock.t + 1440);
    L.advance(w.state, w.grid, 1435);
    expect(L.fxOn(w.state, "forced_march")).toBe(true);
    const out: any = L.advance(w.state, w.grid, 5);
    expect(L.fxOn(w.state, "forced_march")).toBe(false);
    expect(w.state.party.perkFx.forced_march).toBeUndefined();
    expect(w.state.party.stamina).toBeLessThanOrEqual(L.RULES.stamina.warn);
    expect(w.state.party.tired).toBeGreaterThanOrEqual(1);
    expect(out.events.some((e: any) => e.k === "marchend")).toBe(true);
  });

  test("Hidden camp halves what finds the camp until the night ends", () => {
    const save = { danger: L.RULES.danger.slice(), camp: L.RULES.campDanger };
    try {
      // every hour of a camp out here would bring someone half the time: the hidden one only a quarter, and only in
      // hours the open one is found too (the same die)
      L.RULES.danger.splice(0, 4, 0.5, 0.5, 0.5, 0.5);
      L.RULES.campDanger = 1;
      let open = 0, hidden = 0;
      for (let h = 0; h < 40; h++) {
        const met = [false, true].map((hide) => {
          const w = heroWith("hidden_camp");
          w.state.party.at = wildCell(w.state, w.grid);
          w.state.clock.t = h * 60;
          if (hide) expect(L.useWorldActive(w.state, w.grid, "hidden_camp").ok).toBe(true);
          L.campParty(w.state, 2);
          L.advance(w.state, w.grid, 60);
          return !!w.state.pause && w.state.pause.kind !== "quest";
        });
        if (met[1]) expect(met[0]).toBe(true);
        open += met[0] ? 1 : 0;
        hidden += met[1] ? 1 : 0;
      }
      expect(open).toBeGreaterThan(hidden);
      expect(hidden).toBeGreaterThan(0);
    } finally {
      L.RULES.danger.splice(0, 4, ...save.danger);
      L.RULES.campDanger = save.camp;
    }
    // it lasts to the end of the coming night (05:00) and is gone after
    const w = heroWith("hidden_camp");
    const r: any = L.useWorldActive(w.state, w.grid, "hidden_camp");
    expect(L.clockOf(r.until).hour).toBe(L.RULES.nightEnd);
    expect(r.until).toBeGreaterThan(w.state.clock.t);
    expect(r.until - w.state.clock.t).toBeLessThanOrEqual(1440);
    L.advance(w.state, w.grid, r.until - w.state.clock.t - 5);
    expect(L.fxOn(w.state, "hidden_camp")).toBe(true);
    L.advance(w.state, w.grid, 5);
    expect(L.fxOn(w.state, "hidden_camp")).toBe(false);
  }, 20000); // 80 fresh worlds an hour each; now each lays its companies' rounds (about 25 ms, measured) for their deeds

  test("Hidden camp: the band and prowlers pass a hidden camp by about half the time", () => {
    let passed = 0, met = 0;
    for (let h = 0; h < 30; h++) {
      const w = heroWith("hidden_camp");
      const st = w.state;
      const at = wildCell(st, w.grid);
      st.party.at = at;
      st.clock.t = h * 60 + 5;
      L.useWorldActive(st, w.grid, "hidden_camp");
      L.campParty(st, 2);
      Object.assign(st.band, { at: [at[0] + 1, at[1]], path: [], cooldown: 0, until: 1e8, goal: { kind: "rest", place: st.band.goal.place, phase: "stay" } });
      const out: any = L.advance(st, w.grid, 5);
      if (out.events.some((e: any) => e.k === "campunseen")) passed++;
      if (st.pause && st.pause.kind === "band") met++;
    }
    expect(passed).toBeGreaterThan(0);
    expect(met).toBeGreaterThan(0);
    expect(passed + met).toBe(30);
  });

  test("Live off the land waives the living bill that falls due within the week, not the next one", () => {
    const w = heroWith("live_off_the_land");
    const st = w.state;
    st.party.purse = 100;
    st.ledger.opening = 100;
    st.clock.t = 1435;
    st.party.living = { level: "modest", next: "modest", due: 1440, warned: true };
    expect(L.useWorldActive(st, w.grid, "live_off_the_land").until).toBe(1435 + 7 * 1440);
    L.advance(st, w.grid, 5);
    expect(st.ledger.out.living).toBe(0);
    expect(st.log.some((e: any) => e.k === "livingpaid" && e.n === 0)).toBe(true);
    expect(st.party.living.due).toBe(1440 + 7 * 1440);
    // the week is over before the next bill: it is charged
    st.clock.t = st.party.living.due - 5;
    expect(L.fxOn(st, "live_off_the_land")).toBe(false);
    L.advance(st, w.grid, 5);
    // the bill follows the local bread price, so compare with what was charged
    const paid = st.log.filter((e: any) => e.k === "livingpaid").at(-1);
    expect(paid.n).toBeGreaterThan(0);
    expect(st.ledger.out.living).toBe(paid.n);
  });

  test("Name your price: the first contract taken in the day pays a fifth more, and the word is spent", () => {
    const w = heroWith("name_your_price");
    const st = w.state;
    const c = st.guild.board.find((x: any) => !x.taken && !x.done);
    const other = st.guild.board.find((x: any) => x !== c && !x.taken && !x.done);
    expect(L.useWorldActive(st, w.grid, "name_your_price").until).toBe(st.clock.t + 1440);
    expect(L.takeContract(st, c.id).ok).toBe(true);
    expect(c.priced).toBe(1);
    expect(L.fxOn(st, "name_your_price")).toBe(false);
    if (other) {
      expect(L.takeContract(st, other.id).ok).toBe(true);
      expect(other.priced).toBeUndefined();
    }
    // the mark survives a snapshot, and the pay is a fifth more when the guild pays it
    const saved = L.mergeSnapshot(st, copy(st), w.grid);
    expect(saved.guild.board.find((x: any) => x.id === c.id).priced).toBe(1);
  });

  test("Name your price on a contract already done: its pay at the guild is a fifth more; unused, it runs out", () => {
    const pay = (on: boolean, wait = 0) => {
      const w = heroWith("name_your_price", "rewards");
      const st = w.state;
      st.band.cooldown = 1e8;
      const town = L.placeById(st, st.guild.place);
      const village = st.places.find((p: any) => p.kind === "village");
      let id = "";
      for (let i = 1; i < 10000; i++) if (L.rng(st.seed, "refusal", `c${i}`)() >= L.RULES.refusalChance) { id = `c${i}`; break; }
      st.guild.board = [{ id, kind: "carry", target: village.id, rank: "F", reward: 20, due: 5, taken: false, done: true, pay: { kind: "coins", coins: 20 } }];
      if (on) L.useWorldActive(st, w.grid, "name_your_price");
      st.clock.t += wait;
      // step out of the town and back in: the guild pays what is done
      const next = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => [town.x + x, town.y + y]).find(([x, y]) => L.findPath(w.grid, st.party.at, [x, y])?.path.length === 1)!;
      for (const to of [next, [town.x, town.y]]) {
        L.travelTo(st, w.grid, to[0], to[1]);
        for (let i = 0; st.party.path.length && i < 100; i++) {
          L.advance(st, w.grid, 60);
          if (st.pause) L.resolve(st, w.grid, ["traveller", "quest"].includes(st.pause.kind) ? "pass" : "fight");
        }
      }
      return st.ledger.in.contract;
    };
    expect(pay(false)).toBe(20);
    expect(pay(true)).toBe(24);
    expect(pay(true, 1440)).toBe(20);
  });

  test("Vanish: the band cannot fall on the party for a day", () => {
    const meet = (on: boolean, wait = 0) => {
      const w = heroWith("vanish");
      const st = w.state;
      const at = wildCell(st, w.grid);
      st.party.at = at;
      if (on) L.useWorldActive(st, w.grid, "vanish");
      st.clock.t += wait;
      Object.assign(st.band, { at: [at[0] + 1, at[1]], path: [], cooldown: 0, until: 1e8, goal: { kind: "rest", place: st.band.goal.place, phase: "stay" } });
      L.advance(st, w.grid, 5);
      return st.pause ? st.pause.kind : null;
    };
    expect(meet(false)).toBe("band");
    expect(meet(true)).toBe(null);
    expect(meet(true, 1430)).toBe(null); // the band's check falls at 1435, still inside the day
    expect(meet(true, 1435)).toBe("band"); // at 1440 the day is over
  });

  test("Recall: the nearest unknown lair, then a place, then a spot, then a settlement's fact", () => {
    const w = heroWith("recall");
    const st = w.state;
    const [x, y] = st.party.at;
    st.lairs.push({ id: "l99", x: x + 3, y, ri: 0, foe: { kind: "robbers", strength: 3, size: 3 }, found: false, cd: 0 });
    const r: any = L.useWorldActive(st, w.grid, "recall");
    expect(r.fact).toMatchObject({ k: "hideout", a: "l99", dir: "e", d: 3 });
    expect(st.lairs.find((l: any) => l.id === "l99").found).toBe(true);
    expect(st.party.recalled).toEqual(r.fact);
    // with every lair, place and spot known: a fact of the nearest settlement, the same for the same seed and clock
    const facts = [0, 1].map(() => {
      const v = heroWith("recall");
      for (const l of v.state.lairs) l.found = true;
      for (const p of v.state.places) p.found = true;
      for (const s of v.state.sites || []) s.found = true;
      return (L.useWorldActive(v.state, v.grid, "recall") as any).fact;
    });
    expect(facts[0]).toEqual(facts[1]);
    expect(["cheap", "dear", "ruler"]).toContain(facts[0].k);
    expect(facts[0].a).toBe(st.guild.place);
    // a place not yet found, within reach
    const p = heroWith("recall");
    for (const l of p.state.lairs) l.found = true;
    const hidden = p.state.places.filter((q: any) => q.id !== p.state.guild.place).sort((a: any, b: any) => Math.max(Math.abs(a.x - x), Math.abs(a.y - y)) - Math.max(Math.abs(b.x - x), Math.abs(b.y - y)))[0];
    for (const q of p.state.places) q.found = q !== hidden;
    if (Math.max(Math.abs(hidden.x - x), Math.abs(hidden.y - y)) <= L.RULES.worldActive.recallRadius) {
      const f: any = L.useWorldActive(p.state, p.grid, "recall");
      expect(f.fact).toMatchObject({ k: "place", a: hidden.id });
      expect(hidden.found).toBe(true);
    }
  });
});

describe("saves", () => {
  test("an old save without the record loads, and reads as never used", () => {
    const w = heroWith("vanish");
    w.state.party.xp = 1e6; // a high rank: the guild's cap lets Stealth stay at 5 through a snapshot
    const old = copy(w.state);
    delete old.party.perkUsed;
    delete old.party.perkFx;
    const merged = L.mergeSnapshot(old, copy(old), w.grid);
    expect(merged).not.toBeNull();
    expect(L.worldActives(merged).find((a: any) => a.id === "vanish").ready).toBe(true);
    expect(L.useWorldActive(merged, w.grid, "vanish").ok).toBe(true);
  });

  test("a snapshot keeps the record and the effects, clamped to what each can last; a page without them keeps the stored ones", () => {
    const w = heroWith("forced_march");
    L.useWorldActive(w.state, w.grid, "forced_march");
    const raw = copy(w.state);
    const kept = L.mergeSnapshot(w.state, raw, w.grid);
    expect(kept.party.perkUsed).toEqual(w.state.party.perkUsed);
    expect(kept.party.perkFx).toEqual(w.state.party.perkFx);
    const long = copy(w.state);
    long.party.perkFx.forced_march = 1e7;
    long.party.perkUsed.bogus = 5;
    const clamped = L.mergeSnapshot(w.state, long, w.grid);
    expect(clamped.party.perkFx.forced_march).toBe(w.state.party.perkUsed.forced_march + 1440);
    expect(clamped.party.perkUsed.bogus).toBeUndefined();
    const oldPage = copy(w.state);
    delete oldPage.party.perkUsed;
    delete oldPage.party.perkFx;
    expect(L.mergeSnapshot(w.state, oldPage, w.grid).party.perkFx).toEqual(w.state.party.perkFx);
  });
});
