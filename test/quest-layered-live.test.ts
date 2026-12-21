// Designs from the first live run (NanoGPT): eight answers code turned away, all for a route too
// short for the size. Code now adapts: conditional layers stand on every route until the route is long enough, and an
// `otherwise` written as a layer of its own is read. A design that is short anyway still gives no quest.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "fs";
import * as Q from "../plugins/quest/plugin.js";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const dir = `${import.meta.dir}/fixtures/layered-live/`;
const designs = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => [f.replace(".json", ""), JSON.parse(readFileSync(dir + f, "utf8"))]));
const w: any = L.newWorld({ seed: "layered-live" });
const entry = L.questEntry(w.state, "q1", null, {});
const build = (d: any, key: string) => Q.layeredQuest(d, entry, { size: "adventure", key }) as any;

describe("live designs", () => {
  test("long enough designs build a checked quest; every route has 5 to 8 decisions", () => {
    for (const name of ["gemma-0", "gemma-1", "gemma-2", "v4flash-0", "v4flash-1"]) {
      const b = build(designs[name], name);
      expect(b.errors).toBeUndefined();
      const { lang, ...rest } = b.quest;
      expect(Q.checkQuest(rest, b.manifest, entry).ok).toBe(true);
      // play every first choice to an end: the quest runs
      let run: any = Q.newRun(b.quest, b.manifest, entry);
      let steps = 0;
      while (!run.done && steps++ < 20) {
        const c = Q.choicesAt(run, b.quest, b.manifest).find((x: any) => !x.locked && !b.manifest.actions[x.action]?.optOut);
        if (!c) break;
        run = Q.stepRun(run, b.quest, b.manifest, { action: c.action, rev: run.rev }).run ?? run;
      }
      expect(steps).toBeGreaterThanOrEqual(1);
    }
  });
  test("an otherwise written as a layer of its own becomes the layer after the conditional one", () => {
    const d: any = Q.cleanDesign(designs["v4flash-1"]);
    const i = d.layers.findIndex((l: any) => l.otherwise);
    expect(i).toBeGreaterThan(0);
    expect(d.layers[i - 1].onlyIf).toBeTruthy();
    expect(d.layers[i].options.length).toBeGreaterThanOrEqual(2);
  });
  test("a design short on every route still gives no quest (the assembled one plays)", () => {
    for (const name of ["gemini-0", "gemini-1", "gemini-2"]) expect(build(designs[name], name).errors?.[0]).toMatch(/shortest route/);
  });
  test("the same design and key give the same quest", () => {
    expect(JSON.stringify(build(designs["gemma-1"], "k").quest)).toBe(JSON.stringify(build(designs["gemma-1"], "k").quest));
  });
});

describe("the prompts after the live run", () => {
  test("the design prompt asks for enough layers without only_if", () => {
    const st = w.state;
    const giver = st.people.find((p: any) => p.role === "village_head" || p.place);
    const words = { people: {}, places: {} };
    const p = V.questDesignAsk(st, w.grid, words, giver, null, "", { title: "T", trouble: "x", truth: "y", place: st.places[0].id }, [5, 8], []);
    expect(p).toContain('at least 4 layers without "only_if"');
  });
});
