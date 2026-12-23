// The spell book: the spells lie apart from the quick actions, a page per school, and each
// has a picture of its own, on the hero sheet as well as in the battle.
import { afterAll, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as B from "@/shared/battle.js";
import * as L from "@/shared/land.js";
import painted from "@/ui/art/sheet-icons.json";
import { active, closeBattle, myTurn, openBattle, spellTargets } from "@/game/battle";
import { isSpell, spellPages } from "@/game/spellbook";
import { game } from "@/game/store";
import { SpellBook } from "@/ui/battle/SpellBook";
import { HeroView } from "@/ui/hero/HeroView";
import { SheetIcon } from "@/ui/hero/art";
import { SPELL_ART, spellImage } from "@/ui/spell-art";

const SCHOOLS = L.MAGIC_SCHOOLS as string[];
const ACTIVES = Object.entries(B.BATTLE_ACTIVES as Record<string, any>);
const at = painted.icons as Record<string, number>;
afterAll(() => closeBattle());

test("every learned active of the battle and every school has a picture, and no two spells share one", () => {
  for (const id of [...ACTIVES.map(([id]) => id), ...SCHOOLS]) expect([id, at[id] !== undefined || !!spellImage(id)]).toEqual([id, true]);
  const drawn = Object.keys(SPELL_ART).map((id) => spellImage(id));
  expect(new Set(drawn).size).toBe(drawn.length);
  // a drawing for nothing is a typo in its id
  for (const id of Object.keys(SPELL_ART)) expect([id, isSpell(id) || SCHOOLS.includes(id)]).toEqual([id, true]);
  expect(renderToStaticMarkup(<SheetIcon id="fireball" />)).toContain("data:image/svg+xml");
});

test("the book holds the six schools' actives, five to a page, and no weapon's", () => {
  for (const [id, a] of ACTIVES) expect([id, isSpell(id)]).toEqual([id, SCHOOLS.includes(a.skill)]);
  const all = spellPages(ACTIVES.map(([id]) => id));
  expect(all.map((p) => p.school)).toEqual(SCHOOLS);
  for (const p of all) expect(p.spells.map((s) => s.rank)).toEqual([1, 2, 3, 4, 5]);
  expect(spellPages(["lunge"])).toEqual([]);
  expect(spellPages(["fireball"])).toEqual([{ school: "fire", spells: [{ id: "fireball", rank: 2, known: true }] }]);
  expect(spellPages(["fireball"], true)[0].spells.filter((s) => !s.known).length).toBe(4);
});

const witch = () => {
  const sheet: any = L.newSheet("witch", { attrs: false });
  for (const s of SCHOOLS) sheet.skills[s] = { rank: 0, marks: 0 };
  sheet.skills.fire = { rank: 3, marks: 0 };
  return sheet;
};

test("the hero sheet has the book apart from the perks, with what is still to learn", () => {
  const { state, grid } = L.newWorld({ seed: "spellbook", lang: "en" });
  const g = game();
  g.st = state;
  g.grid = grid;
  g.phase = "play" as any;
  state.party.sheet = witch();
  const html = renderToStaticMarkup(<HeroView phone={false} />);
  expect(html).toContain("Spell book");
  expect(html.split('aria-label="Fireball"').length).toBe(2); // once: not among the perks too
  expect(html).toContain("Firestorm: opens at rank 5");
  expect(html).not.toContain("Lightning");
});

test("the battle's book shows only what the figure can cast, with the uses left", () => {
  for (let i = 0; i < 60; i++) {
    openBattle({ seed: `book-${i}`, ground: ".", deploy: false, foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, sheet: { ...witch(), attrs: { ...witch().attrs, agi: 12 } }, gear: { skill: "arcana", atk: 1 } } }, "book", "Book");
    if (active()?.id === "hero" && myTurn()) break;
  }
  expect(active().id).toBe("hero");
  active().skills.fire_bolt = 0;
  const html = renderToStaticMarkup(<SpellBook ui={{ book: true } as any} />);
  expect(html).toContain("Fire bolt");
  expect(html).toContain("Spent for this battle.");
  expect(html).not.toContain("Firestorm");
  expect(renderToStaticMarkup(<SpellBook ui={{ book: false } as any} />)).toBe("");
  expect(typeof spellTargets("fireball")).toBe("number");
});
