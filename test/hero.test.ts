// The Hero screen's view of a person (src/game/hero.ts): what it shows comes from the sheet, the kit and the battle's
// figures, and every word it asks for by a computed key exists.
import { describe, expect, test } from "bun:test";
import { attrRows, bondsOf, derivedOf, figureOf, findItem, itemFacts, kindOf, perkTiles, personOf, skillRows, titleMark, titleRows } from "../src/game/hero";
import icons from "../src/ui/art/sheet-icons.json";
import { strings } from "../src/lib/strings";
import * as B from "../src/shared/battle.js";
import * as L from "../src/shared/land.js";

const world = () => L.newWorld({ seed: "hero-screen", lang: "uk" }).state;

describe("the hero screen", () => {
  test("the hero: sheet attributes, items added on top, the party's numbers", () => {
    const st = world();
    expect(attrRows(st, "hero").map((a) => a.value)).toEqual([3, 3, 3, 3, 3, 3]);
    st.party.kit.worn.boots = { id: "it9", base: "boots", q: 2, known: true };
    const agi = attrRows(st, "hero").find((a) => a.id === "agi")!;
    expect([agi.value, agi.base, agi.bonus]).toEqual([5, 3, 2]);
    const d = derivedOf(st, "hero");
    expect(d.hp).toEqual([st.party.hp, st.party.hpMax]);
    expect(d.load).toEqual([L.kitLoad(st.party.kit), L.loadCap(st.party.sheet)]);
    expect(d.init).toBe(figureOf(st, "hero")!.init);
    expect(d.sight).toBe(L.sightOf(st));
  });

  test("the hero's health is said in the map's points and in the battle's, and a wound shows in both", () => {
    const st = world();
    const whole = derivedOf(st, "hero");
    expect(whole.hp).toEqual([st.party.hpMax, st.party.hpMax]);
    expect(whole.fight![0]).toBe(whole.fight![1]);
    // the two scales differ on purpose: a few points on the map, many in a fight
    expect(whole.fight![1]).toBeGreaterThan(whole.hp![1] * 2);
    st.party.hp = 1;
    const hurt = derivedOf(st, "hero");
    expect(hurt.hp).toEqual([1, st.party.hpMax]);
    expect(hurt.fight![1]).toBe(whole.fight![1]);
    // the wounded hero enters the fight wounded: the same share (never below the battle's floor of 15%)
    const share = Math.max(0.15, 1 / st.party.hpMax);
    expect(hurt.fight![0] / hurt.fight![1]).toBeCloseTo(share, 1);
    expect(hurt.fight![0]).toBeLessThan(whole.fight![0] / 2);
    expect(derivedOf(st, "c1").fight).toBeNull();
  });

  test("a companion has a sheet, carries only what they wear and has no sight of their own", () => {
    const st = world();
    expect(kindOf(st, "c1")).toBe("companion");
    expect(skillRows(st, "c1").shown.map((s) => s.id).sort()).toEqual(["bows", "scouting"]);
    expect(skillRows(st, "c1").rest).toEqual([]);
    const d = derivedOf(st, "c1");
    expect(d.load![0]).toBe(0);
    expect(d.sight).toBeNull();
    expect(d.hp![0]).toBe(d.hp![1]);
    expect(d.morale).toBeGreaterThan(0);
  });

  test("a person of the world is not known", () => {
    const st = world();
    const who = st.people[0].id;
    expect(kindOf(st, who)).toBe("person");
    expect(attrRows(st, who).every((a) => a.value === null)).toBe(true);
    expect(derivedOf(st, who)).toEqual({ hp: null, fight: null, morale: null, init: null, armour: null, cut: 0, sight: null, load: null });
    expect(skillRows(st, who)).toEqual({ shown: [], rest: [] });
    expect(perkTiles(st, who)).toEqual([]);
  });

  test("a pair waits for a pick once the rank allows it, and not after the pick", () => {
    const st = world();
    st.party.rank = "E";
    st.party.sheet.skills.blades = { rank: 2, marks: 8 };
    const pick = perkTiles(st, "hero").find((p) => p.kind === "pick" && p.skill === "blades");
    expect(pick && pick.kind === "pick" && pick.options).toEqual(["riposte", "cleave"]);
    expect(L.choosePerk(st, "cleave").ok).toBe(true);
    const tiles = perkTiles(st, "hero");
    expect(tiles.some((p) => p.kind === "pick" && p.skill === "blades")).toBe(false);
    expect(tiles.some((p) => p.kind === "passive" && p.id === "cleave")).toBe(true);
  });

  test("an item is found where it lies, with its quality applied", () => {
    const st = world();
    st.party.kit.bag.push({ id: "it7", base: "plate", q: 3, known: true });
    expect(findItem(st.party.kit, "it7")!.where).toBe("bag");
    expect(findItem(st.party.kit, "it0w")).toMatchObject({ where: "worn", at: "weapon" });
    expect(itemFacts(st.party.kit.bag.at(-1)!).armour).toBe(10);
  });

  test("the soul of a companion and the bonds the Relations tab lists", () => {
    const st = world();
    const c1 = personOf(st, "c1");
    expect(c1.soul.v).toBe(1);
    expect(personOf(st, "hero")).toBeNull();
    const bonds = bondsOf(st);
    expect(bonds.slice(0, 2).map((b) => [b.who, b.mate])).toEqual([["c1", true], ["c2", true]]);
    expect(bonds.every((b) => b.tier >= -5 && b.tier <= 5 && b.progress >= 0 && b.progress <= 100 && typeof b.mix === "string")).toBe(true);
    // only people the party has met are listed, each once
    expect(new Set(bonds.map((b) => b.id)).size).toBe(bonds.length);
    const stranger = st.people.find((p: any) => !p.met)!;
    expect(bonds.some((b) => b.id === stranger.id)).toBe(false);
    stranger.met = true;
    expect(bondsOf(st).some((b) => b.id === stranger.id && !b.mate)).toBe(true);
  });

  test("the hero's own profile words survive a snapshot, are cut to the limits and can be emptied", () => {
    const { state, grid } = L.newWorld({ seed: "hero-profile", lang: "uk" });
    const st: any = state;
    const send = (profile: unknown) => {
      const raw = JSON.parse(JSON.stringify(st));
      raw.party.profile = profile;
      return L.mergeSnapshot(st, raw, grid) as any;
    };
    const kept = send({ look: "  Tall,\n  scarred ", backstory: "x".repeat(4000), wants: "", extra: "ignored" });
    expect(kept.party.profile).toEqual({ look: "Tall, scarred", backstory: "x".repeat(3000) });
    st.party.profile = kept.party.profile;
    expect(send(undefined).party.profile).toEqual(kept.party.profile);
    expect(send({}).party.profile).toEqual({});
  });

  test("every computed word key exists", () => {
    // the cues of the soul's triggers and values come from the card traits, so roll one soul with every trait
    const soul = L.rollSoul("cues", { id: "x", name: "X", role: "traveller", traits: L.TRAITS });
    const cues = [...new Set([...soul.triggers, ...soul.values].map((c: any) => c.cue))];
    expect(cues.length).toBeGreaterThan(8);
    expect(cues.map((c) => `soul.cue.${c}`).filter((k) => !(k in strings.en))).toEqual([]);
    expect(Object.keys(soul.traits).map((k) => `soul.trait.${k}`).filter((k) => !(k in strings.en))).toEqual([]);
    expect(Object.keys(soul.spectra).map((k) => `soul.spec.${k}`).filter((k) => !(k in strings.en))).toEqual([]);
    expect([...Object.keys(soul.start), "hostility"].map((k) => `soul.stat.${k}`).filter((k) => !(k in strings.en))).toEqual([]);
    for (const k of Object.keys(soul.spectra)) expect(strings.en[`soul.spec.${k}`].split("|")).toHaveLength(2);
    const keys = [
      ...Object.keys(L.CALLINGS).map((c) => `hero.calling.${c}`),
      ...(L.ATTRS as string[]).flatMap((a) => [`hero.attr.${a}`, `hero.attrWhat.${a}`]),
      ...["hp", "morale", "init", "armour", "sight", "load"].flatMap((d) => [`hero.der.${d}`, `hero.derWhat.${d}`]),
      ...(L.SLOTS as string[]).map((s) => `hero.slot.${s}`),
      ...[0, 1, 2, 3, 4, 5].map((r) => `hero.rank.${r}`),
      ...[0, 1, 2, 3].map((q) => `hero.q.${q}`),
      ...["no_item", "already_worn", "wrong_slot", "two_handed", "belt_full", "bag_full", "not_usable", "in_battle", "full_health", "dead", "no points", "at max", "bad attr", "rank", "already chosen", "failed"].map((e) => `hero.err.${e}`),
    ];
    expect(keys.filter((k) => !(k in strings.en))).toEqual([]);
  });
});

