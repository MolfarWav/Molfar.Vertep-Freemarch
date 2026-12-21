// The callings' quirks (CHARACTER-SHEET section 4, RULES.calling) and the hero made after a fall.
// A quirk works only for a hero whose calling was chosen: a world made without one keeps today's sellsword, byte for byte.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const C = L.RULES.calling;
function make(calling: string | null, seed = "quirks") {
  const { state, grid } = L.newWorld({ seed, lang: "en" }) as any;
  state.band.cooldown = 1e8;
  if (calling) L.applyHero(state, L.cleanHeroSpec({ name: "Ada", sex: "f", calling, points: {} }));
  return { st: state, grid };
}
function run(st: any, grid: any, minutes: number) {
  let left = minutes;
  while (left > 0) {
    const out = L.advance(st, grid, Math.min(left, 1440));
    left -= out.used;
    if (st.pause) L.resolve(st, grid, ["traveller", "quest", "site"].includes(st.pause.kind) ? "pass" : st.pause.kind === "raid" ? "hide" : "fight");
    if (!out.used && !st.pause) break;
  }
}
const fighter = (rank = "F") => ({ fighter: { rank } });

describe("calling quirks", () => {
  test("a world made without a hero has no calling and no quirk, though its sheet says sellsword", () => {
    const { st } = make(null);
    expect(st.party.sheet.calling).toBe("sellsword");
    expect(L.heroCalling(st)).toBeNull();
    expect(L.mateWage(fighter(), st)).toBe(L.RULES.mates.wage[0]);
    expect(st.party.purse).toBe(L.RULES.purse);
  });

  test("the chosen calling is kept by the server: a page snapshot cannot add or change it", () => {
    const { st, grid } = make("novice");
    const page = copy(st);
    page.party.calling = "peddler";
    const merged = L.mergeSnapshot(st, page, grid);
    expect(merged.party.calling).toBe("novice");
    const plain = make(null).st;
    const sent = copy(plain);
    sent.party.calling = "bastard";
    expect(L.mergeSnapshot(plain, sent, grid).party.calling).toBeUndefined();
  });

  test("the peddler starts with more coins and a ledger that still balances", () => {
    const { st, grid } = make("peddler");
    expect(st.party.purse).toBe(L.RULES.purse + C.peddlerCoins);
    const merged = L.mergeSnapshot(st, copy(st), grid);
    expect(merged.ledger.opening).toBe(L.RULES.purse + C.peddlerCoins);
  });

  test("the sellsword pays companions a tenth less, fixed at the hire", () => {
    const { st } = make("sellsword");
    for (let r = 0; r < 3; r++) expect(L.mateWage(fighter(L.RULES.ranks[r]), st)).toBe(Math.round(L.RULES.mates.wage[r] * C.sellswordWage));
    expect(L.mateWage(fighter(), make("hunter").st)).toBe(L.RULES.mates.wage[0]);
  });

  test("the farmhand's living is a level cheaper for the first season only", () => {
    const week = (calling: string | null, calledAt?: number) => {
      const { st, grid } = make(calling, "quirk-living");
      if (calledAt != null) st.party.calledAt = calledAt;
      L.setLiving(st, "comfortable");
      st.party.purse = 200;
      st.ledger.opening = 200;
      run(st, grid, 7 * 1440);
      return st.ledger.out.living;
    };
    const plain = week(null), farmhand = week("farmhand");
    expect(plain).toBeGreaterThan(0);
    expect(farmhand).toBeLessThan(plain);
    expect(week("farmhand", -C.farmhandDays * 1440)).toBe(plain);
  });

  test("the witch: some villages fear her, their inn is dearer and their people open a talk cooler", () => {
    const { st } = make("witch");
    const plain = make(null).st;
    const villages = st.places.filter((p: any) => p.kind === "village");
    const feared = villages.filter((v: any) => L.fearsHero(st, v.id));
    expect(feared.length).toBeGreaterThan(0);
    expect(feared.length).toBeLessThan(villages.length);
    expect(villages.some((v: any) => L.fearsHero(plain, v.id))).toBe(false);
    const v = feared[0];
    expect(L.innPrice(st, v)).toBe(Math.max(1, Math.round(L.innPrice(plain, plain.places.find((p: any) => p.id === v.id)) * C.witch.inn / 100)));
    const who = st.people.find((p: any) => p.place === v.id);
    if (who) expect(L.vibeStart(st, who.id)).toBeLessThan(L.vibeStart(plain, who.id) + 1e-9);
    // a town never fears her
    const town = st.places.find((p: any) => p.kind === "town");
    expect(L.fearsHero(st, town.id)).toBe(false);
  });

  test("the deserter: some of the lord's side know the face, and a talk with them opens cooler", () => {
    const { st } = make("deserter");
    const plain = make(null).st;
    const lordSide = st.people.filter((p: any) => p.role === "lord" || ["castle", "fortress"].includes(L.placeById(st, p.place)?.kind));
    expect(lordSide.length).toBeGreaterThan(0);
    const known = lordSide.filter((p: any) => L.knowsHeroFace(st, p));
    expect(known.length).toBeGreaterThan(0);
    for (const p of known) expect(L.vibeStart(st, p.id)).toBeLessThan(L.vibeStart(plain, p.id) + 1e-9);
    expect(st.people.filter((p: any) => !lordSide.includes(p)).some((p: any) => L.knowsHeroFace(st, p))).toBe(false);
    expect(lordSide.some((p: any) => L.knowsHeroFace(plain, p))).toBe(false);
  });

  test("the lord's bastard sleeps in a castle for nothing, unless its lord is cold", () => {
    const { st } = make("bastard");
    const castle = st.places.find((p: any) => p.kind === "castle");
    expect(castle).toBeTruthy();
    expect(L.innPrice(make(null).st, castle)).toBeNull();
    expect(L.innPrice(st, castle)).toBe(0);
    st.party.at = [castle.x, castle.y];
    st.party.path = [];
    st.party.dest = null;
    const res = L.lodge(st);
    expect(res.ok).toBe(true);
    expect(st.party.rest.kind).toBe("inn");
    const lord = st.people.find((p: any) => p.role === "lord" && p.place === castle.id);
    if (lord) {
      const cold = make("bastard").st;
      L.ensureStanding(cold).f[lord.id] = -100;
      expect(L.innPrice(cold, cold.places.find((p: any) => p.id === castle.id))).toBeNull();
    }
  });

  test("the novice is tended at a shrine or a chapel once a week, and only when hurt", () => {
    const { st, grid } = make("novice", "quirk-shrine");
    L.ensureSites(st, grid);
    const s = st.sites.find((x: any) => !x.gone && (x.kind === "shrine" || x.kind === "chapel"));
    expect(s).toBeTruthy();
    s.foe = null;
    s.used = true;
    const reach = () => {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        st.party.at = [s.x + dx, s.y + dy];
        st.party.path = [];
        st.party.dest = null;
        st.pause = null;
        if (L.travelTo(st, grid, s.x, s.y).ok) return true;
      }
      return false;
    };
    st.party.hp = 1;
    expect(reach()).toBe(true);
    run(st, grid, 240);
    expect(st.party.at).toEqual([s.x, s.y]);
    expect(st.party.hp).toBe(st.party.hpMax);
    expect(st.log.some((e: any) => e.k === "tended")).toBe(true);
    // within the week: not again
    st.party.hp = 1;
    expect(reach()).toBe(true);
    run(st, grid, 240);
    expect(st.log.filter((e: any) => e.k === "tended")).toHaveLength(1);
  });

  test("a calling without a weapon skill fights at rank 0, and the start screen can say so", () => {
    expect(L.callingFight("sellsword")).toEqual({ weapon: "sword", skill: "blades", rank: 1 });
    expect(L.callingFight("witch").rank).toBe(1);
    for (const c of ["farmhand", "novice", "peddler", "bastard"]) expect(L.callingFight(c)).toEqual({ weapon: "knife", skill: "knives", rank: 0 });
  });
});

