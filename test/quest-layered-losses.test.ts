// The live play: a failed choice in a model's quest cost only time. Code now makes every
// failed roll in a layer cost something real (health, coins, the giver's trust, a companion's health), in a seeded order,
// whatever stake the model named; a "no, but" leaves a penalty that weighs on the decisive roll. A loss with no room
// left under the size's limits is skipped and the penalty stays.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "fs";
import * as Q from "../plugins/quest/plugin.js";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const dir = `${import.meta.dir}/fixtures/layered-live/`;
const designs = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => [f.replace(".json", ""), JSON.parse(readFileSync(dir + f, "utf8"))]));
const w: any = L.newWorld({ seed: "layered-losses" });
const entry = L.questEntry(w.state, "q1", null, {});
const build = (d: any, key: string) => Q.layeredQuest(d, entry, { size: "adventure", key }) as any;
const BUILT = ["gemma-0", "gemma-1", "gemma-2", "v4flash-0", "v4flash-1"];
const REAL = ["hp", "coins", "giver", "mateHp", "standing", "item"];
const PEN = ["shaken", "tired", "noticed", "suspected", "sour", "rift", "closed"];
// the rolls of the layers (not the decisive moment)
const layerRolls = (b: any) => Object.entries(b.manifest.actions).filter(([id, a]: any) => a.mode === "roll" && a.block === "layer").map(([id, a]: any) => ({ id, a }));
const real = (eff: any) => REAL.some((k) => (eff?.[k] || 0) < 0);
const penalty = (eff: any) => (eff?.set || []).some((f: string) => PEN.includes(f));

describe("a failed roll costs something real", () => {
  test("every layer roll's miss takes a real loss or, with no room left, a penalty; most take a real loss", () => {
    let rolls = 0, lost = 0;
    for (const name of BUILT) {
      const b = build(designs[name], name);
      expect(b.errors).toBeUndefined();
      for (const { a } of layerRolls(b)) {
        rolls += 1;
        const miss = a.out?.miss;
        expect(real(miss) || penalty(miss)).toBe(true);
        if (real(miss)) lost += 1;
      }
    }
    expect(rolls).toBeGreaterThan(20);
    // before this change only the options with a real stake lost anything (about a third of these designs' options)
    expect(lost / rolls).toBeGreaterThan(0.7);
  });
  test("a time stake's miss is no longer only time", () => {
    const d = designs["v4flash-0"]; // eight of its nine options put only time at stake
    const b = build(d, "v4flash-0");
    const misses = layerRolls(b).map(({ a }) => a.out?.miss);
    expect(misses.filter(real).length).toBeGreaterThanOrEqual(3);
  });
  test("a no-but always leaves a penalty for the decisive roll", () => {
    for (const name of BUILT) for (const { a } of layerRolls(build(designs[name], name))) expect(penalty(a.out?.nobut)).toBe(true);
  });
  test("the decisive roll reads those penalties", () => {
    const b = build(designs["gemma-1"], "gemma-1");
    const fin = Object.values(b.manifest.actions).find((a: any) => a.kind.startsWith("risk")) as any;
    expect(Object.keys(fin.bonus).some((f) => PEN.includes(f))).toBe(true);
  });
  test("the losses stay within the size's limits: every quest still passes the check, the same design and key give the same quest", () => {
    for (const name of BUILT) {
      const b = build(designs[name], name);
      const { lang, ...rest } = b.quest;
      expect(Q.checkQuest(rest, b.manifest, entry).ok).toBe(true);
      expect(JSON.stringify(build(designs[name], name).manifest)).toBe(JSON.stringify(b.manifest));
    }
  });
  test("played through with many dice, misses cost health, coins or trust, not only time", () => {
    let hurt = 0;
    for (let k = 0; k < 30; k++) {
      const e = L.questEntry(w.state, `q${k}`, null, {});
      const b: any = Q.layeredQuest(designs["v4flash-0"], e, { size: "adventure", key: "v4flash-0" });
      let run: any = Q.newRun(b.quest, b.manifest, e);
      let steps = 0;
      while (!run.done && steps++ < 20) {
        const all = Q.choicesAt(run, b.quest, b.manifest).filter((x: any) => !x.locked && !b.manifest.actions[x.action]?.optOut);
        const c = all.find((x: any) => x.mode === "roll") || all[0];
        if (!c) break;
        const r: any = Q.stepRun(run, b.quest, b.manifest, { action: c.action, rev: run.rev });
        if (r.error) break;
        run = r.run;
      }
      if (run.st.hurt > 0 || run.st.loss > 0 || run.st.giverDown > 0 || run.st.mateHurt > 0) hurt += 1;
    }
    expect(hurt).toBeGreaterThan(10);
  });
  test("the design prompt asks for real stakes and its example is not a time stake", () => {
    const text = readFileSync(`${import.meta.dir}/../plugins/voice/plugin.js`, "utf8");
    expect(text).toContain("time is the mildest");
    expect(text).not.toContain('"approach": "none", "stake": "time"');
  });
});
