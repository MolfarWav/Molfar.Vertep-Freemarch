// A notice of what came, went and was earned draws every kind of row (src/ui/Barks.tsx); the rules are in test/haul.test.ts.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as L from "../plugins/land/plugin.js";
import { strings } from "@/lib/strings";
import type { HaulPop } from "@/game/haul";
import { HaulNote } from "@/ui/Barks";

describe("the notice card", () => {
  const en = strings.en as Record<string, string>;
  test("coins with their reason, things, XP and growth, each in its row, the rest counted", () => {
    const pop: HaulPop = {
      id: 1, shown: 0, until: 5000, more: 2,
      rows: [
        { kind: "coin", sign: 1, n: 30, why: "sale" },
        { kind: "coin", sign: -1, n: 12, why: "shop" },
        { kind: "item", sign: 1, n: 2, item: { id: "h1", base: "hide", q: 1, known: true } },
        { kind: "xp", n: 40 },
        { kind: "level", who: "c1", name: "Ostap", level: 3, points: 2 },
        { kind: "perk", who: "hero", skill: "blades", rank: 2 },
      ],
    };
    const html = renderToStaticMarkup(<HaulNote pop={pop} />);
    expect(html).toContain("+30");
    expect(html).toContain("−12");
    expect(html).toContain(en["haul.in.sale"]);
    expect(html).toContain(en["haul.out.shop"]);
    expect(html).toContain(L.itemTitle("hide", 1, "en"));
    expect(html).toContain("+40");
    expect(html).toContain("Ostap: ");
    expect(html).toContain("Level 3");
    expect(html).toContain("2 free points");
    expect(html).toContain("A perk to choose: Swords 2");
    expect(html).toContain("and 2 more");
    expect((html.match(/km-haul-row/g) || []).length).toBe(6);
  });
});
