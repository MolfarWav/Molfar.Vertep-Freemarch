// A refusal always has words. The families whose codes are listed here are checked against what the rules answer.
import { expect, test } from "bun:test";
import { refusal, setLangChoice } from "@/lib/i18n";
import { strings } from "@/lib/strings";
import { focusFor } from "@/lib/use-section-focus";

const KNOWN: Record<string, string[]> = {
  "heart.err": ["dead", "no_one", "minor", "already", "not_ready", "wait"],
  "guild.err": ["dead", "no such contract", "not_here", "done", "taken", "too_many", "not taken", "no_refusal", "bad choice", "debt_full"],
  "enc.err": ["no pause", "bad choice", "bad quest", "cannot_pay"],
  "hero.err": ["bad attr", "no points", "at max", "bad perk", "pair unavailable", "rank", "already chosen"],
  "rest.err": ["dead", "paused_by_event", "resting", "escorting", "not_here", "no_coins"],
};

test("every known refusal is worded in both languages", () => {
  const missing = Object.entries(KNOWN).flatMap(([kind, codes]) => codes.flatMap((c) => (["en", "uk"] as const).filter((l) => !(strings[l] as Record<string, string>)[`${kind}.${c}`]).map((l) => `${l} ${kind}.${c}`)));
  expect(missing).toEqual([]);
});
test("a code nobody has worded gets a plain line, not its key", () => {
  setLangChoice("en");
  expect(refusal("guild.err", "taken")).toBe("That job is already taken.");
  expect(refusal("guild.err", "something new")).toBe(strings.en["err.other"]);
  expect(refusal("guild.err", undefined)).toBe(strings.en["err.other"]);
});
test("where the focus goes when a section opens, turns or closes", () => {
  const book = (s: string) => ["log", "quests", "people"].includes(s);
  expect(focusFor("place", "hero", book)).toBe("panel");
  expect(focusFor("place", "log", book)).toBe("panel");
  expect(focusFor("log", "quests", book)).toBe("bookmark");
  expect(focusFor("log", "field", book)).toBe("panel");
  expect(focusFor("hero", "place", book)).toBe("back");
  expect(focusFor("place", "place", book)).toBe("keep");
});
