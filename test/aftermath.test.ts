// What a stop or a battle changed, as the screens say it (src/game/aftermath.ts, src/game/battle-end.ts).
import { expect, onTestFinished, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";
import { changesOf, fallenOf, snapParty } from "@/game/aftermath";
import { spellLine } from "@/game/battle";
import { tally } from "@/game/battle-end";
import { heroTodo } from "@/game/hero";
import { setLangChoice } from "@/lib/i18n";

const world = () => L.newWorld({ seed: "aftermath", lang: "en" }).state as any;
const name = (id: string) => `n:${id}`;

test("nothing changed: no chips; a changed party: one chip a thing, in reading order", () => {
  const st = world();
  const was = snapParty(st, name);
  expect(changesOf(was, snapParty(st, name))).toEqual([]);
  st.clock.t += 2 * 1440;
  st.party.hp -= 3;
  st.party.purse -= 10;
  st.party.xp += 5;
  const skill = Object.keys(st.party.sheet.skills)[0] || "blades";
  st.party.sheet.skills[skill] = { rank: 0, marks: (st.party.sheet.skills[skill]?.marks || 0) + 1 };
  expect(changesOf(was, snapParty(st, name)).map((c) => [c.k, c.n])).toEqual([["time", 2880], ["hp", -3], ["coins", -10], ["xp", 5], ["skills", 1]]);
});

test("a stop of a few minutes is not said as time", () => {
  const st = world();
  const was = snapParty(st, name);
  st.clock.t += 20;
  expect(changesOf(was, snapParty(st, name))).toEqual([]);
});

test("the fallen: the days count from the last party's start, and are left out when the log forgot it", () => {
  const st = world();
  expect(fallenOf(st)).toBeNull();
  st.dead = { t: 3 * 1440 + 10, by: "band", at: null };
  st.log = [];
  expect(fallenOf(st)).toEqual({ days: 4, by: "band", at: null });
  st.log = [{ k: "restart", t: 2 * 1440 }];
  expect(fallenOf(st)!.days).toBe(2);
  st.log = Array.from({ length: L.RULES.logMax }, (_, i) => ({ k: "hunt", t: i }));
  expect(fallenOf(st)!.days).toBeNull();
});

test("the end of a battle names each of ours and counts every enemy once", () => {
  const b: any = B.createBattle({ seed: "s", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, companions: [{ who: "c1", name: "A", type: "arch" }] }, deploy: false });
  const foes = b.units.filter((u: any) => u.side === "them");
  foes[0].gone = "fell";
  if (foes[1]) foes[1].gone = "fled";
  b.units.find((u: any) => u.who === "c1").gone = "fell";
  const { ours, theirs } = tally(b, (u) => u.name || u.type);
  expect(ours).toHaveLength(b.units.filter((u: any) => u.side === "us").length);
  expect(ours.find((o) => o.name === "A")!.end).toBe("fell");
  for (const row of theirs) expect(row.fell + row.fled + row.left).toBe(row.n);
  expect(theirs.reduce((s, r) => s + r.n, 0)).toBe(foes.reduce((s: number, u: any) => s + u.max, 0));
});

test("a skill's line in the book has no multiplier and no torn punctuation, in either language", () => {
  for (const lang of ["uk", "en"] as const) {
    setLangChoice(lang);
    onTestFinished(() => setLangChoice("auto"));
    for (const p of L.PERKS.filter((x: any) => x.kind === "active")) {
      const line = spellLine(p.id);
      expect(line).not.toMatch(/×\d|:,|,,| ,|[:,;]$/);
      expect(line.length).toBeGreaterThan(5);
    }
  }
});

test("the dock's count is the points to spend and the perks to choose", () => {
  const st = world();
  const base = heroTodo(st);
  st.party.sheet.free = (st.party.sheet.free || 0) + 2;
  expect(heroTodo(st)).toBe(base + 2);
});
