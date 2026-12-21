// Scenes of one level of an assembled quest are asked side by side.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as Q from "../plugins/quest/plugin.js";
import { nextSceneBatch } from "../src/lib/scene-batch";

// n0 -> (a, b) -> n2 -> end; a pocket p hangs off a's miss and leads to n2
const brief = {
  scenes: [
    { id: "n0", choices: [{ next: { done: "a" } }, { next: { done: "b" } }] },
    { id: "a", choices: [{ next: { full: "n2", miss: "p" } }] },
    { id: "b", choices: [{ next: { done: "n2" } }] },
    { id: "p", choices: [{ next: { done: "n2" } }] },
    { id: "n2", choices: [{ next: { full: "win", miss: "fail" } }] },
  ],
};

describe("asking scenes side by side", () => {
  test("a scene waits for every scene before it on a route; scenes of one level go together", () => {
    expect(nextSceneBatch(brief, ["n0", "a", "b", "p", "n2"], "n0")).toEqual(["n0"]);
    expect(nextSceneBatch(brief, ["a", "b", "p", "n2"], "n0")).toEqual(["a", "b"]);
    expect(nextSceneBatch(brief, ["p", "n2"], "a")).toEqual(["p"]);
    expect(nextSceneBatch(brief, ["n2"], "b")).toEqual(["n2"]);
  });
  test("the scene the player stands on goes first, alone when it still waits for an earlier one", () => {
    expect(nextSceneBatch(brief, ["a", "b", "p", "n2"], "b")).toEqual(["b", "a"]);
    expect(nextSceneBatch(brief, ["n0", "a", "b", "p", "n2"], "n2")).toEqual(["n2"]);
  });
  test("a whole assembled quest of every size is told in batches, every scene once, at most three at a time", () => {
    const { state } = L.newWorld({ seed: "scene-batch" });
    for (const size of ["trifle", "adventure", "matter"]) {
      const entry: any = { ...L.questEntry(state, `qb-${size}`), lang: "en" };
      const { brief: b } = Q.assembleQuest(entry, { size, key: `qb-${size}` });
      const left = b.scenes.map((s: any) => s.id);
      const told: string[] = [];
      let calls = 0;
      while (left.length) {
        const batch = nextSceneBatch(b, left, "n0");
        expect(batch.length).toBeGreaterThan(0);
        expect(batch.length).toBeLessThanOrEqual(3);
        for (const id of batch) left.splice(left.indexOf(id), 1);
        told.push(...batch);
        calls++;
      }
      expect(told.sort()).toEqual(b.scenes.map((s: any) => s.id).sort());
      if (size === "matter") expect(calls).toBeLessThan(b.scenes.length);
    }
  });
});
