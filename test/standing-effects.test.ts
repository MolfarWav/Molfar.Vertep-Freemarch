// Standing switched on (pass P06): the band's toll and whether it lets the party by, the guild's fees, the inn's
// price in a grateful or a cold place, which front a lord picks, and what a person says first (idea 24).
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const world = (seed = "eff1"): any => L.newWorld({ seed, lang: "en" });
const setBand = (st: any, n: number) => { L.ensureStanding(st); st.standing.f.band = n; };
// the party beside a village with the band next to it, ready to meet
function meet(seed = "eff-meet") {
  const { grid, state } = world(seed);
  const v = state.places.find((p: any) => p.kind === "village")!;
  state.party.at = [v.x, v.y];
  state.band.at = [v.x + 1 < grid.w && L.passable(grid, v.x + 1, v.y) ? v.x + 1 : v.x - 1, v.y];
  state.band.cooldown = 0;
  state.band.path = [];
  state.band.until = 1e9;
  return { grid, state, village: v };
}

describe("the band's standing", () => {
  test("a hostile band asks more, a friendly one less, a neutral one the plain toll", () => {
    const { state } = world();
    const plain = L.tollOf(state);
    expect(plain).toBe(Math.max(5, state.band.size * 2));
    setBand(state, -80);
    expect(L.tollOf(state)).toBe(Math.round(plain * 1.4));
    setBand(state, -40);
    expect(L.tollOf(state)).toBe(Math.round(plain * 1.2));
    setBand(state, 40);
    expect(L.tollOf(state)).toBe(Math.round(plain * 0.8));
    setBand(state, 10);
    expect(L.tollOf(state)).toBe(plain);
  });

  test("an allied band lets the party by: no pause, a word in the log, the standing moves a little", () => {
    const { grid, state } = meet();
    setBand(state, 80);
    const out: any = L.advance(state, grid, 60);
    expect(out.pause).toBeNull();
    expect(state.pause).toBeNull();
    expect(out.events.some((e: any) => e.k === "waved")).toBe(true);
    expect(state.band.cooldown).toBeGreaterThanOrEqual(state.clock.t + L.RULES.standing.wavedHours * 60 - 60);
    expect(L.factionStanding(state, "band")).toBe(80 + L.RULES.standing.wavedStep);
    expect(L.eventText(state, { k: "waved" }, "en")).toContain("wave");
    expect(L.eventText(state, { k: "waved" }, "uk")).toContain("пропускають");
  });

  test("a friendly (not allied) band still stops the party, at the lower toll", () => {
    const { grid, state } = meet("eff-friend");
    setBand(state, 40);
    const out: any = L.advance(state, grid, 60);
    expect(out.pause?.kind).toBe("band");
    state.party.purse = 100;
    const toll = L.tollOf(state);
    L.resolve(state, grid, "pay");
    expect(state.party.purse).toBe(100 - toll);
  });
});

describe("the guild's and the inn's prices", () => {
  test("a guild fee follows the guild's section; without a world it stays the plain table", () => {
    const { state } = world();
    state.fighters = state.fighters || [];
    const p: any = { fighter: { rank: "F" } };
    const plain = L.mateFee(p);
    expect(L.mateFee(p, state)).toBe(plain);
    L.ensureStanding(state);
    state.standing.f.guild = 80;
    expect(L.mateFee(p, state)).toBe(Math.max(1, Math.round(plain * 0.8)));
    state.standing.f.guild = -80;
    expect(L.mateFee(p, state)).toBe(Math.round(plain * 1.2));
  });

  test("a grateful place asks less and the warmest gives the bed free; a cold one asks more", () => {
    const { state } = world();
    const village = state.places.find((p: any) => p.kind === "village")!;
    const plain = L.innPrice(state, village);
    expect(plain).toBe(L.RULES.inn.village);
    L.ensureStanding(state);
    state.standing.g[village.id] = 10; // warm
    expect(L.placeAttitude(state, village.id)).toBe(1);
    expect(L.innPrice(state, village)).toBe(Math.round(plain * 0.75));
    state.standing.g[village.id] = 40; // grateful
    expect(L.placeAttitude(state, village.id)).toBe(2);
    expect(L.innPrice(state, village)).toBe(0);
    state.standing.g[village.id] = -5; // cool
    expect(L.innPrice(state, village)).toBe(Math.round(plain * 1.25));
    state.standing.g[village.id] = -20; // cold
    expect(L.innPrice(state, village)).toBe(Math.round(plain * 1.5));
  });

  test("a free bed can be taken with an empty purse", () => {
    const { state } = world();
    const village = state.places.find((p: any) => p.kind === "village")!;
    state.party.at = [village.x, village.y];
    state.party.purse = 0;
    L.ensureStanding(state);
    state.standing.g[village.id] = 45;
    const r: any = L.lodge(state);
    expect(r.ok).toBe(true);
    expect(r.events[0]).toMatchObject({ k: "lodged", n: 0 });
  });
});

