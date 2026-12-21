// Text quests on the road: land offers one in place of a traveller at most once per rolling day, keeps the
// world paused while it runs, and settles the quest plugin's result under its own bounds.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as Q from "../plugins/quest/plugin.js";
import * as Mem from "../plugins/memory/plugin.js";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
// Walk from place to place (all of them, ruins and dungeons too, where the road is more dangerous) until a quest is
// offered; other pauses are passed or fought. Road events are rare (RULES.danger), so this can take many world days.
function untilQuest(seed: string, maxHours = 24 * 400) {
  const { state, grid } = L.newWorld({ seed });
  state.band.cooldown = 1e8;
  const stops = state.places.slice();
  let i = 0;
  for (let h = 0; h < maxHours; h++) {
    if (!state.party.path.length && !state.party.rest) {
      for (let k = 0; k < stops.length && !L.travelTo(state, grid, stops[i % stops.length].x, stops[i % stops.length].y).ok; k++) i++;
      i++;
    }
    // these walk for days without camping: hold the bar at empty, so exhaustion (test/exhaustion.test.ts) does not stop them
    if (state.party.stamina < 0) state.party.stamina = 0;
    L.advance(state, grid, 60);
    if (state.pause?.kind === "quest") return { state, grid };
    if (state.pause) L.resolve(state, grid, state.pause.kind === "traveller" ? "pass" : state.pause.kind === "raid" ? "hide" : "fight");
    state.party.hp = state.party.hpMax; // no one is downed on the way
    state.party.purse = Math.max(state.party.purse, 40); // nor starved of coins
  }
  throw new Error("no quest offered");
}
const offered = untilQuest("road-quest");

describe("the invitation", () => {
  test("a quest pause carries its id, time and a frozen entry; the time is kept", () => {
    const { state } = offered;
    const ps = state.pause;
    expect(ps).toMatchObject({ kind: "quest", id: `q${ps.t}` });
    expect(state.questAt).toBe(ps.t);
    expect(ps.entry).toMatchObject({ seed: state.seed, id: ps.id, reserve: L.RULES.questReserve, hpMax: state.party.hpMax, caps: [] });
    expect(ps.entry.M).toBeGreaterThanOrEqual(L.RULES.questBench);
    expect(ps.entry.M).toBeLessThanOrEqual(L.RULES.questBench * 2);
    expect(ps.entry.xpRef).toBeGreaterThan(0);
    expect(state.log.at(-1).k).toBe("questoffer");
    expect(L.eventText(state, state.log.at(-1), "uk")).toContain("вибор");
  });
  test("no second invitation within a rolling day; the advance stops at the pause", () => {
    const { state, grid } = clone(offered);
    expect(L.advance(state, grid, 60).used).toBe(0);
    L.resolve(state, grid, "pass");
    const first = state.questAt;
    for (let h = 0; h < 23; h++) {
      if (!state.party.path.length) break;
      L.advance(state, grid, 60);
      if (state.pause?.kind === "quest") throw new Error("a second quest within a day");
      if (state.pause) L.resolve(state, grid, state.pause.kind === "traveller" ? "pass" : "fight");
    }
    expect(state.questAt).toBe(first);
  });
  test("pass lets it go; accept needs a known size and a frame, keeps the pause and can be repeated", () => {
    const a = clone(offered);
    expect(L.resolve(a.state, a.grid, "pass")).toMatchObject({ ok: true, result: { kind: "pass" } });
    expect(a.state.pause).toBeNull();
    const b = clone(offered);
    expect(L.resolve(b.state, b.grid, "fight").error).toBe("bad choice");
    expect(L.resolve(b.state, b.grid, "accept", { frame: "toll", size: "matter" }).error).toBe("bad quest");
    expect(L.resolve(b.state, b.grid, "accept", { frame: "Toll!", size: "trifle" }).error).toBe("bad quest");
    expect(L.resolve(b.state, b.grid, "accept", { frame: "toll", size: "trifle" }).ok).toBe(true);
    expect(b.state.pause).toMatchObject({ kind: "quest", frame: "toll", size: "trifle" });
    expect(L.resolve(b.state, b.grid, "accept", { frame: "ford", size: "adventure" }).ok).toBe(true);
    expect(b.state.pause.frame).toBe("toll");
  });
});

