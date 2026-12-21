// A person of the party stands as a figurine of their own sex, the same in every fight: the sex table of
// the atlas (scripts/figure-sex.py), the pick inside a pool, and the sex that travels from the world into the battle.
import { describe, expect, test } from "bun:test";
import figures from "../src/ui/art/battle-figures.json";
import sexes from "../src/ui/art/battle-figure-sex.json";
import { figurineIndex } from "../src/ui/battle/art";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

const pools = figures.figures as Record<string, unknown[]>;
const all = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("the sex table of the party figurines", () => {
  test("one letter for each figurine of every party pool, and both sexes in the pools the party draws from", () => {
    for (const [pool, marks] of Object.entries(sexes)) {
      expect(marks).toHaveLength(pools[pool].length);
      expect(marks).toMatch(/^[fm?]+$/);
    }
    for (const pool of ["us-hero", "us-line", "us-arch", "us-mage", "us-skirm"]) {
      expect(sexes[pool as keyof typeof sexes]).toContain("f");
    }
    for (const pool of ["us-hero", "us-arch", "us-mage", "us-skirm"]) expect(sexes[pool as keyof typeof sexes]).toContain("m");
  });
  test("a woman gets only women, a man only men, whatever the pick number is", () => {
    const marks = sexes["us-arch"];
    for (let v = 0; v < 997; v += 7) {
      expect(marks[figurineIndex("us-arch", all(marks.length), v, "f")]).toBe("f");
      expect(marks[figurineIndex("us-arch", all(marks.length), v, "m")]).toBe("m");
    }
  });
  test("no sex: any figurine, as before; a pool with none of the sex falls back on the unknown, then on all", () => {
    expect(figurineIndex("us-arch", all(11), 13)).toBe(13 % 11);
    expect(sexes["us-line"][figurineIndex("us-line", all(8), 5, "m")]).toBe("m");
    // the figurines the image lacks are left out: only 0, 1 and 3 remain, and all three are unknown in us-arch
    expect([0, 1, 3]).toContain(figurineIndex("us-arch", [0, 1, 3], 4, "f"));
    expect(figurineIndex("no-such-pool", [2, 5], 3, "f")).toBe(5);
  });
});

describe("the sex goes from the world into the battle", () => {
  test("a companion's saved sex is in the party's companions and on the battle's unit", () => {
    const st = L.newWorld({ seed: "figure-sex", lang: "en" }).state;
    const mates = L.companionsOf(st) as any[];
    expect(mates.length).toBeGreaterThan(0);
    for (const m of mates) expect(m.sex).toBe(L.personById(st, m.id).sex);
    const b = B.createBattle({ seed: `${st.seed}|battle|1`, party: L.partyOf(st), foe: { kind: "beasts", strength: 1, count: 1 } });
    for (const m of mates) expect(b.units.find((u: any) => u.who === m.who).sex).toBe(m.sex);
  });
});
