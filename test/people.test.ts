// People's soul, bond and profile (the design notes section 0, section 9 step 3): Roleplay's soul rolled by
// code, a bond that deeds move through Roleplay's events, standing in sections, the Dashboard's names for the mix, and
// the profile fields code fills from the world.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { play } from "../scripts/headless";

const world = (seed = "people", lang = "en") => L.newWorld({ seed, lang });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const byRole = (st: any, role: string) => st.people.find((p: any) => p.role === role);

describe("the soul", () => {
  test("every person has Roleplay's soul v1 within its ranges and a bond seeded from it; only the band leader is hostile", () => {
    const { state } = world();
    for (const p of state.people) {
      const s = p.soul;
      expect(s).toMatchObject({ v: 1, pronouns: "they", aliases: [p.name], ratedBy: "auto" });
      expect(s.class).toBe(p.role === "bandit" ? "hostile" : "neutral");
      for (const k of L.DISPOSITION) expect(Math.abs(s.start[k])).toBeLessThanOrEqual(20);
      expect("hostility" in s.start).toBe(p.role === "bandit");
      expect(p.bond).toEqual(L.bondFrom(s));
      for (const v of [...Object.values(s.traits), ...Object.values(s.spectra)] as number[]) expect(v >= 0 && v <= 100).toBe(true);
      expect(Object.keys(s.traits).sort()).toEqual(["confidence", "curiosity", "dominance", "patience", "shyness"]);
      expect(Object.keys(s.spectra)).toHaveLength(6);
      for (const c of [...s.triggers, ...s.values]) {
        expect(Object.keys(L.EVENTS)).toContain(c.event);
        expect(L.DISPOSITION).toContain(c.stat);
      }
    }
    expect(world().state.people.map((p: any) => p.soul)).toEqual(state.people.map((p: any) => p.soul));
  });
  test("card traits lean the soul: an honest person is hit twice as hard by a lie", () => {
    const soul = L.rollSoul("s", { id: "n9", name: "A", role: "head", traits: ["honest", "fearful"] });
    expect(soul.triggers).toContainEqual({ cue: "a lie", event: "caught_lying", stat: "trust", x: 2 });
    expect(soul.spectra.cautious_reckless).toBeLessThan(50 - 20 + 11);
    expect(soul.traits.shyness).toBeGreaterThan(50 + 20 - 11);
  });
  test("an old world gets the same souls and a stranger's bond on load", () => {
    const { state, grid } = world();
    const old = clone(state);
    for (const p of old.people) { delete p.soul; delete p.bond; }
    const merged = L.mergeSnapshot(state, old, grid);
    expect(merged.people.map((p: any) => p.soul)).toEqual(state.people.map((p: any) => p.soul));
    expect(merged.people.map((p: any) => p.bond)).toEqual(state.people.map((p: any) => p.bond));
  });
  test("a snapshot moves only the bond, clamped to -100..100; the soul is code's", () => {
    const { state, grid } = world();
    const raw = clone(state);
    const gm = raw.people.find((p: any) => p.role === "guildmaster");
    gm.soul = { ...gm.soul, class: "romantic", traits: { shyness: 0 }, start: { trust: 20 } };
    gm.bond = { trust: 999, respect: -30, hostility: 50 };
    const m = L.mergeSnapshot(state, raw, grid);
    const got = byRole(m, "guildmaster");
    expect(got.soul).toEqual(byRole(state, "guildmaster").soul);
    expect(got.bond).toMatchObject({ trust: 100, respect: -30 });
    expect(got.bond.hostility).toBeUndefined();
  });
  test("derived loyalty and standing: (trust + respect + affection) / 3, sections of 20 each way", () => {
    expect(L.loyaltyOf({ trust: 100, respect: 100, affection: 100 })).toBe(10);
    expect(L.loyaltyOf({ trust: -30, respect: 0, affection: 0 })).toBe(-1);
    expect(L.standingOf({ trust: 0, respect: 0, affection: 0 })).toEqual({ tier: 0, progress: 0 });
    expect(L.standingOf({ trust: 40, respect: 40, affection: 10 })).toEqual({ tier: 1, progress: 50 });
    expect(L.standingOf({ trust: -60, respect: -60, affection: -60 })).toEqual({ tier: -3, progress: 0 });
    expect(L.standingOf({ trust: 100, respect: 100, affection: 100 })).toEqual({ tier: 5, progress: 100 });
    expect(L.tierName(1, "en")).toBe("friendly");
    expect(L.tierName(-5, "uk")).toBe("заклятий ворог");
  });
  test("the mix of the numbers, as the Dashboard names it", () => {
    expect(L.bondOf({ trust: 0, comfort: 0, attraction: 0, respect: 0, affection: 0 }, "neutral")).toBe("strangers");
    expect(L.bondOf({ trust: 40, comfort: 35, attraction: 0, respect: 10, affection: 35 }, "neutral")).toBe("friendship");
    expect(L.bondOf({ trust: -10, comfort: 0, attraction: 0, respect: 60, affection: 0 }, "neutral")).toBe("honor_without_trust");
    expect(L.bondOf({ trust: -20, comfort: -20, attraction: 0, respect: 35, affection: 0 }, "hostile")).toBe("grudging_respect");
    expect(L.bondName("grudging_respect", "uk")).toBe("Ворожа шана");
  });
});