describe("settling", () => {
  const accepted = (size = "trifle") => {
    const w = clone(offered);
    L.resolve(w.state, w.grid, "accept", { frame: "toll", size });
    return w;
  };
  test("not before an accept", () => {
    const w = clone(offered);
    expect(L.settleQuest(w.state, w.grid, { coins: 5 }).error).toBe("no quest");
  });
  test("coins, health, XP and time are applied within land's bounds", () => {
    const { state, grid } = accepted();
    const M = state.pause.entry.M;
    const xpRef = state.pause.entry.xpRef;
    const before = clone(state.party);
    const t0 = state.clock.t;
    const out: any = L.settleQuest(state, grid, { coins: 10_000, hp: -100, xp: 10_000, minutes: 99_999 });
    expect(out.ok).toBe(true);
    expect(out.result).toMatchObject({ coins: M, xp: xpRef + L.questXp("trifle"), minutes: L.RULES.questMinutesMax, walked: false });
    expect(state.party.purse).toBe(before.purse + M);
    expect(out.result.dHp).toBe(1 - before.hp); // never below 1 (a day passing afterwards may heal a little)
    expect(state.party.xp).toBeGreaterThanOrEqual(before.xp + xpRef + L.questXp("trifle"));
    expect(state.clock.t).toBe(t0 + L.RULES.questMinutesMax);
    expect(state.pause).toBeNull();
    expect(state.ledger.in.quest).toBe(M);
    expect(state.log.some((e: any) => e.k === "questdone" && e.n === M)).toBe(true);
  });
  test("a loss takes at most the purse; walking away earns no quest XP", () => {
    const { state, grid } = accepted("adventure");
    state.party.purse = 7;
    const out: any = L.settleQuest(state, grid, { coins: -50, xp: 0 }, { optOut: true });
    expect(out.result).toMatchObject({ coins: -7, xp: 0, walked: true });
    expect(state.party.purse).toBe(0);
    expect(state.ledger.out.quest).toBe(7);
  });
  test("a clue becomes a rumour of a hidden ruin or dungeon", () => {
    const { state, grid } = accepted();
    const hidden = state.places.filter((p: any) => !p.found && ["ruins", "dungeon"].includes(p.kind)).length;
    const out: any = L.settleQuest(state, grid, { records: ["clue"] });
    if (!hidden) return expect(out.result.clue).toBeNull();
    expect(L.placeById(state, out.result.clue).found).toBe(true);
    expect(state.party.leads).toContain(out.result.clue);
  });
  test("a day crossed during the quest starts that day", () => {
    const { state, grid } = accepted();
    state.clock.t = Math.ceil(state.clock.t / 1440) * 1440 - 10;
    const day = Math.floor(state.clock.t / 1440);
    const out: any = L.settleQuest(state, grid, { minutes: 60 });
    expect(Math.floor(state.clock.t / 1440)).toBe(day + 1);
    expect(out.ok).toBe(true);
  });
});

describe("the page's snapshot", () => {
  test("a quest pause keeps its accepted frame, quest and run; the entry is clamped; an oversized part is dropped", () => {
    const { state, grid } = clone(offered);
    L.resolve(state, grid, "accept", { frame: "ford", size: "adventure" });
    const m = Q.makeManifest("ford", "adventure", state.pause.entry)!;
    const quest = Q.checkQuest(Q.plainQuest(m, "en"), m, state.pause.entry).quest;
    const raw = clone(state);
    raw.pause.quest = quest;
    raw.pause.run = Q.newRun(quest, m, state.pause.entry);
    raw.pause.entry.M = 1e9;
    const merged = L.mergeSnapshot(state, raw, grid);
    expect(merged.pause).toMatchObject({ kind: "quest", frame: "ford", size: "adventure", id: state.pause.id });
    expect(merged.pause.quest).toEqual(quest);
    expect(merged.pause.run.node).toBe(quest.start);
    expect(merged.pause.entry.M).toBeLessThanOrEqual(L.questEntry(state, "x").M * 4);
    expect(merged.questAt).toBe(state.questAt);
    raw.pause.quest = { big: "x".repeat(70_000) };
    expect(L.mergeSnapshot(state, raw, grid).pause.quest).toBeUndefined();
  });
});

