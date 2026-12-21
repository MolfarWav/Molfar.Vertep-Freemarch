// Fame and the name the land gives (pass P31, sheet ideas A11 "A name earned" + B60 "Fame tiers"): fame is read from
// standing and titles, cut into five tiers; from "heard of" the hero's most telling title is their nickname.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const F = L.RULES.fame;
// Most tests here are about what a tier does, not how fast it comes (has its own tests below): a rank-S hero, and
// a standing point worth 10 fame points, so the band's number alone (at most 100) reaches any tier.
const DEED = F.deed;
beforeEach(() => { F.deed = 10; });
afterEach(() => { F.deed = DEED; });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function world(seed = "fame-1", lang = "en") {
  const { state, grid } = L.newWorld({ seed, lang });
  state.band.cooldown = 1e8;
  L.ensureStanding(state);
  state.party.rank = "S";
  return { st: state as any, grid };
}
/** Points of standing that put the hero at a tier with no titles (the band's number alone; the band is no ill name). */
const setFame = (st: any, pts: number) => { st.standing.f.band = -Math.ceil(pts / F.deed); };

describe("fame tiers (B60)", () => {
  test("points are every point of standing either way plus a share per title, cut by the edges", () => {
    const { st } = world();
    expect(L.famePoints(st)).toBe(0);
    expect(L.fameNow(st).tier).toBe(0);
    st.standing.f.band = -30;
    st.standing.f.guild = 20;
    st.standing.g[st.places[0].id] = -5;
    expect(L.famePoints(st)).toBe(55 * F.deed);
    st.party.feats = { won: 30 };
    expect(L.famePoints(st)).toBe(55 * F.deed + F.title * L.heroTitles(st).length);
    for (let i = 0; i < F.edges.length; i++) {
      expect(L.fameTier(F.edges[i] - 1)).toBe(i);
      expect(L.fameTier(F.edges[i])).toBe(i + 1);
    }
    expect(L.fameWord(4, "uk")).toBe("легенда");
  });

  test("a change of tier is told once in the journal; an old save takes the first word silently", () => {
    const { st, grid } = world();
    expect(L.advance(st, grid, 5).events.some((e: any) => e.k === "fame")).toBe(false);
    st.party.feats = { won: 30 };
    setFame(st, F.edges[1]);
    const up = L.advance(st, grid, 5).events.filter((e: any) => e.k === "fame");
    expect(up).toHaveLength(1);
    expect(up[0]).toMatchObject({ a: "known", b: L.heroTitles(st)[0], n: 1 });
    expect(L.advance(st, grid, 5).events.some((e: any) => e.k === "fame")).toBe(false);
    expect(L.eventText(st, up[0], "en")).toContain("Fame: known");
    expect(L.eventText(st, up[0], "uk")).toContain("Слава: вас знають");
    setFame(st, 0);
    st.party.feats = {};
    const down = L.advance(st, grid, 5).events.filter((e: any) => e.k === "fame");
    expect(down[0]).toMatchObject({ a: "unknown", n: -1 });
  });
});

describe("the name the land gives (A11)", () => {
  test("nobody calls an unknown hero by a name; from heard of, the most telling title is the nickname", () => {
    const { st } = world();
    st.party.name = "Mara";
    st.party.feats = { won: 30 };
    st.standing.f.band = 0;
    const titles = L.heroTitles(st);
    expect(titles.length).toBeGreaterThan(0);
    st.party.feats = {};
    expect(L.fameNow(st).nick).toBeNull();
    st.party.feats = { won: 30 };
    setFame(st, F.edges[0]);
    expect(L.fameNow(st).nick).toBe(titles[0]);
    expect(L.nickPhrase(st, "en")).toBe(`Mara ${L.titleName(titles[0], "en")}`);
    expect(L.nickPhrase(st, "uk")).toBe(`Mara ${L.titleName(titles[0], "uk")}`);
    st.party.name = "";
    expect(L.nickPhrase(st, "en")).toMatch(/^The /);
  });

  test("a new nickname at the same tier is told as such", () => {
    const { st, grid } = world();
    st.party.feats = { won: 10 };
    setFame(st, F.edges[1] + 20);
    L.advance(st, grid, 5);
    const was = L.fameNow(st).nick;
    st.party.feats = { won: 100 };
    const ev = L.advance(st, grid, 5).events;
    const now = L.fameNow(st);
    expect(now.tier).toBe(2);
    expect(now.nick).not.toBe(was);
    expect(ev.find((e: any) => e.k === "nick")).toMatchObject({ b: now.nick });
    expect(ev.some((e: any) => e.k === "fame")).toBe(false);
  });

  test("a feared nickname cheapens a band's toll, a laughing one makes it dearer, unknown changes nothing", () => {
    const { st } = world();
    st.standing.f.band = 0;
    const plain = L.tollOf(st);
    const S = (n: number) => Math.ceil(n * L.RULES.titles.scale); // the counts titles ask for are scaled
    st.party.feats = { won: S(60) };
    st.standing.g[st.places[0].id] = 60; // fame from a grateful village, so the band itself stays neutral
    expect(L.nickTone(L.fameNow(st).nick)).toBe("dread");
    expect(L.tollOf(st)).toBe(Math.max(1, Math.round((plain * (100 + F.dreadNick)) / 100)));
    st.party.feats = { fled: S(20) };
    expect(L.nickTone(L.fameNow(st).nick)).toBe("laugh");
    expect(L.tollOf(st)).toBeGreaterThan(plain);
    st.standing.g = {};
    st.party.feats = {};
    expect(L.tollOf(st)).toBe(plain);
  });
});

