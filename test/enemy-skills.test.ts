// Foes have skills of their own. Creatures do what their nature lets them
// (`CREATURE_ACTIVES` in the battle, listed per creature in land's `CREATURES`), a band's squads use their trade's
// actives from a strength, both through the same `act`/`useSkill` path as the party's; the field book shows what was
// seen in a fight, and all of it once the creature is studied.
import { expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";
import { creatureSkillsKnown, skillsShown } from "../src/game/field-book";

// A pack on an open field, every figure off it but those placed; `who` moves first.
function pack(family: string, place: Record<string, [number, number]>, who: string, strength = 7) {
  const b: any = B.createBattle({ seed: `enemy-${family}`, ground: ".", foe: { kind: "beasts", family, strength, creatures: L.creaturesOf(family) }, party: { mod: 1 }, deploy: false });
  b.blockers = {}; b.mud = []; b.holy = []; b.fire = {};
  b.terrain = Array.from({ length: B.RULES.rows }, () => "p".repeat(B.RULES.cols));
  for (const u of b.units) u.gone = "rout";
  for (const [id, [c, r]] of Object.entries(place)) Object.assign(B.unitById(b, id), { gone: null, c, r });
  b.order = [who, ...b.units.filter((u: any) => !u.gone && u.id !== who).map((u: any) => u.id)];
  b.turn = 0; b.phase = "fight"; b.round = 2;
  return b;
}

test("every skill a creature lists is known to the battle and worded in both languages", () => {
  for (const [id, c] of Object.entries(L.CREATURES) as [string, any][]) {
    expect(c.skills.length).toBeGreaterThan(0);
    for (const s of c.skills) {
      expect(B.activeOf(s)).not.toBeNull();
      const words = (L.CREATURE_SKILLS as any)[s] || (L.PERKS as any[]).find((p) => p.id === s);
      expect(words?.name?.en && words?.name?.uk && words?.line?.en && words?.line?.uk).toBeTruthy();
    }
    expect(id in B.BATTLE_ACTIVES).toBe(false);
  }
  // the creatures' own actives stay apart from the learned ones (test/battle-skills keeps those equal to land's PERKS)
  for (const id of Object.keys(B.CREATURE_ACTIVES)) {
    expect(id in B.BATTLE_ACTIVES).toBe(false);
    expect((L.CREATURE_SKILLS as any)[id]).toBeDefined();
  }
});

test("a pack's figures carry their creature's skills, and pay for them in health", () => {
  const b: any = B.createBattle({ seed: "pack-skills", ground: ".", foe: { kind: "beasts", family: "wolves", strength: 7, creatures: L.creaturesOf("wolves") }, party: { mod: 1 }, deploy: false });
  expect(B.unitById(b, "foe0").skills).toEqual({ maul: 1 });
  expect(B.unitById(b, "foe1").skills).toEqual({ pounce: 1 });
  const plain: any = B.createBattle({ seed: "pack-skills", ground: ".", foe: { kind: "beasts", family: "wolves", strength: 7, creatures: { ...L.creaturesOf("wolves"), many: { ...L.creaturesOf("wolves").many, skills: [] } } }, party: { mod: 1 }, deploy: false });
  expect(B.unitById(b, "foe1").per).toBeLessThan(B.unitById(plain, "foe1").per);
  // a meeting from an old save, without the creatures' numbers, has no skills
  const old: any = B.createBattle({ seed: "pack-skills", ground: ".", foe: { kind: "beasts", family: "wolves", strength: 7 }, party: { mod: 1 }, deploy: false });
  expect(B.unitById(old, "foe1").skills).toBeUndefined();
});

test("a band's squads use their trade's actives from a strength, the leader Hold the line", () => {
  expect(B.bandActives(5, "line", false)).toEqual({});
  expect(B.bandActives(6, "line", false)).toEqual({ shield_bash: 2 });
  expect(B.bandActives(6, "arch", false)).toEqual({});
  expect(B.bandActives(7, "arch", false)).toEqual({ aimed_shot: 2 });
  expect(B.bandActives(6, "line", true)).toEqual({ hold_the_line: 1 });
  const b: any = B.createBattle({ seed: "band-skills", ground: ".", foe: { kind: "band", size: 8, strength: 8 }, party: { mod: 1 }, deploy: false });
  expect(B.unitById(b, "foe0").skills).toEqual({ hold_the_line: 1 });
  expect(b.units.filter((u: any) => u.side === "them" && u.skills).length).toBeGreaterThan(1);
});

test("Web pins at three cells without a blow; Venom poisons for three turns", () => {
  const b = pack("spiders", { hero: [3, 3], foe1: [6, 3] }, "foe1");
  expect(B.skillTargets(b, B.unitById(b, "foe1"), "web")).toEqual(["hero"]);
  const r = B.act(b, { k: "skill", id: "web", target: "hero" });
  expect(r.ok).toBe(true);
  expect(B.unitById(b, "hero").pinned).toBe(true);
  expect(B.unitById(b, "hero").pool).toBe(B.unitById(b, "hero").per);

  const q = pack("spiders", { hero: [3, 3], foe0: [4, 3] }, "foe0");
  const hero = B.unitById(q, "hero");
  let events: any[] = [];
  // a miss leaves no poison; the seeded rolls move on, so a few tries find a hit
  for (let tries = 0; tries < 10 && !events.some((e) => e.k === "venom"); tries++) {
    B.unitById(q, "foe0").skills.venom = 1;
    q.order = ["foe0", "hero"]; q.turn = 0;
    events = B.act(q, { k: "skill", id: "venom", target: "hero" }).events;
  }
  // the act ends the spider's turn and the hero's starts: the poison eats at them at once
  const hit = events.find((e) => e.k === "hit" && e.id === "hero");
  const poison = events.findIndex((e) => e.k === "poison" && e.id === "hero");
  expect(poison).toBeGreaterThan(-1);
  expect(events[poison + 1]).toMatchObject({ k: "hit", id: "hero", dmg: B.RULES.creature.venom.dmg });
  expect(hit.dmg).toBeGreaterThan(0);
  expect(hero.venom).toEqual({ n: B.RULES.creature.venom.rounds - 1, dmg: B.RULES.creature.venom.dmg });
});

test("Rise again stands a fallen one of its kind up, once a battle for the side", () => {
  const b = pack("dead", { hero: [2, 3], foe1: [5, 3], foe2: [6, 3] }, "foe1");
  Object.assign(B.unitById(b, "foe2"), { gone: "fell", pool: 0, count: 0 });
  const raiser = B.unitById(b, "foe1");
  expect(raiser.skills.raise).toBe(1);
  expect(B.skillTargets(b, raiser, "raise")).toBeNull();
  const r = B.act(b, { k: "skill", id: "raise" });
  expect(r.ok).toBe(true);
  const up = B.unitById(b, "foe2");
  expect(up.gone).toBeNull();
  expect(up.pool).toBe(Math.max(1, Math.round(up.per * B.RULES.creature.raise)));
  expect(B.dist(up, raiser)).toBe(1);
  // another dead of the same side cannot raise again
  Object.assign(up, { gone: "fell", pool: 0, count: 0, raised: false });
  const other = B.unitById(b, "foe3");
  Object.assign(other, { gone: null, c: 5, r: 5 });
  expect(B.skillTargets(b, other, "raise")).toEqual([]);
});

test("Gnaw takes a tier off armour; Roar takes morale, less from a strong Will", () => {
  const b = pack("vermin", { hero: [3, 3], foe1: [4, 3] }, "foe1");
  const hero = B.unitById(b, "hero");
  hero.armour = 2;
  let tries = 0;
  while (hero.armour === 2 && tries++ < 10) {
    B.unitById(b, "foe1").skills.gnaw = 2;
    b.order = ["foe1", "hero"]; b.turn = 0;
    B.act(b, { k: "skill", id: "gnaw", target: "hero" });
  }
  expect(hero.armour).toBe(1);

  const m = pack("monsters", { hero: [3, 3], foe1: [6, 3] }, "foe1");
  const h = B.unitById(m, "hero");
  h.wil = 2;
  const was = h.morale;
  expect(B.act(m, { k: "skill", id: "roar" }).ok).toBe(true);
  expect(h.morale).toBe(was - (B.RULES.creature.roar - 2 * B.RULES.creature.roarWil));
});

test("what a creature was seen doing goes from the battle's outcome into the field book", () => {
  const b = pack("spiders", { hero: [3, 3], foe1: [6, 3] }, "foe1");
  B.act(b, { k: "skill", id: "web", target: "hero" });
  b.winner = "us";
  expect(B.outcomeOf(b).seen).toEqual({ spider: ["web"] });

  const st: any = L.newWorld({ seed: "enemy-skills-book", lang: "en" } as any).state;
  L.noteMeeting(st, { family: "spiders", strength: 7, t: 600, ground: ".", won: true, seen: { spider: ["web", "fire_breath"], "spider-queen": ["venom"], wolf: ["pounce"] } });
  expect(st.field.creatures.spider.skills).toEqual(["web"]); // a skill the spider does not have is dropped
  expect(st.field.creatures["spider-queen"].skills).toEqual(["venom"]);
  expect(st.field.creatures.wolf).toBeUndefined();
  // a later meeting adds, never removes
  L.noteMeeting(st, { family: "spiders", strength: 7, t: 900, ground: ".", won: true });
  expect(st.field.creatures.spider.skills).toEqual(["web"]);
});

test("the book shows the skills seen, and every one of them once the creature is studied", () => {
  expect(skillsShown(["venom", "web"], [], 0)).toEqual({ shown: [], hidden: 2 });
  expect(skillsShown(["venom", "web"], ["web"], 1)).toEqual({ shown: ["web"], hidden: 1 });
  expect(skillsShown(["venom", "web"], [], 2)).toEqual({ shown: ["venom", "web"], hidden: 0 });
});

test("the battle card counts what a creature did in this fight before the book has it", () => {
  const id = L.creaturesOf("wolves").big.id;
  const all: string[] = (L.CREATURES as any)[id].skills;
  const st: any = { field: { creatures: {} }, party: { sheet: L.newSheet("hunter", {}) } };
  expect(creatureSkillsKnown(st, id)).toEqual({ shown: [], hidden: all.length });
  expect(creatureSkillsKnown(st, id, [all[0]])).toEqual({ shown: [all[0]], hidden: all.length - 1 });
  st.field.creatures[id] = { met: 1, wins: 99, skills: [] };
  expect(creatureSkillsKnown(st, id)).toEqual({ shown: all, hidden: 0 });
  // a kind without skills, or none at all, says nothing
  expect(creatureSkillsKnown(st, "nobody")).toEqual({ shown: [], hidden: 0 });
});
