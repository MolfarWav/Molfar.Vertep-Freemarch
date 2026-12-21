import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

// Odd jobs in a settlement (`RULES.work`): a stint a day for a few coins and a skill mark,
// plus the raised guild coins and the slower skill pace that came with them.
const W = L.RULES.work;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function at(seed: string) {
  const w = L.newWorld({ seed, lang: "en" });
  const st: any = w.state;
  st.band.cooldown = 1e8;
  const home = st.places.find((p: any) => p.id === st.guild.place);
  return { grid: w.grid, st, home };
}
const marks = (st: any, k: string) => st.party.sheet.skills[k]?.marks || 0;
const inWork = (st: any) => (st.ledger ? st.ledger.in.work : 0);
const askPay = (band: string) => (W.pay[band] || [0, 0]).map((n: number) => Math.round(n * W.ask.times));

describe("odd jobs", () => {
  test("a stint pays within its band, goes to the ledger, marks the job's skill and passes the hours", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 80 && seen.size < 4; i++) {
      const { st, grid } = at(`work-${i}`);
      const job = L.WORK_JOBS[i % L.WORK_JOBS.length];
      const skill = W.jobs[job];
      const purse = st.party.purse, ledger = inWork(st), m = marks(st, skill), t = st.clock.t;
      const out: any = L.work(st, grid, job, false);
      expect(out.ok).toBe(true);
      seen.add(out.band);
      expect(out.band).toBe(L.bandOf(out.roll.total));
      if (out.band === "miss") expect(out.coins).toBe(0);
      else {
        const [lo, hi] = W.pay[out.band];
        expect(out.coins).toBeGreaterThanOrEqual(lo);
        expect(out.coins).toBeLessThanOrEqual(hi);
      }
      expect(st.party.purse - purse).toBe(out.coins);
      expect(inWork(st) - ledger).toBe(out.coins);
      expect(marks(st, skill)).toBe(m + 1);
      expect(st.clock.t).toBe(t + W.hours * 60);
      expect(st.party.worked).toBe(L.clockOf(t).day);
      expect(out.events.find((e: any) => e.k === "work")).toMatchObject({ a: job, b: out.band, n: out.coins });
    }
    expect([...seen].sort()).toEqual(["full", "miss", "nobut", "yesbut"]);
  });
  test("asking for more multiplies the pay of the band and marks Haggling", () => {
    let paid = false;
    for (let i = 0; i < 40 && !paid; i++) {
      const { st, grid } = at(`work-ask-${i}`);
      const h = marks(st, "haggling"), sm = marks(st, "maces");
      const out: any = L.work(st, grid, "smith", true);
      expect(out.ok).toBe(true);
      expect(out.roll.mod).toBe(L.skillRank(st.party.sheet, "maces") + W.ask.mod + L.skillRank(st.party.sheet, "haggling"));
      expect(marks(st, "haggling")).toBe(h + 1);
      expect(marks(st, "maces")).toBe(sm + 1);
      expect(out.events.find((e: any) => e.k === "work").c).toBe("ask");
      if (out.band === "miss") { expect(out.coins).toBe(0); continue; }
      const [lo, hi] = askPay(out.band);
      expect(out.coins).toBeGreaterThanOrEqual(lo);
      expect(out.coins).toBeLessThanOrEqual(hi);
      paid = true;
    }
    expect(paid).toBe(true);
    const { st } = at("work-offer");
    const offer: any = L.workOffer(st, "merchant");
    expect(offer).toMatchObject({ job: "merchant", skill: "haggling", hours: W.hours, ready: true });
    expect(offer.ask.pay.full).toEqual(askPay("full"));
    expect(offer.plain.pay.full).toEqual(W.pay.full);
    expect(offer.ask.mod).toBe(offer.plain.mod + W.ask.mod + L.skillRank(st.party.sheet, "haggling"));
    expect(L.workOffer(st, "dragon")).toBeNull();
  });
  test("once a world day: a second stint is refused, the next day works again", () => {
    const { st, grid } = at("work-day");
    expect((L.work(st, grid, "porter", false) as any).ok).toBe(true);
    const after = clone(st);
    expect(L.work(st, grid, "porter", false)).toEqual({ ok: false, error: "worked_today" });
    expect(L.work(st, grid, "priest", false)).toEqual({ ok: false, error: "worked_today" });
    expect(st).toEqual(after);
    expect((L.workOffer(st, "porter") as any)).toMatchObject({ ready: false, why: "worked_today" });
    st.clock.t = 1440; // day 2, 06:00
    expect((L.work(st, grid, "porter", false) as any).ok).toBe(true);
    expect(st.party.worked).toBe(2);
  });
  test("only in a town or village, within the hours, and not while busy", () => {
    const { st, grid, home } = at("work-where");
    expect(L.work(st, grid, "nope", false)).toEqual({ ok: false, error: "bad_job" });
    st.clock.t = 9 * 60; // 15:00
    expect(L.work(st, grid, "smith", false)).toEqual({ ok: false, error: "closed" });
    st.clock.t = 1440 - 60; // day 2, 05:00
    expect(L.work(st, grid, "smith", false)).toEqual({ ok: false, error: "closed" });
    st.clock.t = W.open[1] * 60 - 360; // the last opening hour
    expect(L.clockOf(st.clock.t).hour).toBe(W.open[1]);
    const ok = clone(st);
    st.party.at = [home.x + 1, home.y];
    if (L.placeAtCell(st, home.x + 1, home.y)) st.party.at = [home.x - 1, home.y];
    expect(L.work(st, grid, "smith", false)).toEqual({ ok: false, error: "not_here" });
    Object.assign(st, clone(ok));
    st.party.purse = 1000;
    expect((L.lodge(st) as any).ok).toBe(true);
    expect(L.work(st, grid, "smith", false)).toEqual({ ok: false, error: "busy" });
    Object.assign(st, clone(ok));
    st.pause = { kind: "band", t: st.clock.t };
    expect(L.work(st, grid, "smith", false)).toEqual({ ok: false, error: "paused_by_event" });
    Object.assign(st, clone(ok));
    expect((L.work(st, grid, "smith", false) as any).ok).toBe(true);
    // a village works too
    const v = at("work-village");
    const village = v.st.places.find((p: any) => p.kind === "village");
    v.st.party.at = [village.x, village.y];
    expect((L.work(v.st, v.grid, "innkeeper", false) as any).ok).toBe(true);
  });
  test("an encounter during the stint commits nothing", () => {
    let tried = 0;
    for (let i = 0; i < 30; i++) {
      const { st, grid } = at(`work-cut-${i}`);
      const towns = st.places.filter((p: any) => ["town", "castle", "fortress"].includes(p.kind));
      const village = st.places.find((p: any) => p.kind === "village" && towns.every((t: any) => Math.max(Math.abs(t.x - p.x), Math.abs(t.y - p.y)) > 1));
      if (!village) continue;
      st.party.at = [village.x, village.y];
      st.band.at = [village.x, village.y];
      st.band.cooldown = 0;
      const before = clone(st);
      const out: any = L.work(st, grid, "porter", false);
      if (out.ok) continue; // the band walked off or let the party by: try another world
      tried++;
      expect(out).toEqual({ ok: false, error: "work_interrupted" });
      expect(st).toEqual(before);
      break;
    }
    expect(tried).toBe(1);
  });
  test("a page snapshot cannot move the day of the last stint back", () => {
    const { st, grid } = at("work-snap");
    expect((L.work(st, grid, "merchant", false) as any).ok).toBe(true);
    const day = st.party.worked;
    for (const worked of [undefined, null, 0, day - 1, "x"]) {
      const raw = clone(st);
      if (worked === undefined) delete raw.party.worked;
      else raw.party.worked = worked;
      const saved: any = L.mergeSnapshot(st, raw, grid);
      expect(saved.party.worked).toBe(day);
      expect(L.work(saved, grid, "merchant", false)).toEqual({ ok: false, error: "worked_today" });
    }
    // nor set it past today
    const fresh = at("work-snap-2");
    const raw = clone(fresh.st);
    raw.party.worked = 99;
    expect((L.mergeSnapshot(fresh.st, raw, fresh.grid) as any).party.worked).toBe(L.clockOf(fresh.st.clock.t).day);
  });
});

