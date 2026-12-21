import { describe, expect, test } from "bun:test";
import { CATS, byDay, countCats, filterLog, lookOf, squash } from "../src/lib/journal";
import * as L from "../plugins/land/plugin.js";

describe("the Journal's events", () => {
  test("every kind the land plugin can write has an icon and a filter", () => {
    const w = L.newWorld({ seed: "journal-1", lang: "en" });
    // the kinds the English lines know: the table must cover them all, or a new kind would silently land in "other"
    const src = Bun.file(new URL("../plugins/land/plugin.js", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
    return src.text().then((text) => {
      const i = text.indexOf("    folkhelped: (s, e)");
      const from = text.lastIndexOf("\n  en: {", i);
      const to = text.indexOf("\n  uk: {", i);
      const kinds = [...text.slice(from, to).matchAll(/^ {4}(\w+): \(/gm)].map((m) => m[1]);
      expect(kinds.length).toBeGreaterThan(40);
      expect(kinds.filter((k) => lookOf(k).cat === "other")).toEqual([]);
      expect(w.state.log).toBeDefined();
    });
  });
  test("an unknown kind is other, and has no filter", () => {
    expect(lookOf("nonsense")).toEqual({ cat: "other", icon: "quill", big: false });
    expect(countCats([{ k: "nonsense" }, { k: "fight" }, { k: "level" }])).toEqual({ travel: 0, fights: 1, jobs: 0, people: 0, growth: 1, goods: 0 });
  });
  test("filters: none on is all, several are either", () => {
    const log = [{ k: "arrive" }, { k: "fight" }, { k: "level" }, { k: "nonsense" }];
    expect(filterLog(log, new Set())).toHaveLength(4);
    expect(filterLog(log, new Set(["fights"] as const)).map((e) => e.k)).toEqual(["fight"]);
    expect(filterLog(log, new Set(["fights", "growth"] as const)).map((e) => e.k)).toEqual(["fight", "level"]);
    expect(CATS).toHaveLength(6);
  });
  test("days group a newest-first list", () => {
    const rows = [{ d: 3 }, { d: 3 }, { d: 2 }, { d: 1 }, { d: 1 }];
    expect(byDay(rows, (r) => r.d).map((g) => [g.day, g.items.length])).toEqual([[3, 2], [2, 1], [1, 2]]);
  });
  test("a line said again and again is glued into one run, only when the neighbours read the same", () => {
    const rows = [{ k: "raid", a: "x" }, { k: "raid", a: "x" }, { k: "raid", a: "x" }, { k: "raid", a: "y" }, { k: "fight", a: "y" }, { k: "raid", a: "x" }];
    const runs = squash(rows, (e) => `${e.k}:${e.a}`);
    expect(runs.map((r) => [r.line, r.n])).toEqual([["raid:x", 3], ["raid:y", 1], ["fight:y", 1], ["raid:x", 1]]);
    expect(runs[0].e).toBe(rows[0]); // the newest of a run stands for it
    expect(squash([], () => "")).toEqual([]);
  });
});
