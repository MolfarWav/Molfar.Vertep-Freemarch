// A job agreed in a talk becomes a quest. Code checks who may ask, builds the record (village, pay, days),
// the village asks for the party on arrival, and ending the quest settles the job.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const clone = (x: any) => JSON.parse(JSON.stringify(x));
// A world with every place found, the party in the guild town and the guild master warm enough to ask.
function world(seed = "talk-job-1") {
  const w: any = L.newWorld({ seed });
  const st = w.state;
  for (const p of st.places) p.found = true;
  st.guild.board = []; st.guild.nextPostDay = 1e6;
  const town = L.placeById(st, st.guild.place);
  st.party.at = [town.x, town.y];
  const master = st.people.find((x: any) => x.role === "guildmaster");
  for (const k of ["trust", "respect", "affection"]) master.bond[k] = 20;
  return { ...w, st, master, town };
}
const offerOf = (w: any, over: any = {}) => {
  const places = L.jobPlaces(w.st, w.master.id);
  return { title: "Ore before the frost", trouble: "The passes close soon and we need ore to keep the forges warm.", truth: "The ore lies in the old shaft, and a hermit guards it.", task: "fetch", place: places[0].id, ...over };
};
// Put the party one step from a cell (the arrival happens on the step into it).
function approach(st: any, grid: any, to: number[]) {
  const free = (x: number, y: number) => L.passable(grid, x, y);
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const a = [to[0] + dx * 2, to[1] + dy * 2];
    if (!free(a[0], a[1]) || (!dx && !dy)) continue;
    const b = [to[0] + dx, to[1] + dy];
    if ((dx === 0 || dy === 0) && free(b[0], b[1])) {
      st.party.at = a; st.party.path = [b, to]; st.party.dest = null; st.party.leg = 1e4; st.party.rest = null;
      return;
    }
  }
  throw new Error("no approach");
}

describe("who may ask for a job", () => {
  test("the guild master, here and warm enough, with a village to send the party to", () => {
    const w = world();
    const offer: any = L.jobOffer(w.st, w.master.id, L.RULES.talk.vibe.jobFrom, L.RULES.talk.vibe.jobAfter);
    expect(offer).not.toBeNull();
    expect(offer.places.length).toBeGreaterThan(0);
    expect(offer.places.length).toBeLessThanOrEqual(L.RULES.job.places);
    for (const id of offer.places) {
      const v = L.placeById(w.st, id);
      expect(v.kind).toBe("village");
      const d = Math.max(Math.abs(v.x - w.st.party.at[0]), Math.abs(v.y - w.st.party.at[1]));
      expect(d).toBeGreaterThanOrEqual(L.RULES.job.near[0]);
      expect(d).toBeLessThanOrEqual(L.RULES.job.near[1]);
    }
  });
  test("not a stranger, not from afar, not when cold, not with one open, not in a pause, not right after one", () => {
    const w = world();
    expect(L.jobBlock(w.st, "nobody")).toBe("no_one");
    const trader = w.st.people.find((x: any) => !["guildmaster", "lord", "head", "townsfolk"].includes(x.role));
    if (trader) expect(L.jobBlock(w.st, trader.id)).toBe("no_one");
    const cold = clone(w.st);
    for (const k of ["trust", "respect", "affection"]) L.personById(cold, w.master.id).bond[k] = -30;
    expect(L.jobBlock(cold, w.master.id)).toBe("trust");
    const far = clone(w.st);
    far.party.at = [0, 0];
    expect(L.jobBlock(far, w.master.id)).toBe("not_here");
    const busy = clone(w.st);
    busy.pause = { kind: "band" };
    expect(L.jobBlock(busy, w.master.id)).toBe("busy");
    expect(L.takeJob(w.st, w.master.id, offerOf(w)).ok).toBe(true);
    expect(L.jobBlock(w.st, w.master.id)).toBe("open");
    expect(L.jobOffer(w.st, w.master.id, L.RULES.talk.vibe.jobFrom, L.RULES.talk.vibe.jobAfter)).toBeNull();
  });
});