// A stand-in for the engine's host, as in test/land-routes.test.ts (no model calls needed here).
function fakeHost() {
  const files = new Map<string, string>();
  return {
    files,
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
    },
    llm: { results: {} as any, request(key: string, req: any) { this.pending = { key, req }; }, pending: null as any },
  };
}
function call(host: any, method: string, path: string, body?: any) {
  for (let pass = 0; pass < 3; pass++) {
    const out: any = L.handleRoute({ method, path, body, query: {} } as any, host);
    if (!out || !out.__llmPending) return out;
    host.llm.results = { [host.llm.pending.key]: { text: "", model: "error", error: "no model" } };
  }
  throw new Error("the route kept asking");
}

describe("the work route", () => {
  test("works once a day end to end and saves the state", () => {
    const host = fakeHost();
    expect(call(host, "POST", "/land/saves", { seed: "work-route", lang: "en" }).status).toBe(201);
    const before = call(host, "GET", "/land/saves/w1").json.state;
    const r = call(host, "POST", "/land/saves/w1/work", { job: "porter" });
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(r.json.state.party.purse - before.party.purse).toBe(r.json.coins);
    expect(r.json.state.party.worked).toBe(1);
    expect(call(host, "GET", "/land/saves/w1").json.state).toEqual(r.json.state);
    const again = call(host, "POST", "/land/saves/w1/work", { job: "smith", ask: true });
    expect(again.status).toBe(409);
    expect(JSON.stringify(again.json)).toContain("worked_today");
    expect(call(host, "POST", "/land/saves/w1/work", { job: "dragon" }).status).toBe(409);
  });
});

