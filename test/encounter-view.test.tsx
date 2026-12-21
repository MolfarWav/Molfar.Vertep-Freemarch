// The encounter window must still draw once land has settled the pause (`st.pause` is null by then). It used to read
// `st.pause.count` for the outcome screen and take the whole page down.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as L from "../plugins/land/plugin.js";
import { game } from "@/game/store";
import { Encounter } from "@/ui/Encounter";

describe("the outcome screen", () => {
  const { state, grid } = L.newWorld({ seed: "encounter-view" });
  for (const kind of ["quest", "beasts", "robbers", "traveller"]) {
    test(`draws after a settled ${kind} pause`, () => {
      const g = game();
      g.st = state;
      g.grid = grid;
      g.st.pause = null;
      g.encounter = { kind, t: 40, phase: "outcome", text: "", line: "", toEnd: false, outcome: { title: "It is over", lines: ["A line."] } };
      const html = renderToStaticMarkup(<Encounter />);
      expect(html).toContain("It is over");
      expect(html).toContain('aria-label="It is over"');
      g.encounter = null;
    });
  }
});