describe("map health grows the hero's health in a fight", () => {
  const hero = (st: any) => figureOf(st, "hero")!;
  test("each map point above the start adds to the fight's health, and the share of a wound stays", () => {
    const st = world();
    const start = hero(st).per;
    st.party.hpMax += 3;
    st.party.hp = st.party.hpMax;
    const bigger = hero(st).per;
    expect(bigger).toBeGreaterThan(start + 3);
    st.party.hpMax += 10;
    st.party.hp = st.party.hpMax;
    expect(hero(st).per).toBeGreaterThan(bigger);
    st.party.hp = Math.ceil(st.party.hpMax / 2);
    const half = hero(st);
    expect(half.pool / half.per).toBeCloseTo(st.party.hp / st.party.hpMax, 1);
  });
  test("a party sent without a map health (a test, the balance script) is as before", () => {
    const base = world();
    const start = hero(base).per;
    base.party.hpMax = 9;
    base.party.hp = 9;
    const withMax = hero(base).per;
    expect(withMax).toBeGreaterThan(start);
    const party = { ...L.partyOf(base) } as any;
    delete party.hpMax;
    const b: any = B.createBattle({ seed: "s", party, foe: { kind: "beasts", strength: 1, count: 1 } });
    expect(b.units.find((u: any) => u.who === "hero").per).toBe(start);
  });
});

describe("the sheet's marks beside titles of the same meaning", () => {
  test("a mark is a painted sheet icon, and a title with no such meaning has none", () => {
    const at = (icons as any).icons as Record<string, number>;
    for (const id of [...Object.keys(L.TITLES), "slayer:wolves", "dread:men"]) {
      const m = titleMark(id);
      if (m) expect(at[m]).toBeDefined();
    }
    expect(titleMark("oathkeeper")).toBe("mark_oathkeeper");
    expect(titleMark("faithless")).toBe("mark_turncloak");
    expect(titleMark("slayer:wolves")).toBe("mark_beast_slayer");
    expect(titleMark("dread:men")).toBeUndefined();
    expect(titleMark("chatterbox")).toBeUndefined();
  });
  test("the hero's title rows carry the mark", () => {
    const { state: st } = L.newWorld({ seed: "marks", lang: "en" }) as any;
    st.party.feats = { ev: { vowkept: Math.ceil(6 * L.RULES.titles.scale) } };
    const rows = titleRows(st, "hero", "en");
    expect(rows.find((r) => r.id === "oathkeeper")?.mark).toBe("mark_oathkeeper");
  });
});
