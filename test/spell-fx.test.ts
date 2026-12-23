// The look of the spells on the battle board (spell-fx.ts): every spell of the book has an effect, it starts and ends where
// the rules say, and its numbers wait for it.
import { describe, expect, test } from "bun:test";
import * as B from "../src/shared/battle.js";
import { castOf, doers } from "../src/game/battle";
import { isSpell } from "../src/game/spellbook";
import { strings } from "../src/lib/strings";
import { geo } from "../src/ui/battle/art";
import { SPELL_FX, SPELL_LIFE, spellLag, spellSvg } from "../src/ui/battle/spell-fx";

const SPELLS = Object.keys(B.BATTLE_ACTIVES).filter(isSpell);
const unit = (id: string, c: number, r: number) => [id, { id, c, r }] as [string, any];
const before = new Map([unit("mage", 3, 3), unit("a", 6, 3), unit("b", 6, 2), unit("mate", 3, 4)]);

describe("spell effects", () => {
  test("every spell of the book has one, and nothing else does", () => {
    expect(SPELLS.length).toBeGreaterThan(20);
    expect([...SPELL_FX].sort()).toEqual([...SPELLS].sort());
    expect(spellLag("whirlwind")).toBe(0);
    expect(spellLag("constructor")).toBe(0);
  });

  test("each draws something whole, the same on every redraw, on both boards", () => {
    for (const turn of [false, true]) {
      const G = geo(turn);
      for (const id of SPELLS) {
        const cast = { id, from: [3, 3] as [number, number], to: [6, 3] as [number, number], struck: [[6, 3], [6, 2]] as [number, number][], area: [[6, 3], [6, 2], [7, 3]] as [number, number][] };
        const svg = spellSvg(G, cast, 0, 5);
        expect(svg).toContain('class="sp-');
        expect(svg).not.toMatch(/NaN|undefined|Infinity/);
        expect(svg.match(/<g/g)!.length).toBe(svg.match(/<\/g>/g)!.length);
        expect(spellSvg(G, cast, 0, 5)).toBe(svg);
        // an effect ends before the scene lets go of it
        for (const [, t, d] of svg.matchAll(/--t:(-?\d+)ms;--d:(\d+)ms/g)) expect(Number(t) + Number(d)).toBeLessThanOrEqual(SPELL_LIFE);
        // the caster's target may be itself or nobody
        expect(spellSvg(G, { ...cast, to: null, struck: [], area: [] }, 0, 5)).not.toMatch(/NaN|undefined/);
      }
    }
  });

  test("it reaches whom the rules reached: not the caster hit back, nor the poison of the next turn", () => {
    const cast = castOf([
      { k: "skill", id: "mage", skill: "chain_lightning", target: "a" },
      { k: "strike", id: "mage", target: "a" }, { k: "hit", id: "a", c: 6, r: 3 },
      { k: "miss", id: "b", by: "mage", c: 6, r: 2 },
      { k: "counter", id: "a", target: "mage" }, { k: "hit", id: "mage", c: 3, r: 3 },
      { k: "poison", id: "mate" }, { k: "hit", id: "mate", c: 3, r: 4 },
    ], 0, before);
    expect(cast).toMatchObject({ kind: "spell", spell: "chain_lightning", from: [3, 3], to: [6, 3], struck: [[6, 3], [6, 2]] });
    expect(cast.area[0]).toEqual([6, 3]);
    expect(cast.area.length).toBeGreaterThan(3);
  });

  test("a weapon's skill and a creature's are left as they were", () => {
    expect(castOf([{ k: "skill", id: "mage", skill: "whirlwind", target: null }], 0, before)).toBeNull();
    expect(castOf([{ k: "skill", id: "a", skill: "web", target: "mage" }], 0, before)).toBeNull();
    expect(castOf([{ k: "guard", id: "a" }], 0, before)).toBeNull();
  });
});

test("the harm of poison and of burning ground is nobody's blow in the battle log", () => {
  const events = [
    { k: "strike", id: "mage", target: "a" }, { k: "hit", id: "a" }, { k: "counter", id: "a", target: "mage" }, { k: "hit", id: "mage" },
    { k: "poison", id: "mate" }, { k: "hit", id: "mate" }, { k: "burn", id: "mate" }, { k: "hit", id: "mate" },
  ];
  expect(doers(events, "mage")).toEqual(["mage", "mage", "a", "a", null, null, null, null]);
  expect(doers([{ k: "hit", id: "a" }], "mage")).toEqual(["mage"]);
  for (const lang of ["en", "uk"] as const) for (const k of ["damageOwn", "lossesOwn"]) {
    expect(strings[lang][`battle.log.${k}`]).toContain("{t}");
    expect(strings[lang][`battle.log.${k}`]).not.toContain("{a}");
  }
});
