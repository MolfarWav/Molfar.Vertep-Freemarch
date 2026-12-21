// The two string sets stay equal and every key the screens ask for exists (a missing key would show as raw text).
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { strings } from "../src/lib/strings";

const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []));

describe("strings", () => {
  test("en and uk have the same keys", () => {
    expect(Object.keys(strings.uk).sort()).toEqual(Object.keys(strings.en).sort());
  });
  test("no empty strings, and uk placeholders match en", () => {
    for (const k of Object.keys(strings.en)) {
      expect(strings.en[k].length).toBeGreaterThan(0);
      expect(strings.uk[k].length).toBeGreaterThan(0);
      const ph = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join(",");
      expect(ph(strings.uk[k])).toBe(ph(strings.en[k]));
    }
  });
  test("every literal t(\"key\") in src exists", () => {
    const missing: string[] = [];
    for (const f of walk("src")) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(/\bt\("([a-zA-Z0-9_.]+)"/g)) if (!(m[1] in strings.en)) missing.push(`${f}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });
  test("the dynamic error keys exist for every error the plugin can return", () => {
    const src = readFileSync("plugins/land/plugin.js", "utf8");
    for (const k of ["not_here", "taken", "too_many", "no such contract", "not taken"]) expect(src.includes(`"${k}"`)).toBe(true);
    for (const k of ["not_here", "taken", "too_many", "no such contract", "not taken"]) expect(strings.en[`guild.err.${k}`]).toBeDefined();
    for (const k of ["cannot_pay", "no pause", "bad choice"]) expect(strings.en[`enc.err.${k}`]).toBeDefined();
  });
});
