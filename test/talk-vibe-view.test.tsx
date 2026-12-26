// The talk's vibe bar: eleven steps over the portrait, lit from the middle to the level, and a mark at the
// exact value. Rules are in test/talk-vibe.test.ts.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { strings } from "@/lib/strings";
import { VibeBar } from "@/ui/talk/VibeBar";

const count = (html: string, re: RegExp) => (html.match(re) || []).length;
const lit = (html: string) => count(html, /tk-vibe-step[^"]* on"/g);

describe("the vibe bar", () => {
  test("eleven steps; neutral lights none, the middle step is marked", () => {
    const html = renderToStaticMarkup(<VibeBar vibe={0} />);
    expect(count(html, /class="tk-vibe-step/g)).toBe(11);
    expect(count(html, /tk-vibe-step mid/g)).toBe(1);
    expect(lit(html)).toBe(0);
    expect(html).toContain('role="meter"');
    expect(html).toContain('aria-valuenow="0"');
    expect(html).toContain("v-neutral");
    expect(html).toContain("--tk-vibe-at:0.5");
  });
  test("the steps from the middle to the level take its word's colour, both ways", () => {
    const warm = renderToStaticMarkup(<VibeBar vibe={2.4} />);
    expect(lit(warm)).toBe(2);
    expect(warm).toContain("v-warm");
    expect(warm).toContain('aria-valuenow="2"');
    const cold = renderToStaticMarkup(<VibeBar vibe={-3.5} />);
    expect(lit(cold)).toBe(4);
    expect(cold).toContain("v-cold");
    expect(lit(renderToStaticMarkup(<VibeBar vibe={5} />))).toBe(5);
    expect(lit(renderToStaticMarkup(<VibeBar vibe={99} />))).toBe(5);
  });
  test("the mark moves by a fraction of a step; the word and both ends are written over it, no number is drawn", () => {
    const a = renderToStaticMarkup(<VibeBar vibe={0.3} />);
    const b = renderToStaticMarkup(<VibeBar vibe={0.7} />);
    const at = (h: string) => Number(/--tk-vibe-at:([\d.]+)/.exec(h)![1]);
    expect(at(b)).toBeGreaterThan(at(a));
    expect(at(renderToStaticMarkup(<VibeBar vibe={-5} />))).toBeCloseTo(0.5 / 11, 2);
    expect(at(renderToStaticMarkup(<VibeBar vibe={5} />))).toBeCloseTo(10.5 / 11, 2);
    const en = strings.en as Record<string, string>;
    expect(b).toContain(en["talk.vibe.warm"]);
    const seen = b.replace(/<[^>]*>/g, " ");
    expect(seen).toContain(en["talk.vibe.low"]);
    expect(seen).toContain(en["talk.vibe.high"]);
    expect(seen).not.toMatch(/\d/);
  });
});
