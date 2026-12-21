// The encyclopedia's admin screen, its logic (src/game/dex.ts): what an entry shows and how the player's
// pack changes. The page itself (src/ui/dex/DexAdmin.tsx) is not tested here.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { fieldLines, freshSlot, importPack, kindsOf, nameOf, numbersOf, withEntry, withoutEntry, type Entry, type Pack } from "../src/game/dex";

const core = L.dexCore() as { entries: Entry[] };
const byId = new Map(core.entries.map((e) => [e.id, e]));
const empty: Pack = { v: 1, id: "player", name: { en: "My entries" }, entries: [] };

describe("the admin screen's logic", () => {
  test("an entry's links read as names, and its numbers leave out what the plugin works out", () => {
    const wolf = byId.get("core:creature.wolf")!;
    expect(nameOf(wolf, "uk")).toBe("Вовк");
    const lines = Object.fromEntries(fieldLines(wolf, byId, "en"));
    expect(lines.family).toBe("Wolves");
    expect(lines.trophy).toBe("Hide, Fangs, claws and horns");
    expect(lines.id).toBeUndefined();
    const nums = numbersOf(wolf);
    expect(nums.hp).toBeUndefined();
    expect(nums.attrs).toEqual(wolf.attrs);
    expect(kindsOf(core.entries).map(([k]) => k)).toEqual(L.DEX_KINDS);
  });

  test("the player's pack takes entries in, out and from a file; a copy gets a free id", () => {
    const wolf = { ...byId.get("core:creature.wolf")!, layer: "core" };
    let p = withEntry(empty, wolf);
    expect(p.entries[0].layer).toBeUndefined();
    p = withEntry(p, { ...wolf, name: { en: "Grey wolf" } });
    expect(p.entries.length).toBe(1);
    expect(p.entries[0].name.en).toBe("Grey wolf");
    expect(withoutEntry(p, wolf.id).entries).toEqual([]);
    expect(importPack(p, { nope: 1 })).toBeNull();
    const merged = importPack(p, { entries: [{ id: "player:creature.troll", kind: "creature", slot: "troll" }, 7] })!;
    expect(merged.entries.map((e) => e.id)).toEqual([wolf.id, "player:creature.troll"]);
    expect(freshSlot(wolf, new Set(["player:creature.wolf-2"]))).toBe("wolf-3");
    // whatever the screen sends goes through the plugin's clean function
    const back = L.cleanDexPack(merged);
    expect(back.entries.length).toBe(2);
    expect(back.refused).toBe(0);
  });
});

test("every kind and text part has its words in both languages", async () => {
  const { strings } = await import("../src/lib/strings");
  for (const lang of ["en", "uk"] as const) {
    for (const k of L.DEX_KINDS) expect((strings as any)[lang][`dex.kind.${k}`]).toBeTruthy();
    for (const k of L.DEX_TEXT) expect((strings as any)[lang][`dex.text.${k}`]).toBeTruthy();
  }
});