describe("taking the job", () => {
  test("code builds the record: a village from its list, the size and pay from its own tables, a deadline", () => {
    const w = world();
    const o = offerOf(w);
    const r: any = L.takeJob(w.st, w.master.id, { ...o, reward: 9999, size: "matter", due: 1, giver: "x" });
    expect(r.ok).toBe(true);
    const j = w.st.job;
    expect(j).toMatchObject({ giver: w.master.id, place: o.place, task: "fetch", size: L.JOB_TASKS.fetch, title: o.title });
    const [lo, hi] = L.RULES.job.reward[j.size as "trifle"];
    expect(j.reward).toBeGreaterThanOrEqual(lo);
    expect(j.reward).toBeLessThanOrEqual(hi * L.RULES.ranks.length);
    expect(j.due).toBeGreaterThan(w.st.clock.t + L.RULES.job.days[j.size as "trifle"] * 1440 - 1);
    expect(r.events.map((e: any) => e.k)).toEqual(["jobtaken"]);
    expect(L.eventText(w.st, r.events[0], "en")).toContain(L.placeById(w.st, o.place).name);
  });
  test("a village or task outside the closed lists, or an empty text, is refused", () => {
    const w = world();
    const far = w.st.places.find((p: any) => p.kind !== "village");
    expect(L.takeJob(w.st, w.master.id, offerOf(w, { place: far.id })).error).toBe("bad_job");
    expect(L.takeJob(w.st, w.master.id, offerOf(w, { place: "nowhere" })).error).toBe("bad_job");
    expect(L.takeJob(w.st, w.master.id, offerOf(w, { task: "conquer" })).error).toBe("bad_job");
    expect(L.takeJob(w.st, w.master.id, offerOf(w, { truth: "  " })).error).toBe("bad_job");
    expect(w.st.job == null).toBe(true);
  });
  test("every task has a size the quests have", () => {
    for (const size of Object.values(L.JOB_TASKS)) expect(L.RULES.questSizes).toContain(size);
  });
  test("giving it up costs the giver's trust and frees the slot after the gap", () => {
    const w = world();
    L.takeJob(w.st, w.master.id, offerOf(w));
    const before = w.master.bond.trust;
    const r: any = L.dropJob(w.st);
    expect(r.ok).toBe(true);
    expect(w.st.job).toBeNull();
    expect(w.master.bond.trust).toBeLessThanOrEqual(before);
    expect(L.jobBlock(w.st, w.master.id)).toBe("later");
    w.st.clock.t += L.RULES.job.gap;
    expect(L.jobBlock(w.st, w.master.id)).toBeNull();
  });
});

