import { expect, test } from "bun:test";
import { looseJson } from "../plugins/voice/plugin.js";

test("repairs a stray quote before a closer without losing the talk", () => {
  expect(looseJson('{"reply":"News from the road.","options":["Tell me more""],"other":1}'))
    .toEqual({ reply: "News from the road.", options: ["Tell me more"], other: 1 });
  expect(looseJson('{"reply":"News.","options":[]"}'))
    .toEqual({ reply: "News.", options: [] });
});

test("keeps valid escaped quotes and preserves the existing truncated-answer fallback", () => {
  expect(looseJson('{"reply":"He said \\\"go\\\".","options":["Yes"]}'))
    .toEqual({ reply: 'He said "go".', options: ["Yes"] });
  expect(looseJson('{"reply":"News.","options":["Yes"]'))
    .toEqual({ reply: "News.", options: ["Yes"] });
  expect(looseJson('not JSON')).toBeNull();
});
