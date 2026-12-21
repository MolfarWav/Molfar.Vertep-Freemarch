import { describe, expect, test } from "bun:test";
import * as Q from "../plugins/quest/plugin.js";

// Quests assembled from blocks: every graph must pass the same check a model's graph gets, for every kind
// of party, and keep the rule that a bad roll never costs only time.

const SIZES = ["trifle", "adventure", "matter"] as const;
const entryFor = (n: number, more: Record<string, unknown> = {}) => {
  const base: any = { seed: `g${n}`, id: `q${n}`, lang: n % 2 ? "uk" : "en", purse: [0, 5, 20, 60, 300][n % 5], reserve: 5, hp: [1, 3, 10, 20][n % 4], hpMax: 20, M: 20 + (n % 7) * 5, xpRef: 30 };
  // every third party walks alone with no giver and an empty bag; the others have a companion, a giver and some skill
  if (n % 3) Object.assign(base, { mate: { who: "c1", hp: 1 + (n % 12), hpMax: 12 }, giver: "t3", bag: n % 3, skills: { stealth: n % 6, oratory: 2, haggling: 1 } });
  return { ...base, ...more };
};
const NON_TIME_LOSS = (eff: any) => !!eff && ["coins", "hp", "mateHp", "bond", "giver", "standing", "item"].some((k) => Math.round(Number(eff[k]) || 0) < 0);
const PENALTY = ["shaken", "tired", "noticed", "suspected", "sour", "rift", "closed"];

describe("assembled quests pass the check", () => {
  test("1000 seeds over three sizes, alone and with a companion, poor and rich, hurt and whole", () => {
    let worst = 0;
    for (let n = 0; n < 1000; n++) {
      const entry = entryFor(n);
      const size = SIZES[n % 3];
      const g = Q.assembleQuest(entry, { size });
      const r = Q.checkQuest(g.quest, g.manifest, entry);
      if (!r.ok) throw new Error(`seed ${n} ${size}: ${r.errors.join("; ")}`);
      worst = Math.max(worst, r.states);
    }
    expect(worst).toBeLessThan(Q.QUEST_RULES.walkMax);
  }, 120000);
  test("a size rolled from the road weights also passes", () => {
    for (let n = 0; n < 60; n++) {
      const entry = entryFor(n);
      const g = Q.assembleQuest(entry, { source: n % 2 ? "guild" : "road" });
      expect(SIZES).toContain(g.manifest.size);
      expect(Q.checkQuest(g.quest, g.manifest, entry).errors).toEqual([]);
    }
  });
});

describe("the rules", () => {
  test("a bad roll never costs only time; refusing and failing cost something; two currencies at least", () => {
    for (let n = 0; n < 400; n++) {
      const entry = entryFor(n);
      const { manifest: m, quest: q } = Q.assembleQuest(entry, { size: SIZES[n % 3] });
      const endings = m.endings as Record<string, any>;
      const choiceOf = (id: string) => q.scenes.flatMap((s: any) => s.choices).find((c: any) => c.action === id);
      for (const [id, act] of Object.entries(m.actions) as [string, any][]) {
        if (act.mode !== "roll") continue;
        const miss = act.out?.miss;
        const to = choiceOf(id).next.miss;
        const ok = NON_TIME_LOSS(miss) || (miss?.set || []).some((f: string) => PENALTY.includes(f)) || (endings[to] && NON_TIME_LOSS(endings[to].effects));
        if (!ok) throw new Error(`seed ${n}: ${id} misses for time only`);
      }
      expect(NON_TIME_LOSS(endings.refused.effects)).toBe(true);
      expect(NON_TIME_LOSS(endings.fail.effects)).toBe(true);
      const touched = new Set<string>();
      const note = (eff: any) => {
        for (const k of ["coins", "hp", "mateHp", "bond", "giver", "standing", "item", "xp"]) if (Math.round(Number(eff?.[k]) || 0) !== 0) touched.add(k);
      };
      for (const act of Object.values(m.actions) as any[]) {
        if (act.cost?.coins) touched.add("coins");
        for (const o of Object.values(act.out || {})) note(o);
      }
      for (const slot of Object.values(endings)) note(slot.effects);
      expect(touched.size).toBeGreaterThanOrEqual(2);
    }
  });
  test("judgements affect the parties to the dispute, even without a recorded asker", () => {
    for (const giver of ["t3", null]) {
      let judgements = 0;
      let offendedAskers = 0;
      for (let n = 0; n < 40; n++) {
        const entry = entryFor(n, { giver, place: "p1", mate: { who: "c1", hp: 8, hpMax: 12 } });
        const { manifest } = Q.assembleQuest(entry, { size: "adventure" });
        for (const act of Object.values(manifest.actions)) {
          if (act.block !== "judge") continue;
          judgements++;
          const effects = act.kind === "reconcile" ? act.out?.miss : act.out?.done;
          const allowed = act.kind === "reconcile" ? ["giver", "standing", "set"] : ["giver", "standing"];
          expect(Object.keys(effects || {}).every((key) => allowed.includes(key))).toBe(true);
          if (!giver) expect(effects?.giver).toBeUndefined();
          if (act.kind === "side_one") {
            expect(effects?.giver ?? 0).toBeGreaterThanOrEqual(0);
            expect(effects?.standing ?? 0).toBeLessThanOrEqual(0);
          } else if (act.kind === "side_other") {
            if ((effects?.giver ?? 0) < 0) offendedAskers++;
            expect(effects?.giver ?? 0).toBeLessThanOrEqual(0);
            expect(effects?.standing ?? 0).toBeGreaterThanOrEqual(0);
          } else {
            expect(effects?.set).toContain("sour");
          }
        }
      }
      expect(judgements).toBeGreaterThan(0);
      if (giver) expect(offendedAskers).toBeGreaterThan(0);
    }
  });
  test("decisions on a route stay within 3 to 12 over the sizes", () => {
    expect(Q.QUEST_RULES.sizes.trifle.decisions).toEqual([3, 5]);
    expect(Q.QUEST_RULES.sizes.adventure.decisions).toEqual([5, 8]);
    expect(Q.QUEST_RULES.sizes.matter.decisions).toEqual([8, 12]);
  });
});

