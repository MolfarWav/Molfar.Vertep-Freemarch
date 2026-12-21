// Standing toward the party: numbers per faction and gratitude per place, moved by the log's deeds, drifting to 0.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { play } from "../scripts/headless";

const world = (seed = "st1") => L.newWorld({ seed, lang: "en" });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
// a village whose head is a lord's vassal, with that lord
const vassalVillage = (st: any) => {
  const head = st.people.find((h: any) => h.role === "head" && h.ties.some((t: any) => t.kind === "vassal"));
  const tie = head.ties.find((t: any) => t.kind === "vassal");
  return { place: st.places.find((p: any) => p.id === head.place), lord: st.people.find((x: any) => x.id === tie.to) };
};

describe("standing: the state", () => {
  test("a new world is neutral and knows its factions", () => {
    const { state } = world();
    expect(state.standing).toEqual({ v: 1, f: {}, g: {} });
    const keys = L.factionKeys(state);
    expect(keys.slice(0, 2)).toEqual(["band", "guild"]);
    expect(keys.length).toBe(2 + state.people.filter((p: any) => p.role === "lord").length);
    for (const k of keys) expect(L.factionStanding(state, k)).toBe(0);
    expect(L.placeGratitude(state, state.places[0].id)).toBe(0);
  });

  test("a world saved before standing gets an empty one", () => {
    const { state } = world();
    delete state.standing;
    L.ensureStanding(state);
    expect(state.standing).toEqual({ v: 1, f: {}, g: {} });
  });

  test("sections: the edges and the words in both languages", () => {
    const at = (n: number) => L.standingTier(n);
    expect([-100, -61, -60, -26, -25, 0, 25, 26, 60, 61, 100].map(at)).toEqual([-2, -2, -1, -1, 0, 0, 0, 1, 1, 2, 2]);
    expect(L.standingWord(-100, "en")).toBe("hostile");
    expect(L.standingWord(0, "en")).toBe("neutral");
    expect(L.standingWord(100, "uk")).toBe("союзні");
    for (const lang of ["en", "uk"]) for (const n of [-80, -40, 0, 40, 80]) expect(L.standingWord(n, lang).length).toBeGreaterThan(3);
  });
});

