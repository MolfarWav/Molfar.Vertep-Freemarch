// A "no, but" or a miss always takes something the player can see, and each choice shows
// beforehand what going badly would take.
import { describe, expect, test } from "bun:test";
import * as Q from "../plugins/quest/plugin.js";

const entry = (n: number) => ({ id: `q${n}`, seed: `s${n}`, lang: "en", purse: 60, reserve: 5, hp: 11, hpMax: 11, M: 40, xpRef: 40, caps: [], skills: {} });
const SHOWN = ["hp", "mateHp", "coins", "giver", "bond", "standing", "item"];

describe("what a bad roll takes", () => {
  test("every miss and no-but takes something, and it is what the choice showed", () => {
    let bad = 0;
    for (let n = 0; n < 200; n++) {
      const e = entry(n);
      const { manifest: m, quest: q } = Q.assembleQuest(e, { size: ["trifle", "adventure", "matter"][n % 3] });
      let r = Q.newRun(q, m, e);
      const pick = Q.rng(`st${n}`, "pick");
      while (!r.done) {
        const open = Q.choicesAt(r, q, m).filter((c: any) => !c.locked);
        const c: any = open[Math.floor(pick() * open.length)];
        const s: any = Q.stepRun(r, q, m, { action: c.action, rev: r.rev });
        const o = s.receipt.outcome;
        if (o === "miss" || o === "nobut") {
          bad++;
          expect(SHOWN.some((k) => s.receipt.got[k] < 0) || s.receipt.got.minutes > 0).toBe(true);
          const shown = c.stakes[o];
          expect(shown).toBeDefined();
          // the receipt's losses are part of what was shown (the ending's are counted into the shown ones)
          for (const [k, v] of Object.entries(s.receipt.loss)) if (k !== "minutes") expect(shown[k]).toBeGreaterThanOrEqual(v as number);
        }
        r = s.run;
      }
      expect(r.entry.hp + r.done.hp).toBeGreaterThanOrEqual(1);
      expect(r.done.coins + r.entry.purse).toBeGreaterThanOrEqual(0);
    }
    expect(bad).toBeGreaterThan(100);
  });
});
