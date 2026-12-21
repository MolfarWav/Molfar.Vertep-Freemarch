// The town view's rules: quarters, plans, walking, the draw order and what is heard at the gate.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import * as T from "../plugins/town/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import * as L from "../plugins/land/plugin.js";
import { scenery } from "../src/ui/town/iso.js";
import { packOf } from "../src/ui/town/packs";

setDefaultTimeout(600_000); // two hundred settlements, every quarter of each

const SEEDS = 200;
const human = packOf("human");
function inputOf(s: number, over: Record<string, unknown> = {}) {
  const kind = s % 3 === 0 ? "village" : "town";
  return {
    seed: `s${s}`,
    place: { id: "p1", kind, capital: kind === "town" && s % 7 === 1 },
    guild: kind === "town",
    roads: s % 5 === 0 ? [] : [s % 8, (s + 3) % 8],
    river: s % 2 === 0,
    residents: kind === "town" ? [{ id: "n1", role: "guildmaster" }] : [{ id: "n2", role: "head" }, { id: "n3", role: "traveller" }],
    sprites: human.sprites,
    ...over,
  };
}
// every picture "loaded": the draw order does not depend on what the pictures look like
const art = { pack: human, images: Object.fromEntries(human.sprites.map((x: any) => [x.from, {}])), props: null, ground: null };
const reaches = (plan: any, to: number[]) => String(plan.spawn) === String(to) || T.findPath(plan, plan.spawn, to).length > 0;