describe("standing: what moves it", () => {
  const S = L.RULES.standing;
  test("the band: a won fight, a lost fight, a toll, a run", () => {
    const { state } = world();
    L.standingFromEvent(state, { k: "fight", a: "band", b: "full" });
    expect(L.factionStanding(state, "band")).toBe(S.band.won);
    L.standingFromEvent(state, { k: "fight", a: "band", b: "miss" });
    expect(L.factionStanding(state, "band")).toBe(S.band.won + S.band.lost);
    L.standingFromEvent(state, { k: "paid", a: "band", n: 10 });
    L.standingFromEvent(state, { k: "fled", a: "band" });
    expect(L.factionStanding(state, "band")).toBe(S.band.won + S.band.lost + S.band.paid + S.band.fled);
  });

  test("a fight with beasts or a raid's fight does not touch the band; a village defended does", () => {
    const { state } = world();
    L.standingFromEvent(state, { k: "fight", a: "beasts", b: "full" });
    L.standingFromEvent(state, { k: "fight", a: "raid", b: "full" });
    L.standingFromEvent(state, { k: "fled", a: "beasts" });
    expect(state.standing.f).toEqual({});
    const { place, lord } = vassalVillage(state);
    L.standingFromEvent(state, { k: "thanks", a: place.id, n: 5 });
    expect(L.factionStanding(state, "band")).toBe(S.band.defended);
    expect(L.placeGratitude(state, place.id)).toBe(S.place.defended);
    expect(L.factionStanding(state, lord.id)).toBe(S.lord.defended);
  });

  test("hiding from a raid costs the village and its lord", () => {
    const { state } = world();
    const { place, lord } = vassalVillage(state);
    L.standingFromEvent(state, { k: "hid", a: place.id, n: 3 });
    expect(L.placeGratitude(state, place.id)).toBe(S.place.hid);
    expect(L.factionStanding(state, lord.id)).toBe(S.lord.hid);
    expect(L.factionStanding(state, "band")).toBe(0);
  });

  test("a settlement's attitude is a section of its gratitude: strangers read 0, a defended village warm, a hider cold", () => {
    const { state } = world();
    const { place } = vassalVillage(state);
    expect(L.placeAttitude(state, place.id)).toBe(0);
    L.standingFromEvent(state, { k: "thanks", a: place.id, n: 5 });
    expect(L.placeAttitude(state, place.id)).toBe(1);
    L.standingFromEvent(state, { k: "hid", a: place.id, n: 3 });
    L.standingFromEvent(state, { k: "hid", a: place.id, n: 3 });
    expect(L.placeAttitude(state, place.id)).toBeLessThan(0);
  });

  test("the guild: a job done, refused, let run out; a debt; a rank", () => {
    const { state } = world();
    for (const k of ["refused", "expired", "debtdefault", "rank"]) L.standingFromEvent(state, { k, a: "x" });
    expect(L.factionStanding(state, "guild")).toBe(S.guild.refused + S.guild.expired + S.guild.debtdefault + S.guild.rank);
    const c = { id: "c-test", kind: "clear", target: vassalVillage(state).place.id, rank: "F", reward: 5, due: 1e6, taken: true, done: true };
    state.guild.board.push(c);
    const before = L.factionStanding(state, "guild");
    L.standingFromEvent(state, { k: "done", a: "c-test", n: 5 });
    expect(L.factionStanding(state, "guild")).toBe(before + S.guild.done);
    expect(L.placeGratitude(state, c.target)).toBe(S.place.done);
    expect(L.factionStanding(state, vassalVillage(state).lord.id)).toBe(S.lord.cleared);
  });

  test("kinds that are not deeds, and ids that do not exist, change nothing", () => {
    const { state } = world();
    for (const e of [{ k: "found", a: "p1" }, { k: "raidnight", a: "p1" }, { k: "thanks", a: "nowhere" }, { k: "hid", a: 7 }, { k: "done", a: "no-such-job" }]) L.standingFromEvent(state, e as any);
    expect(L.placeGratitude(state, "nowhere")).toBe(0);
    expect(Object.keys(state.standing.g)).toEqual([]);
  });

  test("every number stays within its bounds, however many deeds", () => {
    const { state } = world();
    const { place } = vassalVillage(state);
    for (let i = 0; i < 100; i++) {
      L.standingFromEvent(state, { k: "paid", a: "band" });
      L.standingFromEvent(state, { k: "thanks", a: place.id });
    }
    expect(L.factionStanding(state, "band")).toBeLessThanOrEqual(S.max);
    expect(L.placeGratitude(state, place.id)).toBe(S.gMax);
    for (let i = 0; i < 100; i++) L.standingFromEvent(state, { k: "fight", a: "band", b: "full" });
    expect(L.factionStanding(state, "band")).toBe(S.min);
  });

  test("the log's own entries move it (the hook sits in the one place the log is written)", () => {
    const src = require("node:fs").readFileSync(new URL("../plugins/land/plugin.js", import.meta.url), "utf8");
    expect(src).toMatch(/st\.log\.splice\(0, st\.log\.length - RULES\.logMax\);\s*standingFromEvent\(st, e\);\s*(if \(TITLE_EVENTS[^\n]*\n\s*)?(if \(e\.k !== "fame"[^\n]*\n\s*)?\}/);
  });
});

describe("standing: drift and the page's snapshot", () => {
  test("every third day a number steps one point toward 0 and 0 is dropped", () => {
    const { state } = world();
    state.standing.f = { band: 2, guild: -1 };
    state.standing.g = { [state.places[0].id]: 5 };
    state.clock.t = 1440 * 3; // day 3: a drift day
    L.driftStanding(state);
    expect(state.standing.f).toEqual({ band: 1 });
    expect(state.standing.g[state.places[0].id]).toBe(4);
    state.clock.t = 1440 * 4; // not a drift day
    L.driftStanding(state);
    expect(state.standing.f).toEqual({ band: 1 });
  });

  test("a page's standing keeps known keys and bounded numbers", () => {
    const { state, grid } = world();
    L.standingFromEvent(state, { k: "paid", a: "band" });
    const raw = clone(state);
    raw.standing = { v: 1, f: { band: 9999, guild: -9999, dragon: 5 }, g: { [state.places[0].id]: 9999, nowhere: 4 } };
    const m = L.mergeSnapshot(state, raw, grid);
    expect(m.standing.f).toEqual({ band: L.RULES.standing.max, guild: L.RULES.standing.min });
    expect(m.standing.g).toEqual({ [state.places[0].id]: L.RULES.standing.gMax });
  });

  test("a page that sends none keeps what the plugin had", () => {
    const { state, grid } = world();
    L.standingFromEvent(state, { k: "paid", a: "band" });
    const raw = clone(state);
    delete raw.standing;
    expect(L.mergeSnapshot(state, raw, grid).standing).toEqual(state.standing);
  });
});

describe("standing: in a played world", () => {
  test("a walking bot's world keeps every number in bounds, and its deeds moved some", () => {
    const { st } = play("standing-bot", 40, "en", false);
    const S = L.RULES.standing;
    const keys = new Set(L.factionKeys(st));
    for (const [k, v] of Object.entries(st.standing.f) as [string, number][]) {
      expect(keys.has(k)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(S.min);
      expect(v).toBeLessThanOrEqual(S.max);
    }
    for (const v of Object.values(st.standing.g) as number[]) {
      expect(v).toBeGreaterThanOrEqual(S.gMin);
      expect(v).toBeLessThanOrEqual(S.gMax);
    }
    const deeds = st.log.filter((e: any) => ["fight", "paid", "fled", "done", "thanks", "hid", "refused", "expired", "rank"].includes(e.k));
    expect(deeds.length + Object.keys(st.standing.f).length + Object.keys(st.standing.g).length).toBeGreaterThan(0);
  });
});