describe("a road invitation assembled from blocks", () => {
  test("the road offers frame gen; the page's premise for it survives a reload, cut to its bounds", () => {
    const { state, grid } = clone(offered);
    expect(state.pause.frame).toBe("gen");
    const raw = clone(state);
    raw.pause.premise = { title: "T".repeat(90), asker: { name: "Hanna", who: "a miller" }, trouble: "The mill stopped.", truth: "x".repeat(400), people: [{ name: "Ostap", who: "a neighbour" }, { name: "" }], place: "Torhove" };
    const merged = L.mergeSnapshot(state, raw, grid);
    expect(merged.pause).toMatchObject({ frame: "gen", premise: { id: "road", asker: { name: "Hanna", who: "a miller" }, trouble: "The mill stopped." } });
    expect(merged.pause.premise.title.length).toBe(60);
    expect(merged.pause.premise.truth.length).toBe(240);
    expect(merged.pause.premise.people).toEqual([{ name: "Ostap", who: "a neighbour" }]);
    raw.pause.premise = { title: "No one asks", trouble: "nothing" };
    expect(L.mergeSnapshot(state, raw, grid).pause.premise).toBeUndefined();
  });
  test("accepted as gen, the assembled quest plays to its end and settles within land's limits", () => {
    for (const size of L.RULES.questGenSizes) {
      const { state, grid } = clone(offered);
      expect(L.resolve(state, grid, "accept", { frame: "gen", size }).ok).toBe(true);
      const ps = state.pause;
      const { manifest: m, quest } = Q.assembleQuest(ps.entry, { size, key: ps.id });
      const checked = Q.checkQuest(quest, m, ps.entry);
      expect(checked.ok).toBe(true);
      let run = Q.newRun(checked.quest, m, ps.entry);
      for (let i = 0; i < 60 && !run.done; i++) {
        const c = Q.choicesAt(run, checked.quest, m).find((x: any) => !x.locked && !m.actions[x.action].optOut)!;
        run = Q.stepRun(run, checked.quest, m, { action: c.action, rev: run.rev }).run;
      }
      expect(run.done).toBeTruthy();
      expect(L.settleQuest(state, grid, run.done).ok).toBe(true);
      expect(state.pause).toBeNull();
    }
  });
  test("an assembled quest that fails pays the plain failure's share of the quest XP", () => {
    const xpOf = (finish: string) => {
      const { state, grid } = clone(offered);
      L.resolve(state, grid, "accept", { frame: "gen", size: "matter" });
      const out: any = L.settleQuest(state, grid, { ending: finish, coins: 0, hp: 0, xp: 0, minutes: 0 }, { finish });
      return out.result;
    };
    expect(xpOf("win")).toMatchObject({ xp: L.questXp("matter"), failed: false });
    expect(xpOf("fail")).toMatchObject({ xp: Math.round(L.questXp("matter") * L.RULES.questFailShare), failed: true });
  });
  test("a matter is an assembled quest's size only: a hand-written frame refuses it, and a reload keeps it for gen", () => {
    const { state, grid } = clone(offered);
    expect(L.resolve(clone(state), grid, "accept", { frame: "toll", size: "matter" }).ok).toBe(false);
    expect(L.resolve(state, grid, "accept", { frame: "gen", size: "matter" }).ok).toBe(true);
    expect(L.mergeSnapshot(state, clone(state), grid).pause).toMatchObject({ frame: "gen", size: "matter" });
  });
  test("a settled quest says what moved and whom it moved; the asker keeps how it ended (memory)", () => {
    const { state, grid } = clone(offered);
    L.resolve(state, grid, "accept", { frame: "gen", size: "adventure" });
    const asker = state.people.find((p: any) => p.place);
    state.pause.entry.giver = asker.id;
    state.pause.entry.place = asker.place;
    const out: any = L.settleQuest(state, grid, { ending: "win", coins: 0, hp: 0, xp: 0, minutes: 10, giver: 2, standing: 4 }, { finish: "win" });
    expect(out.ok).toBe(true);
    expect(out.result).toMatchObject({ asker: asker.id, place: asker.place, standing: 4 });
    expect(out.result.giver).toBeGreaterThan(0);
    const e = out.events.find((x: any) => x.k === "questdone");
    expect(e).toMatchObject({ a: "adventure", b: "win", c: asker.id });
    const kept = L.mergeSnapshot(state, clone(state), grid).log.find((x: any) => x.k === "questdone" && x.t === e.t);
    expect(kept).toMatchObject({ b: "win", c: asker.id });
    const deed: any = Mem.deedOf(state, {}, e);
    expect(deed.who).toContain(asker.id);
    expect(deed.text).toBe(`${asker.name} asked the party for help. The party helped, and it worked out.`);
    state.lang = "uk";
    expect(Mem.deedOf(state, {}, { ...e, b: "refused" })!.text).toBe(`Про допомогу просили (${asker.name}). Загін відмовився допомогти.`);
    // a hand-written frame or a stranger of the road leaves the old deed
    expect(Mem.deedOf(state, {}, { k: "questdone", t: 1, a: "trifle" })!.who).toEqual([]);
  });
});

describe("a whole quest through land and the quest plugin", () => {
  test("the plain toll, first open choice each time, ends and settles", () => {
    const { state, grid } = clone(offered);
    L.resolve(state, grid, "accept", { frame: "toll", size: "trifle" });
    const e = state.pause.entry;
    const m = Q.makeManifest("toll", "trifle", e)!;
    const checked = Q.checkQuest(Q.plainQuest(m, "uk"), m, e);
    expect(checked.ok).toBe(true);
    let run = Q.newRun(checked.quest, m, e);
    for (let i = 0; i < 12 && !run.done; i++) {
      const c = Q.choicesAt(run, checked.quest, m).find((x: any) => !x.locked && !m.actions[x.action].optOut)!;
      const r = Q.stepRun(run, checked.quest, m, { action: c.action, rev: run.rev });
      expect(r.error).toBeUndefined();
      run = r.run;
    }
    expect(run.done).not.toBeNull();
    const purse = state.party.purse;
    const out: any = L.settleQuest(state, grid, run.done, { optOut: false });
    expect(out.ok).toBe(true);
    expect(state.party.purse).toBe(purse + out.result.coins);
    expect(out.result.xp).toBeGreaterThanOrEqual(L.questXp("trifle"));
  });
});
