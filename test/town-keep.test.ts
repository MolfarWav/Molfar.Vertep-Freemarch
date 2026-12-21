// A generated town is saved whole and read back, so an update cannot move a building.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import * as T from "../plugins/town/plugin.js";
import * as L from "../plugins/land/plugin.js";
import { packOf } from "../src/ui/town/packs";

setDefaultTimeout(60_000);
const human = packOf("human");
const elf = packOf("elf");

function inputFor(seed: string, sprites: any[], over: Record<string, unknown> = {}) {
  return { seed, place: { id: "p1", kind: "town", capital: true }, guild: true, roads: [0, 2], river: false, residents: [{ id: "n1", role: "guildmaster" }, { id: "n2", role: "traveller" }, { id: "n3", role: "traveller" }], sprites, ...over };
}
const layout = (plan: any) => plan.buildings.map((b: any) => [b.id, b.kind, b.x, b.y, b.w, b.d, b.face, b.seed]);
const picture = (plan: any, sprites: any[]) => plan.buildings.map((b: any) => (typeof b.art === "number" ? (sprites[b.art] ? T.spriteKey(sprites[b.art]) : undefined) : null));
const clone = (v: any) => JSON.parse(JSON.stringify(v));
function made(seed: string, sprites = human.sprites) {
  const input = inputFor(seed, sprites);
  const graph = T.townGraph(input);
  return { input, graph, plans: Object.fromEntries(graph.quarters.map((q: any) => [q.id, T.townPlan(input, q.id, graph)])) };
}

describe("the picture of a saved building", () => {
  test("stamped and bound to the same pack, nothing moves", () => {
    for (const seed of ["k1", "k2", "k3"]) {
      const { plans } = made(seed);
      for (const plan of Object.values(plans) as any[]) {
        const before = clone(plan);
        const back = T.bindArt(clone(T.stampArt(plan, human.sprites)), human.sprites);
        expect(back.buildings.map((b: any) => b.art)).toEqual(before.buildings.map((b: any) => b.art));
        expect(layout(back)).toEqual(layout(before));
      }
    }
  });
  test("a repacked list: every building keeps its own picture", () => {
    const { plans } = made("k4");
    const reversed = [...human.sprites].reverse();
    let pictured = 0;
    for (const plan of Object.values(plans) as any[]) {
      const kept = clone(T.stampArt(plan, human.sprites));
      const was = picture(kept, human.sprites);
      const back = T.bindArt(kept, reversed);
      expect(picture(back, reversed)).toEqual(was);
      pictured += was.filter(Boolean).length;
    }
    expect(pictured).toBeGreaterThan(5);
  });
  test("a picture that is gone: one of the same purpose, by the building's seed, never an index out of range", () => {
    const { plans } = made("k5");
    const gone = new Set<string>();
    for (const plan of Object.values(plans) as any[]) T.stampArt(plan, human.sprites).buildings.forEach((b: any) => b.artKey && gone.add(b.artKey));
    const thinned = human.sprites.filter((s: any, i: number) => i % 2 === 0 || !gone.has(T.spriteKey(s)));
    for (const plan of Object.values(plans) as any[]) {
      const a = T.bindArt(clone(plan), thinned), b = T.bindArt(clone(plan), thinned);
      expect(a).toEqual(b);
      for (const x of a.buildings) {
        if (x.art === null) continue;
        expect(x.art).toBeGreaterThanOrEqual(0);
        expect(x.art).toBeLessThan(thinned.length);
      }
      expect(layout(a)).toEqual(layout(plan));
    }
    const none = T.bindArt(clone(Object.values(plans)[0]), []);
    expect(none.buildings.every((b: any) => b.art === null)).toBe(true);
  });
  test("a building drawn by code stays so when a picture for it arrives", () => {
    const input = inputFor("k6", []);
    const graph = T.townGraph(input);
    const plan = T.stampArt(T.townPlan(input, graph.quarters[0].id, graph), []);
    expect(plan.buildings.every((b: any) => b.art === null)).toBe(true);
    expect(T.bindArt(clone(plan), human.sprites).buildings.every((b: any) => b.art === null)).toBe(true);
  });
});

describe("a saved town is not made again", () => {
  test("a pack with other pictures lays a different town; the saved plan keeps its streets and houses", () => {
    let differs = 0;
    for (const seed of ["k7", "k8", "k9", "k10"]) {
      const a = made(seed, human.sprites), b = made(seed, elf.sprites);
      const q = a.graph.quarters[0].id;
      if (JSON.stringify(layout(a.plans[q])) !== JSON.stringify(layout(b.plans[q]))) differs++;
      const saved = clone(T.stampArt(a.plans[q], human.sprites));
      const loaded = T.bindArt(saved, elf.sprites);
      expect(layout(loaded)).toEqual(layout(a.plans[q]));
      expect(loaded.grid).toEqual(a.plans[q].grid);
    }
    expect(differs).toBeGreaterThan(0); // the generator really does follow the pack, which is why the plan is kept
  });
  test("residents are seated again at the saved doors; the layout does not change", () => {
    const { input, graph, plans } = made("k11");
    const q = graph.quarters.find((x: any) => x.id === "market")?.id ?? graph.quarters[0].id;
    const plan = clone(plans[q]);
    const before = layout(plan);
    for (const b of plan.buildings) b.residents = ["ghost"];
    T.reseat(input, graph, plan);
    expect(layout(plan)).toEqual(before);
    expect(plan.buildings.flatMap((b: any) => b.residents)).not.toContain("ghost");
    expect(plan.buildings.flatMap((b: any) => b.residents)).toEqual(plans[q].buildings.flatMap((b: any) => b.residents));
  });
});