describe("raised guild coins", () => {
  test("a coins contract pays the raised coins; its XP still follows the reward", () => {
    let c: any = null;
    for (let i = 0; i < 50 && !c; i++) c = at(`coins-${i}`).st.guild.board.find((x: any) => x.pay.kind === "coins");
    expect(c.pay.coins).toBe(Math.round(c.reward * L.RULES.payCoinRaise));
    expect(L.contractCoins("coins", c.reward)).toBe(Math.round(c.reward * 1.25));
    expect(L.contractCoins("item", 20)).toBe(Math.ceil(20 * L.RULES.payCoinFraction * 1.25));
    expect(L.contractXp({ ...c, pay: { kind: "coins", coins: 999 } })).toBe(L.contractXp(c));
    const R = L.RULES as any;
    const rank = Math.max(0, R.ranks.indexOf(c.rank));
    expect(L.contractXp(c)).toBe(Math.round(((R.xpContract[c.kind] || 0) * (rank + 1) + c.reward) * (R.xpContractShare[rank] ?? 1)));
  });
  test("a page cannot keep the old coins: the snapshot recounts them", () => {
    const { st, grid } = at("coins-snap");
    const raw = clone(st);
    for (const c of raw.guild.board) c.pay.coins = 1;
    const saved: any = L.mergeSnapshot(st, raw, grid);
    for (const c of saved.guild.board) expect(c.pay.coins).toBe(L.contractCoins(c.pay.kind, c.reward));
  });
});

describe("the slower skill pace", () => {
  test("a long rest at the inn gives at most one Healing mark", () => {
    const { st, grid } = at("heal-inn");
    st.party.hp = 1;
    st.party.purse = 1000;
    const before = marks(st, "healing");
    expect((L.lodge(st) as any).ok).toBe(true);
    for (let i = 0; i < 30 && st.party.rest && !st.pause; i++) L.advance(st, grid, 60);
    expect(st.party.rest).toBeNull();
    expect(st.party.hp).toBeGreaterThan(1);
    expect(marks(st, "healing")).toBe(before + 1);
  });
  test("the thresholds climb so rank 5 asks for many deeds", () => {
    expect(L.SKILL_THRESHOLDS).toEqual(L.RULES.sheet.skillThresholds);
    for (let i = 1; i < L.SKILL_THRESHOLDS.length; i++) expect(L.SKILL_THRESHOLDS[i]).toBeGreaterThan(L.SKILL_THRESHOLDS[i - 1]);
  });
});
