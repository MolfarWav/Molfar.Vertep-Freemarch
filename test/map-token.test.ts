// The flat map's tokens: every kind of people the rules put on the road has a painted picture, and no emoji is left on the map.
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { GLYPHS } from "../src/ui/MapToken";

describe("tokens of the flat map", () => {
  test("every kind has a picture with a place on its page", () => {
    for (const kind of ["caravan", "villagers", "pilgrim", "patrol", "company", "warband", "robbers", "beasts", "band", "road", "ford", "pass"]) {
      const g = GLYPHS[kind];
      expect({ kind, ok: !!g?.src && g.rect.length === 4 && g.rect.every((n) => Number.isFinite(n) && n >= 0) && g.rect[2] > 0 }).toEqual({ kind, ok: true });
    }
  });
  test("the map's screens draw no emoji", () => {
    for (const f of readdirSync("src/ui").filter((n) => /^Map.*\.tsx$/.test(n)))
      expect({ f, emoji: readFileSync(`src/ui/${f}`, "utf8").match(/[\u{1F300}-\u{1FAFF}\u2620\u2694\u26F0]/gu) }).toEqual({ f, emoji: null });
  });
});
