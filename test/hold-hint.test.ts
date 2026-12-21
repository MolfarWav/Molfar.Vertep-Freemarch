// A phone has no hover, so holding a finger on a battle chip or order reads its `title` in a bubble.
import { describe, expect, test } from "bun:test";
import { hintSpot, hintTarget } from "@/lib/use-hold-hint";

describe("hold-to-read hints", () => {
  test("the nearest element with a title inside the box is read; outside the box or an empty title is not", () => {
    // no DOM in the tests: elements stand in with `closest` and `getAttribute`, the box with `contains`
    const el = (title: string | null, parent: any = null): any => ({
      title,
      parent,
      getAttribute: (k: string) => (k === "title" ? title : null),
      closest(sel: string) {
        expect(sel).toBe("[title]");
        for (let at: any = this; at; at = at.parent) if (at.title !== null) return at;
        return null;
      },
    });
    const button = el("Guard: +2 defence");
    const label = el(null, button);
    const bare = el(null);
    const blank = el(" ");
    const outside = el("elsewhere");
    const box: any = { contains: (x: any) => [button, label, bare, blank].includes(x) };
    expect(hintTarget(label, box)?.getAttribute("title")).toBe("Guard: +2 defence");
    expect(hintTarget(bare, box)).toBeNull();
    expect(hintTarget(blank, box)).toBeNull();
    expect(hintTarget(outside, box)).toBeNull();
    expect(hintTarget(null, box)).toBeNull();
  });
  test("the bubble stands above the element's middle, kept inside a narrow screen", () => {
    expect(hintSpot({ left: 100, top: 300, width: 60 }, 390)).toEqual({ x: 130, y: 300 });
    expect(hintSpot({ left: 0, top: 300, width: 40 }, 390).x).toBe(90);
    expect(hintSpot({ left: 360, top: 10, width: 30 }, 390)).toEqual({ x: 300, y: 48 });
  });
});
