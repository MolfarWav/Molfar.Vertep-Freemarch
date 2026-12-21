import { describe, expect, test } from "bun:test";
import { geo, sceneSvg, type Figure, type Scene } from "../src/ui/battle/art";

const hero: Figure = { id: "hero", side: "us", type: "line", name: "Hero", cmd: true, hero: true, beast: null, who: "hero", count: 1, max: 1, hp: 1, morale: 60, guard: false, braced: false, c: 1, r: 3 };
const foe: Figure = { ...hero, id: "foe0", side: "them", name: "Foe", cmd: false, hero: false, who: null, c: 3, r: 3 };
const scene = (more: Partial<Scene>): Scene => ({
  figures: [hero, foe], pictures: {}, art: false, blockers: {}, mud: [], holy: [], conditionNames: { mud: "mud", holy: "holy" },
  layer: false, zone: null, selected: hero, moves: [], range: [], aura: false, marked: [], ghost: null, target: null,
  actor: hero, ranged: false, helpers: [], flankLabel: "+10", fx: [], now: 0, ...more,
});
// The ghost of a walk not yet confirmed and the aim marks of a blow sit over the cells: without pointer events of their
// own a tap on them reaches the cell (or figure) under them, so "tap again to confirm" works.
describe("taps go through the marks of an order not yet confirmed", () => {
  test("the ghost and its line take no pointer events", () => {
    const plain = sceneSvg(geo(false), scene({}));
    const svg = sceneSvg(geo(false), scene({ ghost: "4,3" }));
    expect(svg.startsWith(plain.slice(0, -4))).toBe(true);
    const added = svg.slice(plain.length - 4);
    expect(added.startsWith(`<g pointer-events="none">`)).toBe(true);
  });
  test("the aim marks take no pointer events", () => {
    const plain = sceneSvg(geo(false), scene({}));
    const svg = sceneSvg(geo(false), scene({ target: foe }));
    expect(svg.startsWith(plain.slice(0, -4))).toBe(true);
    const added = svg.slice(plain.length - 4);
    expect(added.startsWith(`<g pointer-events="none">`)).toBe(true);
  });
});
