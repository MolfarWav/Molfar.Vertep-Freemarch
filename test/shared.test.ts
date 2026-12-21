// src/shared/* are byte copies of the plugins (the app's build cannot see plugins/). A stale copy means the page
// would run other rules than the saves and the tests: run `bun run sync`.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { COPIES } from "../scripts/sync-shared";

for (const [from, to] of COPIES) {
  test(`${to} is a copy of ${from}`, () => {
    expect(readFileSync(to, "utf8")).toBe(readFileSync(from, "utf8"));
  });
}
