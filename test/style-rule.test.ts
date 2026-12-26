// The part of the design notes a machine can check: text comes in the five named sizes and corners in the few radii. The battle
// board has its own dense sizes, each multiplied by the player's choice; pictures made of letters and the phone's dock are
// named here.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Glob } from "bun";

const files = [...new Glob("src/**/*.css").scanSync(".")].map((f) => f.replaceAll("\\", "/"));
const lines = files.flatMap((f) => readFileSync(f, "utf8").split("\n").map((line, i) => ({ at: `${f}:${i + 1}`, f, line })));
// a sign on a button, and the six orders that share a phone's width
const SIGNS = /\.pv-head \.arrow|\.hbtn\.more|\.camera-controls button|\.phone \.sheet > \.acts:not/;
const LETTERS = /\.km-emoji|\.hs-initial|\.tk-mono|\.km-mid\.phone \.km-dock button|--fs-|\.ls-name/;

test("no text size in px outside the scale", () => {
  const bad = lines.filter(({ f, line }) => !f.endsWith("battle/battle.css") && !LETTERS.test(line) && /font(-size)?:[^;}]*\b[\d.]+px/.test(line.replace(/\/\*.*?\*\//g, "")));
  expect(bad.map((x) => x.at)).toEqual([]);
});

test("the battle's words follow the text size too", () => {
  const bad = lines.filter(({ f, line }) => f.endsWith("battle/battle.css") && !SIGNS.test(line) && /font(-size)?:[^;}]*\b[\d.]+px/.test(line.replace(/calc\([\d.]+px \* var\(--ts\)\)/g, "")));
  expect(bad.map((x) => x.at)).toEqual([]);
});

test("corners are 8, 12 or round; under 5 for thin bars", () => {
  const bad = lines.flatMap(({ at, line }) => [...line.matchAll(/border-radius:([^;}]*)/g)].flatMap(([, v]) => [...v.matchAll(/([\d.]+)px/g)].map((m) => Number(m[1])).filter((n) => !(n < 5 || n === 8 || n === 12 || n === 999 || n === 44)).map((n) => `${at} ${n}`)));
  expect(bad).toEqual([]);
});