describe("deeds", () => {
  test("a deed moves the bond by Roleplay's row, once a day per kind; the soul stays", () => {
    const { state } = world();
    const gm = byRole(state, "guildmaster");
    gm.soul.spectra = {}; // no tilt
    gm.soul.traits.shyness = 50; // no brake
    const soul = clone(gm.soul);
    const t0 = gm.bond.trust;
    expect(L.deed(state, gm.id, "kept_promise")).toEqual({ trust: 1, respect: 1 });
    expect(gm.bond.trust).toBe(t0 + 1);
    expect(gm.soul).toEqual(soul);
    expect(L.deed(state, gm.id, "kept_promise")).toBeNull();
    state.clock.t += L.RULES.soul.deedEvery;
    expect(L.deed(state, gm.id, "kept_promise", "significant")).toEqual({ trust: 2, respect: 2 });
    expect(L.deed(state, gm.id, "no_such_event")).toBeNull();
  });
  test("triggers, tilt, the halving past 50 and the -100..100 range", () => {
    const { state } = world();
    const h = byRole(state, "head");
    h.soul.spectra = {};
    h.soul.traits.shyness = 50;
    h.soul.triggers = [{ cue: "a lie", event: "caught_lying", stat: "trust", x: 2 }];
    expect(L.deed(state, h.id, "caught_lying")).toEqual({ trust: -6, respect: -2 });
    h.soul.spectra = { pessimist_optimist: 90 }; // an optimist is hurt less
    state.clock.t += 1440;
    expect(L.deed(state, h.id, "caught_lying").respect).toBe(-1);
    h.soul.spectra = {};
    h.bond.trust = 60;
    h.bond.respect = 10;
    state.clock.t += 1440;
    expect(L.deed(state, h.id, "kept_promise", "pivotal")).toEqual({ trust: 2, respect: 4 }); // 4, halved past 50
    h.bond.trust = -99;
    state.clock.t += 1440;
    L.deed(state, h.id, "caught_lying", "pivotal");
    expect(h.bond.trust).toBe(-100);
  });
  test("a gain stops at the cap of its weight: everyday work makes a friend, not a sworn one", () => {
    const { state } = world();
    const gm = byRole(state, "guildmaster");
    gm.soul.spectra = {};
    gm.soul.traits.shyness = 50;
    gm.bond.trust = 39;
    gm.bond.respect = 45;
    expect(L.deed(state, gm.id, "kept_promise")).toEqual({ trust: 1, respect: 0 });
    expect(gm.bond).toMatchObject({ trust: 40, respect: 45 });
    state.clock.t += 1440;
    expect(L.deed(state, gm.id, "kept_promise", "significant")).toEqual({ trust: 2, respect: 2 });
    gm.bond.trust = 75;
    state.clock.t += 1440;
    expect(L.deed(state, gm.id, "broke_promise").trust).toBe(-3); // harm is never capped
  });
  test("hostility moves only for a hostile class; shyness brakes trust", () => {
    const { state } = world();
    const leader = byRole(state, "bandit");
    const h0 = leader.bond.hostility;
    expect(L.deed(state, leader.id, "attacked_her").hostility).toBe(5);
    expect(leader.bond.hostility).toBe(h0 + 5);
    const head = byRole(state, "head");
    expect(L.deed(state, head.id, "attacked_her").hostility).toBeUndefined();
    const shy = state.people.find((p: any) => p.role === "lord");
    shy.soul.traits.shyness = 80;
    shy.soul.spectra = {};
    expect(L.deed(state, shy.id, "protected_her", "pivotal").trust).toBe(1);
  });
  test("the rules call deeds: meeting, asking, dropping a contract, the band", () => {
    const { state, grid } = world();
    const gm = byRole(state, "guildmaster");
    gm.met = true;
    L.advance(state, grid, 0);
    expect(gm.deeds.introduced_self).toBe(state.clock.t);
    L.topicEffect(state, gm, "work");
    expect(gm.deeds.asked_her_advice).toBe(state.clock.t);
    const c = state.guild.board[0];
    expect(L.takeContract(state, c.id).ok).toBe(true);
    expect(L.dropContract(state, c.id).ok).toBe(true);
    expect(gm.deeds.broke_promise).toBe(state.clock.t);
    const leader = byRole(state, "bandit");
    const h0 = leader.bond.hostility;
    state.pause = { kind: "band", t: state.clock.t, strength: 6 };
    L.resolve(state, grid, "fight");
    expect(leader.bond.hostility).toBeGreaterThan(h0);
  });
  test("defending a village from a raid pleases its head; hiding does not", () => {
    const setup = (seed: string) => {
      const { grid, state } = world(seed);
      const v = state.places.find((p: any) => p.kind === "village");
      state.party.at = [v.x, v.y];
      state.band.at = [v.x, v.y];
      state.band.path = [];
      state.band.goal = { kind: "raid", place: v.id, phase: "stay" };
      state.band.until = state.clock.t + 100000;
      state.band.cooldown = 0;
      L.lodge(state);
      L.advance(state, grid, 5);
      const head = state.people.find((p: any) => p.role === "head" && p.place === v.id);
      return { grid, state, head };
    };
    const win = setup("raid-deed");
    win.state.party.sheet.skills.blades.rank = 40;
    const t0 = win.head.bond.trust;
    L.resolve(win.state, win.grid, "defend");
    expect(win.head.deeds.protected_her).toBeDefined();
    expect(win.head.bond.trust).toBeGreaterThan(t0);
    const hide = setup("raid-deed");
    L.resolve(hide.state, hide.grid, "hide");
    expect(hide.head.deeds.ignored_her_need).toBeDefined();
    expect(hide.head.bond.affection).toBeLessThan(win.head.bond.affection);
  });
  test("a bot's two months of contracts make the guild master friendly, not more", () => {
    const { st } = play("deeds-bot", 60, "en", false);
    const gm = byRole(st, "guildmaster");
    expect(gm.deeds.kept_promise).toBeDefined();
    expect(gm.bond.trust).toBeGreaterThan(L.bondFrom(gm.soul).trust);
    expect(gm.bond.trust).toBeLessThanOrEqual(L.RULES.soul.cap.routine);
    expect(L.standingOf(gm.bond).tier).toBeLessThanOrEqual(1);
  }, 20000);
  test("a restart makes the new hero a stranger again", () => {
    const { state, grid } = world();
    const gm = byRole(state, "guildmaster");
    L.deed(state, gm.id, "kept_promise");
    state.dead = { t: state.clock.t, by: "band", at: null };
    expect(L.restartParty(state, grid).ok).toBe(true);
    expect(gm.bond).toEqual(L.bondFrom(gm.soul));
    expect(gm.deeds).toBeUndefined();
  });
  test("deed times in a snapshot are known events not after the clock", () => {
    const { state, grid } = world();
    const raw = clone(state);
    byRole(raw, "guildmaster").deeds = { kept_promise: 1e9, made_up_thing: 5, gift: 0 };
    expect(byRole(L.mergeSnapshot(state, raw, grid), "guildmaster").deeds).toEqual({ kept_promise: state.clock.t, gift: 0 });
  });
});