describe("a new hero after the fall", () => {
  test("restarting with a hero spec builds that hero; without one, today's plain sellsword", () => {
    const { st, grid } = make("novice");
    st.party.profile = { backstory: "old" };
    st.dead = { t: st.clock.t };
    const spec = L.cleanHeroSpec({ name: "Bo", sex: "m", calling: "peddler", points: { pre: 1, wit: 1 }, profile: { look: "tall" } });
    expect(L.restartParty(st, grid, spec).ok).toBe(true);
    expect(st.party).toMatchObject({ name: "Bo", sex: "m", calling: "peddler", purse: L.RULES.purse + C.peddlerCoins, profile: { look: "tall" } });
    expect(st.party.sheet.attrs.pre).toBe(L.RULES.sheet.attrStart + 2 + 1);
    expect(st.party.kit.worn.weapon.base).toBe("knife");
    expect(st.ledger.opening).toBe(L.RULES.purse + C.peddlerCoins);
    const old = make("witch").st;
    old.dead = { t: old.clock.t };
    expect(L.restartParty(old, grid).ok).toBe(true);
    expect(old.party.calling).toBeUndefined();
    expect(old.party.sheet.calling).toBe("sellsword");
    expect(old.party.purse).toBe(L.RULES.purse);
  });
});

describe("the hero's profile by the model", () => {
  test("the ask names the hero and asks only the empty fields; the draft keeps only those", () => {
    const ask = V.heroAsk({ name: "Ada", sex: "f", calling: "witch", lang: "uk", profile: { look: "Grey eyes." } });
    expect(ask).toContain("Ada");
    expect(ask).toContain("hedge witch");
    expect(ask).toContain("Grey eyes.");
    expect(ask).not.toContain('"look"');
    expect(ask.length).toBeLessThanOrEqual(V.BUDGET.hero);
    expect(V.cleanHeroDraft({ look: "x", manner: "Quiet.", wants: "", backstory: "b".repeat(5000) }, { look: "Grey eyes." })).toEqual({ manner: "Quiet.", backstory: "b".repeat(V.HERO_FIELDS.backstory) });
    expect(V.cleanHeroDraft("nope", {})).toBeNull();
    expect(V.cleanHeroDraft({}, {})).toBeNull();
  });
});