describe("what fame opens", () => {
  test("an inn bed and a shop's prices cost less to the famous, never in a place cold to the party", () => {
    const { st } = world();
    const v = st.places.find((p: any) => p.kind === "village");
    const plain = L.innPrice(st, v);
    setFame(st, F.edges[2]);
    expect(L.innPrice(st, v)).toBeLessThan(plain);
    st.standing.g[v.id] = -5; // cold: the place's own price, and no discount for the name
    const coldFamous = L.innPrice(st, v);
    setFame(st, 0);
    expect(L.innPrice(st, v)).toBe(coldFamous);
  });

  test("shop prices fall by tier", () => {
    const w = L.newWorld({ seed: "fame-shop", lang: "en" });
    const st: any = w.state;
    L.ensureStanding(st);
    st.party.rank = "S";
    const place = L.placeById(st, st.guild.place);
    st.party.at = [place.x, place.y];
    const r = L.meetFolk(st, place.id, "market:3", "smith");
    const plain = L.shopBuyPrice(st, r.id, "mail", 1);
    setFame(st, F.edges[3]);
    expect(L.shopBuyPrice(st, r.id, "mail", 1)).toBeLessThan(plain);
  });

  test("one who came looking for the hero opens warmer and says so; from known a stranger greets the hero by name", () => {
    const { st } = world();
    st.party.name = "Mara";
    st.party.feats = { won: 30 };
    const p = st.people.find((x: any) => x.role === "townsfolk" || x.role === "head") || st.people.find((x: any) => x.id !== st.band.leader);
    const cold = L.vibeStart(st, p.id);
    p.sought = 1;
    expect(L.vibeStart(st, p.id)).toBeGreaterThan(cold);
    expect(L.heardLine(st, p, "en")).toContain("came a long way to find you");
    delete p.sought;
    setFame(st, F.edges[1]);
    delete p.seen;
    expect(L.heardLine(st, p, "en")).toContain("Word of you has reached us");
    expect(L.heardLine(st, p, "uk")).toContain("Чутки про вас дійшли");
    p.seen = { first: 0, last: 0, n: 3 };
    expect(L.heardLine(st, p, "en")).not.toContain("Word of you");
  });

  test("the road brings fewer foes and more people the better known the hero is", () => {
    for (let i = 1; i < 5; i++) {
      expect(F.foeLess[i]).toBeGreaterThanOrEqual(F.foeLess[i - 1]);
      expect(F.sought[i]).toBeGreaterThanOrEqual(F.sought[i - 1]);
      expect(F.innPct[i]).toBeLessThanOrEqual(F.innPct[i - 1]);
      expect(F.buyPct[i]).toBeLessThanOrEqual(F.buyPct[i - 1]);
    }
    expect(0.7 - F.foeLess[4]).toBeGreaterThan(0.4); // the road stays dangerous
  });
});

describe("snapshots and the prompt", () => {
  test("a page's word on fame is bounded, a forged nickname is read again from the counts, a seeker stays one", () => {
    const { st, grid } = world();
    st.party.feats = { won: 30 };
    setFame(st, F.edges[1]);
    L.advance(st, grid, 5);
    const raw = clone(st);
    raw.fame = { v: 2, tier: 99, nick: "dread:dragons", nn: { en: "x", uk: "y" } };
    const m = L.mergeSnapshot(st, raw, grid);
    expect(m.fame.tier).toBe(4);
    expect(m.fame.nick).toBe(L.heroTitles(st)[0]);
    expect(m.fame.nn.en).toBe(L.titleName(m.fame.nick, "en"));
  });

  test("the talk prompt says how far the hero's name has gone and what people call them, within the budget", () => {
    const { st, grid } = world("fame-voice", "uk");
    st.party.name = "Мара";
    expect(V.fameFact(st, {})).toBe("");
    st.party.feats = { won: 30 };
    setFame(st, F.edges[2]);
    L.advance(st, grid, 5);
    const fact = V.fameFact(st, { sought: 1 });
    expect(fact).toContain("famous");
    expect(fact).toContain(`Мара ${L.titleName(L.fameNow(st).nick, "uk")}`);
    expect(fact).toContain("You came looking for them");
    expect(fact.length).toBeLessThan(220);
  });
});

