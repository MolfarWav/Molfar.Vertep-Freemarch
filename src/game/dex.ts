// The admin screen's logic (src/ui/dex/DexAdmin.tsx): what an entry shows, how the player's pack changes.
// Pure, so it is tested without the page. The plugin cleans every entry again when the pack is written
// (`cleanDexPack`), so nothing here has to be trusted.
import * as L from "@/shared/land.js";

export type Entry = { id: string; kind: string; slot: string; by: string; name: { en?: string; uk?: string }; text?: Record<string, { en?: string; uk?: string }>; layer?: string; over?: boolean; [k: string]: any };
export type Pack = { v: number; id: string; name: Record<string, string>; entries: Entry[]; refused?: number };

// Fields every entry has, shown apart from its numbers (or not at all).
const OWN = new Set(["id", "kind", "slot", "by", "name", "text", "layer", "over"]);
// Fields the plugin works out itself; shown, never edited.
const DERIVED: Record<string, string[]> = { creature: ["hp", "atk"] };

/** An entry's name in a language, then in the other, then its slot. */
export const nameOf = (e: Entry | undefined, lang: "en" | "uk"): string => (e ? e.name[lang] || e.name[lang === "uk" ? "en" : "uk"] || e.slot : "");

/** One value as words: a reference becomes the name of the entry it names, lists and maps are joined. */
export function valueWords(v: any, byId: Map<string, Entry>, lang: "en" | "uk"): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return byId.has(v) ? nameOf(byId.get(v), lang) : v;
  if (typeof v === "boolean") return v ? "✓" : "✗";
  if (Array.isArray(v)) return v.length ? v.map((x) => valueWords(x, byId, lang)).join(", ") : "—";
  if (typeof v === "object") {
    const parts = Object.entries(v).map(([k, x]) => `${byId.has(k) ? nameOf(byId.get(k), lang) : k}: ${valueWords(x, byId, lang)}`);
    return parts.length ? parts.join("; ") : "—";
  }
  return String(v);
}

/** The lines of an entry's numbers and links, in the order the entry has them. */
export function fieldLines(e: Entry, byId: Map<string, Entry>, lang: "en" | "uk"): [string, string][] {
  return Object.entries(e).filter(([k]) => !OWN.has(k)).map(([k, v]) => [k, valueWords(v, byId, lang)]);
}

/** What the form edits as JSON: every field but the ones of every entry and the derived ones. */
export function numbersOf(e: Entry): Record<string, any> {
  const skip = new Set([...OWN, ...(DERIVED[e.kind] || [])]);
  return Object.fromEntries(Object.entries(e).filter(([k]) => !skip.has(k)));
}

/** An id for a new entry of the player's from an existing one: `player:<kind>.<slot>`, numbered until it is free. */
export function freshSlot(e: Entry, taken: Set<string>): string {
  const base = e.slot.replace(/[^a-z0-9_.-]/g, "").slice(0, 34) || e.kind;
  for (let n = 2; ; n++) if (!taken.has(`player:${e.kind}.${base}-${n}`)) return `${base}-${n}`;
}

/** The player's pack with one entry put in (replacing one of the same id) or taken out. */
export function withEntry(pack: Pack, e: Entry): Pack {
  const clean = { ...e };
  delete clean.layer;
  delete clean.over;
  const i = pack.entries.findIndex((x) => x.id === e.id);
  const entries = pack.entries.slice();
  if (i >= 0) entries[i] = clean;
  else entries.push(clean);
  return { ...pack, entries };
}
export const withoutEntry = (pack: Pack, id: string): Pack => ({ ...pack, entries: pack.entries.filter((x) => x.id !== id) });

/** A pack read from a file merged into the player's: its entries win by id. Null when the file is not a pack. */
export function importPack(pack: Pack, raw: unknown): Pack | null {
  const list = raw && typeof raw === "object" && Array.isArray((raw as any).entries) ? (raw as any).entries : null;
  if (!list) return null;
  return list.reduce((p: Pack, e: any) => (e && typeof e === "object" && typeof e.id === "string" ? withEntry(p, e) : p), pack);
}

/** The kinds in the plugin's order, with how many entries each has. */
export const kindsOf = (entries: Entry[]): [string, number][] => (L.DEX_KINDS as string[]).map((k) => [k, entries.filter((e) => e.kind === k).length] as [string, number]).filter(([, n]) => n > 0);

/** The text parts an entry of a kind offers: creatures look, habits and weakness; every kind a line about it. */
export const textParts = (kind: string): string[] => (kind === "creature" ? ["about", "look", "habits", "weakness"] : ["about"]);