describe("the profile code fills", () => {
  test("a village head: name, occupation, home, the lord's household, the liege, the traits", () => {
    const { state } = world();
    const h = byRole(state, "head");
    const lord = state.people.find((p: any) => p.id === h.ties[0].to);
    const place = state.places.find((p: any) => p.id === h.place);
    const pr = L.profileOf(state, h, "en");
    expect(pr).toEqual({
      v: 1,
      identity: { first: h.name, occupation: "village head" },
      background: { location: place.name, birthplace: place.name, affiliations: [`the household of ${lord.name}`] },
      relationships: [{ name: lord.name, relation: "liege lord", notes: "" }],
      lists: { traits: h.traits.map((t: string) => L.traitName(t, "en")) },
    });
  });
  test("a lord lists the rival, the vassals and the guild master as a protégé where he is the patron", () => {
    const { state } = world();
    const gm = byRole(state, "guildmaster");
    const patron = state.people.find((p: any) => p.id === gm.ties[0].to);
    const rows = L.profileOf(state, patron, "en").relationships;
    expect(rows.map((r: any) => r.relation)).toContain("rival");
    expect(rows.map((r: any) => r.relation)).toContain("vassal");
    expect(rows).toContainEqual({ name: gm.name, relation: "protégé", notes: "" });
    expect(L.profileOf(state, gm, "en").background.affiliations).toEqual(["the Adventurers' Guild"]);
    expect(L.profileOf(state, byRole(state, "bandit"), "en").background).toEqual({ affiliations: [state.band.name] });
  });
  test("Ukrainian words and the page's worded names", () => {
    const { state } = world("people-uk", "uk");
    const h = byRole(state, "head");
    const pr = L.profileOf(state, h, "uk", (id: string) => (id === h.id ? "Мирослава" : null));
    expect(pr.identity).toEqual({ first: "Мирослава", occupation: "староста" });
    expect(pr.relationships[0].relation).toBe("сюзерен");
  });
  test("the hero as a persona: the name and the guild rank, no relationship numbers", () => {
    const { state } = world();
    expect(L.heroProfile(state, "en")).toEqual({ v: 1, background: { affiliations: ["the Adventurers' Guild, rank F"] } });
    state.party.name = "Ivanka";
    expect(L.heroProfile(state, "uk")).toEqual({ v: 1, identity: { first: "Ivanka" }, background: { affiliations: ["Гільдія шукачів пригод, ранг F"] } });
  });
});
