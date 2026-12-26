// The one behaviour of every window over the game (src/lib/use-dialog.ts,  and).
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Glob } from "bun";
import { tabStop } from "@/lib/use-dialog";

test("Tab goes round inside a window", () => {
  expect(tabStop(3, 2, false)).toBe(0); // past the last stop: the first
  expect(tabStop(3, 0, true)).toBe(2); // back from the first: the last
  expect(tabStop(3, 1, false)).toBeNull(); // in the middle the browser moves on by itself
  expect(tabStop(3, 1, true)).toBeNull();
  expect(tabStop(3, -1, false)).toBe(0); // the focus is on the window itself, or outside it
  expect(tabStop(3, -1, true)).toBe(2);
  expect(tabStop(0, -1, false)).toBeNull(); // nothing to stop at
});

test("every modal window uses the shared behaviour", () => {
  // the failure notice stands in for a window that broke, so it leans on nothing
  const own = ["src/ui/WindowBoundary.tsx"];
  const bare = [...new Glob("src/ui/**/*.tsx").scanSync(".")].map((f) => f.replaceAll("\\", "/")).filter((f) => {
    const src = readFileSync(f, "utf8");
    return src.includes('aria-modal="true"') && !src.includes("useDialog(") && !own.includes(f);
  });
  expect(bare).toEqual([]);
});
