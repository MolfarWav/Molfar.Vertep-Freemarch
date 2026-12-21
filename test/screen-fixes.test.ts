// Fixes from the screenshots, 2026-12-12: a model's option that came as an object, a failed quest paying the
// full XP, and routine moves crowding the Journal.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

function paused(seed: string, size = "trifle") {
  const w = L.newWorld({ seed, lang: "en" });
  const st: any = w.state;
  const town = L.placeById(st, st.guild.place);
  st.party.at = [town.x, town.y];
  const t = st.clock.t;
  const id = `q${t}`;
  st.pause = { kind: "quest", t, id, frame: "gen", size, entry: L.questEntry(st, id) };
  return { st, grid: w.grid };
}

describe("talk options", () => {
  test("an option sent as an object gives its words, never [object Object]", () => {
    const out = V.cleanOptions([{ text: "Who is hiring?" }, { say: "Any work?" }, { a: 1, b: "Tell me more" }, { n: 3 }, "Plain line"]);
    expect(out).toEqual(["Who is hiring?", "Any work?", "Tell me more"]);
    expect(out.join(" ")).not.toContain("object");
  });
  test("plain strings behave as before", () => {
    expect(V.cleanOptions(['"Hello there"', "hello there", "Other"])).toEqual(["Hello there", "Other"]);
  });
});

describe("quest XP follows the ending", () => {
  const xp = (finish: string | undefined, optOut = false) => {
    const { st, grid } = paused(`xp-${finish}-${optOut}`);
    return (L.settleQuest(st, grid, { coins: 0, hp: 0, xp: 0, minutes: 10 }, { optOut, finish }) as any).result;
  };
  test("a plain failure pays a third of the usual, other endings pay all of it", () => {
    const full = L.questXp("trifle");
    expect(xp("dealt").xp).toBe(full);
    expect(xp("paid").xp).toBe(full);
    for (const f of L.QUEST_FAILED) {
      const r = xp(f);
      expect(r.xp).toBe(Math.round(full * L.RULES.questFailShare));
      expect(r.xp).toBeLessThan(full);
      expect(r.failed).toBe(true);
    }
  });
  test("walking away still pays nothing and is not a failure", () => {
    const r = xp("failed", true);
    expect(r.xp).toBe(0);
    expect(r.failed).toBe(false);
  });
});

describe("the Journal's log", () => {
  test("gear and dungeon routine stay out of it; they still come back as events", () => {
    const { state } = L.newWorld({ seed: "quiet-log" });
    const st: any = state;
    const before = st.log.length;
    const item = st.party.kit.worn.weapon;
    const out: any = L.unequipSlot(st, "weapon");
    expect(out.ok).toBe(true);
    expect(out.events[0].k).toBe("unequip");
    expect(st.log.length).toBe(before);
    expect(item).toBeTruthy();
  });
  test("an event of another kind is still logged", () => {
    expect(L.QUIET_KINDS).not.toContain("questdone");
    expect(L.QUIET_KINDS).not.toContain("level");
  });
});