// ("you would be a legend at rank E"): fame grows slower, the guild rank caps the tier, and a
// good or ill name (the repute) decides whether the tier helps or costs. These use the real `deed` weight.
describe("the pace of fame and an ill name", () => {
  const real = () => { F.deed = DEED; };
  test("one defended village does not reach heard of; the rank caps the tier", () => {
    real();
    const { st } = world();
    st.party.rank = "F";
    const v = st.places.find((p: any) => p.kind === "village");
    L.standingFromEvent(st, { k: "thanks", a: v.id, t: st.clock.t });
    expect(L.famePoints(st)).toBeLessThan(F.edges[0]);
    expect(L.fameNow(st).tier).toBe(0);
    st.standing.f.guild = 100;
    st.standing.g[v.id] = 60;
    st.standing.f.band = -100;
    st.party.feats = { won: 200, talks: 200 };
    expect(L.fameNow(st).raw).toBeGreaterThan(1);
    expect(L.fameNow(st).tier).toBe(1); // rank F: no more than heard of
    expect(L.fameNow(st).held).toBe("D");
    for (const [i, rank] of L.RULES.ranks.entries()) {
      st.party.rank = rank;
      expect(L.fameNow(st).tier).toBe(Math.min(L.fameNow(st).raw, F.rankCap[i]));
    }
    expect(F.rankCap[L.RULES.ranks.indexOf("E")]).toBeLessThan(4);
    expect(F.rankCap[F.rankCap.length - 1]).toBe(4);
  });

  test("the repute is signed and leaves the band out; an ill name turns the discounts into surcharges", () => {
    const { st } = world(); // deed 10 here: a legend's inn price shows the per cents through the rounding
    const v = st.places.find((p: any) => p.kind === "village");
    st.standing.f.band = -100;
    expect(L.fameRepute(st)).toBe(0);
    st.standing.f.guild = 100;
    st.standing.g[v.id] = 60;
    st.party.feats = { won: 200 };
    const good = L.fameNow(st);
    expect(good.tier).toBe(4);
    expect(good.bad).toBe(false);
    const plainInn = (() => { const keep = clone(st.standing); st.standing.f = {}; st.standing.g = {}; const was = st.party.feats; st.party.feats = {}; const p = L.innPrice(st, v); st.standing = keep; st.party.feats = was; return p; })();
    st.standing.g[v.id] = 0;
    expect(L.innPrice(st, v)).toBeLessThan(plainInn);
    st.standing.f.guild = -100;
    const ill = L.fameNow(st);
    expect(ill.repute).toBe(-100);
    expect(ill.bad).toBe(true);
    expect(ill.tier).toBe(good.tier); // as far known, by an ill name
    expect(L.innPrice(st, v)).toBeGreaterThan(plainInn);
    const fx = L.fameEffects(ill.tier, true);
    expect(fx.inn).toBe(-F.innPct[ill.tier]);
    expect(fx.buy).toBe(-F.buyPct[ill.tier]);
    expect(fx).toMatchObject({ foeLess: 0, sought: 0, greet: false });
    const p = st.people.find((x: any) => x.role === "townsfolk" || x.role === "head") || st.people.find((x: any) => x.id !== st.band.leader);
    delete p.seen;
    const said = L.heardOf(st, p);
    expect(said === null || (said.about !== "known" && said.about !== "famous")).toBe(true);
  });

  test("the name turning ill is told once; the prompt hears it; a word from before 391 is taken silently", () => {
    real();
    const { st, grid } = world("fame-ill", "en");
    st.fame = { tier: 4, nick: null, nn: null }; // an old save's word: legend, under the old pace
    const quiet = L.advance(st, grid, 5).events;
    expect(quiet.some((e: any) => e.k === "fame" || e.k === "repute")).toBe(false);
    expect(st.fame.v).toBe(2);
    st.standing.f.guild = -60;
    const ev = L.advance(st, grid, 5).events.filter((e: any) => e.k === "repute");
    expect(ev).toEqual([expect.objectContaining({ n: -1 })]);
    expect(L.eventText(st, ev[0], "uk")).toContain("лиха слава");
    expect(L.advance(st, grid, 5).events.some((e: any) => e.k === "repute")).toBe(false);
    st.standing.f.guild = -100;
    st.standing.f.band = -100;
    st.party.feats = { won: 200 };
    L.advance(st, grid, 5);
    expect(V.fameFact(st, {})).toContain("distrust");
    const raw = clone(st);
    delete raw.fame.v;
    raw.fame.tier = 0;
    expect(L.mergeSnapshot(st, raw, grid).fame.tier).toBe(L.fameNow(st).tier);
  });
});
