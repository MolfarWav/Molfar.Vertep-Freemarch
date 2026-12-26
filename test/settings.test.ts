// The settings window's one choice over the two dials that cost (src/ui/settings/tune.ts): it starts at what the game
// starts with, touches nothing else, and says so when the dials were set one by one.
import { expect, test } from "bun:test";
import { RICH, richOf, withRich } from "@/ui/settings/tune";
import type { ModelTune } from "@/lib/models";

const start: ModelTune = { think: "off", room: 1, context: 1, keep: 0 };

test("the first choice is what the game starts with", () => {
  expect(richOf(start)).toBe(RICH[0]);
  expect(withRich(start, RICH[0])).toEqual(start);
});

test("each choice reads back as itself and leaves thinking and the chronicle alone", () => {
  const own: ModelTune = { ...start, think: "low", keep: 2 };
  for (const r of RICH) {
    expect(richOf(withRich(own, r))).toBe(r);
    expect(withRich(own, r)).toMatchObject({ think: "low", keep: 2 });
  }
});

test("dials set one by one are nobody's choice", () => {
  expect(richOf({ ...start, room: 4 })).toBeNull();
});