describe("the shape of what is assembled", () => {
  test("the same entry and key give the same quest; another key gives another", () => {
    const a = Q.assembleQuest(entryFor(7), { size: "adventure" });
    expect(Q.assembleQuest(entryFor(7), { size: "adventure" })).toEqual(a);
    const b = Q.assembleQuest(entryFor(7), { size: "adventure", key: "other" });
    expect(b.brief.outline).not.toEqual(a.brief.outline);
  });
  test("both languages get the same graph, and every plain text fits", () => {
    for (let n = 0; n < 100; n++) {
      const en = Q.assembleQuest(entryFor(n, { lang: "en" }), { size: SIZES[n % 3] });
      const uk = Q.assembleQuest(entryFor(n, { lang: "uk" }), { size: SIZES[n % 3] });
      const strip = (q: any) => q.scenes.map((s: any) => [s.id, s.choices.map((c: any) => [c.action, c.next])]);
      expect(strip(uk.quest)).toEqual(strip(en.quest));
      for (const q of [en.quest, uk.quest]) {
        for (const s of q.scenes) {
          expect(s.text.length).toBeLessThanOrEqual(Q.QUEST_RULES.textMax);
          for (const c of s.choices) expect(c.label.length).toBeLessThanOrEqual(Q.QUEST_RULES.labelMax);
        }
      }
    }
  });
  test("all sixteen blocks, every modifier, forks and pockets turn up; companion blocks only with a companion", () => {
    const blocks = new Set<string>();
    const mods = new Set<string>();
    let forks = 0;
    let pockets = 0;
    for (let n = 0; n < 600; n++) {
      const entry = entryFor(n);
      const { brief } = Q.assembleQuest(entry, { size: SIZES[n % 3] });
      for (const s of brief.scenes) blocks.add(s.block);
      for (const m of brief.outline.mods) mods.add(m);
      forks += brief.outline.levels.filter((lv: string[]) => lv.length > 1).length;
      pockets += brief.outline.pockets.length;
      if (!entry.mate) expect(brief.scenes.some((s: any) => s.block === "mate_word" || s.block === "split")).toBe(false);
    }
    expect([...blocks].sort()).toEqual(Object.keys(Q.BLOCKS).sort());
    expect(Object.keys(Q.BLOCKS)).toHaveLength(16);
    expect([...mods].sort()).toEqual([...Q.MODS].sort());
    expect(forks).toBeGreaterThan(100);
    expect(pockets).toBeGreaterThan(100);
  });
  test("a choice that needs a flag comes only after a level that can set it", () => {
    for (let n = 0; n < 300; n++) {
      const { manifest: m, quest: q } = Q.assembleQuest(entryFor(n), { size: SIZES[n % 3] });
      const settable = new Set<string>();
      for (const s of q.scenes) {
        for (const c of s.choices) {
          const need = m.actions[c.action].needs;
          if (need?.any) expect(need.any.some((f: string) => settable.has(f))).toBe(true);
        }
        // scenes are listed level by level, so what this scene sets is known to every later one
        for (const c of s.choices) for (const o of Object.values(m.actions[c.action].out || {}) as any[]) for (const f of o.set || []) settable.add(f);
      }
    }
  });
  test("quests differ: few seeds share a spine", () => {
    const spines = new Set<string>();
    for (let n = 0; n < 300; n++) spines.add(JSON.stringify(Q.assembleQuest(entryFor(n), { size: "adventure" }).brief.outline.levels));
    expect(spines.size).toBeGreaterThan(270);
  });
  test("a clock makes the decisive roll need time left, and leaves a late try", () => {
    let seen = 0;
    for (let n = 0; n < 300 && seen < 5; n++) {
      const { manifest: m } = Q.assembleQuest(entryFor(n), { size: "matter" });
      if (m.clock == null) continue;
      seen++;
      const acts = Object.values(m.actions) as any[];
      const main = acts.find((a) => a.kind === "decisive");
      const late = acts.find((a) => a.kind === "late_try");
      expect(main.needs).toEqual({ clockMax: m.clock });
      expect(late.needs).toEqual({ clockMin: m.clock + 1 });
      expect(["survival", "tactics", "oratory"]).toContain(late.skill);
      expect(late.skill).not.toBe(main.skill);
      expect(late.mod).toBe(-1);
      expect(m.mods).toContain("clock");
    }
    expect(seen).toBe(5);
  });
  test("the brief names each node's block, facts and choices for the model", () => {
    const { brief, quest } = Q.assembleQuest(entryFor(4), { size: "adventure" });
    expect(brief.scenes.map((s: any) => s.id)).toEqual(quest.scenes.map((s: any) => s.id));
    for (const s of brief.scenes) {
      expect(s.facts.length).toBeGreaterThan(10);
      for (const c of s.choices) expect(typeof c.intent === "string" && c.intent.length > 3).toBe(true);
    }
    expect(brief.endings.map((e: any) => e.cls)).toContain("win");
  });
});