describe("the village asks, the quest settles the job", () => {
  const taken = (seed?: string) => {
    const w = world(seed);
    const o = offerOf(w);
    L.takeJob(w.st, w.master.id, o);
    return { ...w, o, place: L.placeById(w.st, o.place) };
  };
  test("arriving opens an assembled quest with the job's texts as its premise, of the task's size", () => {
    const w = taken();
    approach(w.st, w.grid, [w.place.x, w.place.y]);
    L.advance(w.st, w.grid, 60);
    expect(w.st.pause).toMatchObject({ kind: "quest", frame: "gen", job: w.st.job.id, giver: w.master.id, want: w.st.job.size });
    expect(w.st.pause.premise).toEqual({ id: "talk", title: w.o.title, trouble: w.o.trouble, truth: w.o.truth });
    expect(w.st.pause.entry).toMatchObject({ giver: w.master.id, place: w.place.id });
    expect(w.st.log.some((e: any) => e.k === "questoffer")).toBe(true);
  });
  test("played to an end it pays the code's reward, closes the job and warms the giver; the quest's own coins stay separate", () => {
    const w = taken();
    approach(w.st, w.grid, [w.place.x, w.place.y]);
    L.advance(w.st, w.grid, 60);
    L.resolve(w.st, w.grid, "accept", { frame: "gen", size: w.st.job.size });
    const reward = w.st.job.reward, purse = w.st.party.purse, trust = w.master.bond.trust;
    const out: any = L.settleQuest(w.st, w.grid, { coins: 0 });
    expect(out.ok).toBe(true);
    expect(out.result).toMatchObject({ jobPaid: reward });
    expect(w.st.party.purse).toBe(purse + reward);
    expect(w.st.job).toBeNull();
    expect(w.master.bond.trust).toBeGreaterThanOrEqual(trust);
    expect(out.events.some((e: any) => e.k === "jobdone" && e.n === reward)).toBe(true);
  });
  test("a plain failure closes it with no pay; walking away keeps it for the next visit", () => {
    const f = taken("talk-job-fail");
    approach(f.st, f.grid, [f.place.x, f.place.y]);
    L.advance(f.st, f.grid, 60);
    L.resolve(f.st, f.grid, "accept", { frame: "gen", size: f.st.job.size });
    const purse = f.st.party.purse;
    const out: any = L.settleQuest(f.st, f.grid, {}, { finish: "failed" });
    expect(f.st.job).toBeNull();
    expect(out.result.jobPaid).toBe(0);
    expect(f.st.party.purse).toBe(purse);
    expect(out.events.some((e: any) => e.k === "joblost")).toBe(true);

    const w = taken("talk-job-walk");
    approach(w.st, w.grid, [w.place.x, w.place.y]);
    L.advance(w.st, w.grid, 60);
    L.resolve(w.st, w.grid, "accept", { frame: "gen", size: w.st.job.size });
    L.settleQuest(w.st, w.grid, {}, { optOut: true });
    expect(w.st.job).not.toBeNull();
    // standing in the village, the party can begin it again
    expect(L.startJob(w.st).ok).toBe(true);
    expect(w.st.pause).toMatchObject({ job: w.st.job.id });
  });
  test("passing the invitation keeps the job; starting it elsewhere is refused", () => {
    const w = taken();
    expect(L.startJob(w.st).error).toBe("not_here");
    approach(w.st, w.grid, [w.place.x, w.place.y]);
    L.advance(w.st, w.grid, 60);
    L.resolve(w.st, w.grid, "pass");
    expect(w.st.job).not.toBeNull();
    expect(L.startJob(w.st).ok).toBe(true);
  });
  test("a missed deadline closes the job and counts against the giver, but not while its quest is played", () => {
    const day = (st: any) => Math.ceil((st.job.due + 1) / 1440) * 1440;
    const w = taken();
    w.st.clock.t = day(w.st) - L.RULES.substep;
    w.st.party.path = []; w.st.party.dest = null;
    const before = w.master.bond.trust;
    L.advance(w.st, w.grid, L.RULES.substep * 2);
    expect(w.st.job).toBeNull();
    expect(w.st.log.some((e: any) => e.k === "jobexpired")).toBe(true);
    expect(w.master.bond.trust).toBeLessThanOrEqual(before);

    const v = taken("talk-job-late");
    const place = v.place;
    approach(v.st, v.grid, [place.x, place.y]);
    L.advance(v.st, v.grid, 60);
    expect(v.st.pause.job).toBe(v.st.job.id);
    v.st.clock.t = day(v.st) - L.RULES.substep;
    v.st.pause = null; // the day tick of a quest that runs long is the settle's own minutes: nothing closes the job then
    v.st.pause = { kind: "quest", job: v.st.job.id };
    L.advance(v.st, v.grid, L.RULES.substep * 2);
    expect(v.st.job).not.toBeNull();
  });
});

describe("the page's snapshot", () => {
  test("the job and its quest pause survive; a forged one is cut to what the rules allow", () => {
    const w = world();
    L.takeJob(w.st, w.master.id, offerOf(w));
    const place = L.placeById(w.st, w.st.job.place);
    approach(w.st, w.grid, [place.x, place.y]);
    L.advance(w.st, w.grid, 60);
    const back: any = L.mergeSnapshot(w.st, clone(w.st), w.grid);
    expect(back.job).toEqual(w.st.job);
    expect(back.pause).toMatchObject({ job: w.st.job.id, giver: w.master.id, frame: "gen", want: w.st.job.size });
    expect(back.pause.premise.title).toBe(w.st.job.title);

    const raw = clone(w.st);
    raw.job.reward = 1e9; raw.job.size = "matter"; raw.job.task = "fetch"; raw.job.due = 1e9; raw.job.title = "x".repeat(500);
    const cut: any = L.mergeSnapshot(w.st, raw, w.grid);
    expect(cut.job.reward).toBeLessThan(1000);
    expect(cut.job.size).toBe(L.JOB_TASKS.fetch);
    expect(cut.job.title.length).toBe(60);
    expect(cut.job.due).toBeLessThanOrEqual(cut.job.t + 60 * 1440);
    const forged = clone(w.st); forged.job.place = "nowhere";
    expect(L.mergeSnapshot(w.st, forged, w.grid).job).toBeNull();
    const none = clone(w.st); none.job = null;
    expect(L.mergeSnapshot(w.st, none, w.grid).job).toBeNull();
  });
  test("a page that sends no job keeps the stored one", () => {
    const w = world();
    L.takeJob(w.st, w.master.id, offerOf(w));
    const raw = clone(w.st); delete raw.job;
    expect(L.mergeSnapshot(w.st, raw, w.grid).job).toEqual(w.st.job);
  });
});