describe("a lord and the party", () => {
  test("a lord who has fallen out with the party does not hunt a band that only grew", () => {
    const { state } = world("eff-lord");
    const lord = state.people.find((p: any) => p.role === "lord")!;
    L.ensureDm(state);
    state.dm.fronts = [];
    state.band.strength = state.band.base + 2; // grown past its base, no raid
    state.dm.facts = [];
    const goal = (n: number) => {
      const s = JSON.parse(JSON.stringify(state));
      L.ensureStanding(s);
      s.standing.f[lord.id] = n;
      return (L.pickFront(s, lord) || {}).goal;
    };
    expect(goal(0)).toBe("hunt");
    expect(goal(30)).toBe("hunt");
    expect(goal(-40)).not.toBe("hunt");
    expect(goal(-80)).not.toBe("hunt");
  });
});

describe("what a person says first", () => {
  const withVillage = () => {
    const { state } = world("eff-heard");
    const village = state.places.find((p: any) => p.kind === "village")!;
    const head = state.people.find((p: any) => p.role === "head" && p.place === village.id)!;
    return { state, village, head };
  };
  test("nothing known, nothing said; the first line is the plain one", () => {
    const { state, head } = withVillage();
    expect(L.heardOf(state, head)).toBeNull();
    expect(L.plainTalk(state, head, "hello", "en")).toBe("Travellers are rare here. What brings you?");
    expect(L.plainTalk(state, head, "me", "en")).toBe("I have not heard much of you.");
  });
  test("a recent deed in the place wins over a mood; an old one is forgotten", () => {
    const { state, village, head } = withVillage();
    state.log.push({ t: state.clock.t, k: "thanks", a: village.id, n: 5 });
    expect(L.heardOf(state, head)).toEqual({ about: "defended", place: village.id });
    expect(L.plainTalk(state, head, "hello", "en")).toContain(`stood up for ${village.name}`);
    expect(L.plainTalk(state, head, "hello", "uk")).toContain(village.name);
    expect(L.plainTalk(state, head, "work", "en")).not.toContain("stood up");
    state.clock.t += (L.RULES.standing.heardDays + 1) * 1440;
    expect(L.heardOf(state, head)).toBeNull();
  });
  test("how the place regards the party speaks when no deed is fresh; the band's leader is left to the encounter", () => {
    const { state, village, head } = withVillage();
    L.ensureStanding(state);
    state.standing.g[village.id] = 20;
    expect(L.heardOf(state, head)).toEqual({ about: "warm", place: village.id });
    state.standing.g[village.id] = -10;
    expect(L.heardOf(state, head)).toEqual({ about: "cold", place: village.id });
    const leader = L.personById(state, state.band.leader);
    expect(L.heardOf(state, leader)).toBeNull();
  });
  test("the voice's fact says the same as land's", () => {
    const { state, village, head } = withVillage();
    const words = { people: {}, places: {} };
    expect(V.heardFact(state, head, words)).toBe("");
    state.log.push({ t: state.clock.t, k: "hid", a: village.id, n: 0 });
    expect(L.heardOf(state, head)?.about).toBe("hid");
    expect(V.heardFact(state, head, words)).toContain("hid while");
    state.log = [];
    L.ensureStanding(state);
    state.standing.g[village.id] = 20;
    expect(V.heardFact(state, head, words)).toContain("speak well");
    state.standing.g[village.id] = -10;
    expect(V.heardFact(state, head, words)).toContain("speak ill");
  });
});