describe("playing an assembled quest", () => {
  test("random play always ends within every limit, and names the skills it rolled", () => {
    for (let n = 0; n < 300; n++) {
      const entry = entryFor(n);
      const size = SIZES[n % 3];
      const { manifest: m, quest: q } = Q.assembleQuest(entry, { size });
      let r = Q.newRun(q, m, entry);
      const pick = Q.rng(`gp${n}`, "pick");
      while (!r.done) {
        const open = Q.choicesAt(r, q, m).filter((c: any) => !c.locked);
        expect(open.length).toBeGreaterThanOrEqual(2);
        const c = open[Math.floor(pick() * open.length)];
        const s = Q.stepRun(r, q, m, { action: c.action, rev: r.rev });
        expect(s.error).toBeUndefined();
        if (s.receipt.mode === "roll" && m.actions[c.action].skill) expect(s.receipt.skill).toBe(m.actions[c.action].skill);
        r = s.run;
      }
      const caps = Q.capsFor(size, entry);
      const d = r.done;
      expect(d.gain).toBeLessThanOrEqual(caps.gain);
      // a failed or half-failed roll may add its small price over the size's limit
      const failed = r.log.filter((x: any) => x.outcome === "miss" || x.outcome === "nobut").length;
      expect(d.loss).toBeLessThanOrEqual(caps.loss + failed * Math.max(1, Math.round(caps.loss / 3)));
      expect(d.xp).toBeLessThanOrEqual(caps.xp);
      expect(r.entry.hp + d.hp).toBeGreaterThanOrEqual(1);
      expect(d.coins + r.entry.purse).toBeGreaterThanOrEqual(0);
      expect(Math.abs(d.bond)).toBeLessThanOrEqual(caps.bond);
      expect(Math.abs(d.giver)).toBeLessThanOrEqual(caps.giver);
      expect(Math.abs(d.standing)).toBeLessThanOrEqual(caps.standing);
      expect(d.items.in).toBeLessThanOrEqual(caps.itemIn);
      expect(d.items.out).toBeLessThanOrEqual(caps.itemOut);
      if (r.entry.mate) expect(r.entry.mate.hp + d.mateHp).toBeGreaterThanOrEqual(1);
      const decisions = r.log.length;
      expect(decisions === 1 || (decisions >= caps.decisions[0] && decisions <= caps.decisions[1])).toBe(true);
      for (const k of d.marks) expect(typeof k).toBe("string");
    }
  });
  test("a skill rank raises the roll modifier; night helps stealth and hinders scouting", () => {
    expect([0, 1, 2, 3, 4, 5].map((n) => Q.skillMod(n))).toEqual([0, 1, 1, 2, 2, 3]);
    let seen = 0;
    for (let n = 0; n < 300 && seen < 3; n++) {
      const { manifest: m } = Q.assembleQuest(entryFor(n), { size: "matter" });
      if (!m.mods.includes("night")) continue;
      seen++;
      for (const a of Object.values(m.actions) as any[]) {
        if (a.skill === "stealth") expect(a.mod).toBe(1);
        if (a.skill === "scouting") expect(a.mod).toBe(-1);
      }
    }
    expect(seen).toBe(3);
  });
});