// ---- the save's side ----
function fakeHost() {
  const files = new Map<string, string>();
  return {
    files,
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
    },
  };
}
const route = (host: any, method: string, path: string, body?: any) => L.handleRoute({ method, path, body, query: {} }, host) as any;
function world(seed = "keep") {
  const host = fakeHost();
  const st = route(host, "POST", "/land/saves", { seed, lang: "en" }).json.state;
  const place = st.places.find((p: any) => p.kind === "town");
  const input = { ...inputFor(st.seed, human.sprites), place: { id: place.id, kind: "town", capital: true } };
  const graph = T.townGraph(input);
  return { host, st, place, input, graph, plan: (q: string) => T.stampArt(T.townPlan(input, q, graph), human.sprites) };
}

describe("the save keeps a town", () => {
  test("nothing at first; then the first graph and the first plan of a quarter win", () => {
    const w = world();
    const url = `/land/saves/w1/town/${w.place.id}`;
    expect(route(w.host, "GET", url).json.town).toBeNull();
    const first = w.graph.quarters[0].id;
    const put = route(w.host, "PUT", url, { graph: w.graph, plans: { [first]: w.plan(first) } });
    expect(put.status).toBe(200);
    expect(route(w.host, "GET", url).json.town).toEqual(put.json.town);
    // another generator's version of the same quarter and a different graph arrive: both are ignored
    const other = clone(w.plan(first));
    other.buildings.forEach((b: any) => (b.x += 1));
    const again = route(w.host, "PUT", url, { graph: { ...w.graph, quarters: [{ id: "x" }] }, plans: { [first]: other } });
    expect(again.json.town.graph).toEqual(w.graph);
    expect(layout(again.json.town.plans[first])).toEqual(layout(w.plan(first)));
  });
  test("a quarter visited later is added to the file", () => {
    const w = world();
    const url = `/land/saves/w1/town/${w.place.id}`;
    const [a, b] = w.graph.quarters.map((q: any) => q.id);
    route(w.host, "PUT", url, { graph: w.graph, plans: { [a]: w.plan(a) } });
    const out = route(w.host, "PUT", url, { graph: w.graph, plans: { [b]: w.plan(b) } });
    expect(Object.keys(out.json.town.plans).sort()).toEqual([a, b].sort());
    expect(Object.keys(route(w.host, "GET", url).json.town.plans).sort()).toEqual([a, b].sort());
  });
  test("what is not a town, or not of this world, is refused", () => {
    const w = world();
    const url = `/land/saves/w1/town/${w.place.id}`;
    expect(route(w.host, "PUT", url, {}).status).toBe(400);
    expect(route(w.host, "PUT", url, { graph: { quarters: [] } }).status).toBe(400);
    expect(route(w.host, "PUT", `/land/saves/w1/town/nope`, { graph: w.graph }).status).toBe(404);
    const ruin = w.st.places.find((p: any) => p.kind !== "town" && p.kind !== "village");
    expect(route(w.host, "GET", `/land/saves/w1/town/${ruin.id}`).status).toBe(404);
    expect(route(w.host, "POST", url, {}).status).toBe(405);
    // a plan of a quarter the graph does not have, or with no buildings, is dropped
    const out = route(w.host, "PUT", url, { graph: w.graph, plans: { ghost: w.plan(w.graph.quarters[0].id), [w.graph.quarters[0].id]: { w: 5, h: 5 } } });
    expect(out.json.town.plans).toEqual({});
    // too large to keep
    const big = w.plan(w.graph.quarters[0].id);
    (big as any).pad = "x".repeat(700_000);
    const h2 = world("keep2");
    expect(route(h2.host, "PUT", `/land/saves/w1/town/${h2.place.id}`, { graph: h2.graph, plans: { [h2.graph.quarters[0].id]: big } }).status).toBe(413);
  });
  test("a new world on the same id does not inherit the old towns; deleting the world removes them", () => {
    const w = world("old");
    const url = `/land/saves/w1/town/${w.place.id}`;
    route(w.host, "PUT", url, { graph: w.graph, plans: { [w.graph.quarters[0].id]: w.plan(w.graph.quarters[0].id) } });
    expect([...w.host.files.keys()].some((k) => k.startsWith("saves/w1/towns/"))).toBe(true);
    // the file of another seed is not served even if it is still there
    const file = `saves/w1/towns/${w.place.id}.json`;
    const stale = JSON.parse(w.host.files.get(file)!); stale.seed = "someone else";
    w.host.files.set(file, JSON.stringify(stale));
    expect(route(w.host, "GET", url).json.town).toBeNull();
    w.host.files.set(file, JSON.stringify({ ...stale, seed: w.st.seed }));
    expect(route(w.host, "POST", "/land/saves", { seed: "new", replace: true }).status).toBe(201);
    expect([...w.host.files.keys()].some((k) => k.startsWith("saves/w1/towns/"))).toBe(false);
    route(w.host, "PUT", `/land/saves/w1/town/${w.place.id}`, {});
    expect(route(w.host, "DELETE", "/land/saves/w1").status).toBe(200);
    expect([...w.host.files.keys()].some((k) => k.startsWith("saves/w1/"))).toBe(false);
  });
});