describe("town", () => {
  test(`quarters and plans hold together over ${SEEDS} seeds`, () => {
    const wrong: string[] = [];
    for (let s = 0; s < SEEDS; s++) {
      const input = inputOf(s);
      const graph = T.townGraph(input);
      const [min, max] = T.RULES.quarters[input.place.kind === "village" ? "village" : input.place.capital ? "capital" : "town"];
      if (graph.quarters.length < min || graph.quarters.length > max) wrong.push(`${s}: ${graph.quarters.length} quarters`);
      if (!graph.quarters.some((q: any) => q.roads.length)) wrong.push(`${s}: no road out`);
      for (const q of graph.quarters) {
        if (!T.quarterRoute(graph, graph.quarters[0].id, q.id)) wrong.push(`${s}: ${q.id} is cut off`);
        for (const id of Object.values(q.links)) if (!Object.values(graph.quarters.find((o: any) => o.id === id).links).includes(q.id)) wrong.push(`${s}: ${q.id} link to ${id} is one way`);
        const plan = T.townPlan(input, q.id, graph);
        const has = (kind: string) => plan.buildings.some((b: any) => b.kind === kind);
        if ((q.type === "old" || q.type === "village") && !has("inn")) wrong.push(`${s} ${q.id}: no inn`);
        if (q.type === "market" && !has("guild")) wrong.push(`${s} ${q.id}: no guild`);
        if (q.type === "village" && !has("head")) wrong.push(`${s} ${q.id}: no head's house`);
        if (q.type === "castle" && !has("keep")) wrong.push(`${s} ${q.id}: no keep`);
        if (plan.gates.length !== Object.keys(q.links).length + q.roads.length) wrong.push(`${s} ${q.id}: gates`);
        if (input.place.kind === "village" && (has("guild") || plan.towers.length || plan.grid.some((row: number[]) => row.includes(T.T.WALL)))) wrong.push(`${s} ${q.id}: a village with walls or a guild`);
        for (let i = 0; i < plan.buildings.length; i++) {
          const a = plan.buildings[i];
          if (a.x < 0 || a.y < 0 || a.x + a.w > plan.w || a.y + a.d > plan.h) wrong.push(`${s} ${q.id}: ${a.id} off the map`);
          for (const b of plan.buildings.slice(i + 1)) if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d) wrong.push(`${s} ${q.id}: ${a.id} on ${b.id}`);
          if (!reaches(plan, a.door)) wrong.push(`${s} ${q.id}: door of ${a.id}`);
        }
        for (const gate of plan.gates) if (!reaches(plan, T.gateCell(gate))) wrong.push(`${s} ${q.id}: gate ${gate.side}`);
        const items: any = scenery(plan, art);
        if (items.length !== items.total) wrong.push(`${s} ${q.id}: draw order lost ${items.total - items.length}`);
        if (plan.buildings.some((b: any) => !items.some((i: any) => i.b === b))) wrong.push(`${s} ${q.id}: a building is not drawn`);
      }
    }
    expect(wrong.slice(0, 20)).toEqual([]);
  });

  test("the same seed, place and quarter give the same plan", () => {
    for (const s of [1, 2, 3]) {
      const graph = T.townGraph(inputOf(s));
      expect(T.townGraph(inputOf(s))).toEqual(graph);
      for (const q of graph.quarters) expect(T.townPlan(inputOf(s), q.id)).toEqual(T.townPlan(inputOf(s), q.id));
    }
  });

  test("residents are at home, and a capital is larger", () => {
    const input = inputOf(3); // a village
    const graph = T.townGraph(input);
    const plans = graph.quarters.map((q: any) => T.townPlan(input, q.id, graph));
    const homes = plans.flatMap((p: any) => p.buildings.filter((b: any) => b.residents.length));
    expect(homes.flatMap((b: any) => b.residents).sort()).toEqual(["n2", "n3"]);
    expect(homes.find((b: any) => b.residents.includes("n2")).kind).toBe("head");
    expect(T.townGraph(inputOf(4, { place: { id: "p1", kind: "town", capital: true } })).quarters.length).toBeGreaterThanOrEqual(5);
  });

  test("walking in small steps ends where one step does, and charges the same minutes", () => {
    const graph = T.townGraph(inputOf(1));
    const plan = T.townPlan(inputOf(1), graph.quarters[0].id, graph);
    const to = plan.buildings[0].door;
    const start = () => {
      const w = T.newWalk(plan.spawn, T.gateCell(plan.gates[0]));
      w.path = T.findPath(plan, w.at, to);
      return w;
    };
    const one = start(), many = start();
    const whole = T.stepWalk(one, 1000);
    let walked = 0, owed = 0, minutes = 0;
    for (let i = 0; i < 4000 && T.walking(many); i++) {
      const cells = T.stepWalk(many, 0.37);
      walked += cells;
      const charge = T.walkCharge(owed, cells, L.RULES.substep);
      owed = charge.owed;
      minutes += charge.minutes;
    }
    expect(many.at).toEqual(one.at);
    expect(walked).toBeCloseTo(whole, 5);
    expect(Math.abs(minutes + owed - walked * T.RULES.minutesPerCell)).toBeLessThan(1e-6);
    expect(minutes % L.RULES.substep).toBe(0);
  });

  test("fewer people are out at night, never more than the cap", () => {
    for (const type of Object.keys(T.RULES.crowd)) {
      expect(T.crowdSize(type, 2)).toBeLessThan(T.crowdSize(type, 12) + 1);
      expect(T.crowdSize(type, 12)).toBeLessThanOrEqual(T.RULES.crowdCap);
    }
  });
});

describe("heard at the gate", () => {
  test("no line names a place the party has not found", () => {
    for (let s = 0; s < 20; s++) {
      const st: any = L.newWorld({ seed: `gate${s}`, lang: "en" }).state;
      const home = st.places.find((p: any) => p.found && (p.kind === "town" || p.kind === "village")) || st.places.find((p: any) => p.found);
      for (const p of st.places) p.trouble = st.clock.t + 1440; // everything is in trouble, found or not
      const facts = V.gateFacts(st, { places: {} }, home.id);
      expect(facts.length).toBeGreaterThanOrEqual(2);
      const lines: string[] = V.plainRumours(facts, "en");
      for (const p of st.places.filter((x: any) => !x.found)) for (const line of lines) expect(line).not.toContain(p.name);
      expect(V.plainRumours(facts, "uk").length).toBe(lines.length);
    }
  });
});
