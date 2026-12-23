// The stock of quests written in advance: one JSON file per quest in `stock/`, in the shape of a layered
// quest's design (the design notes), with every text in English and in Ukrainian. The quest plugin builds, checks and
// runs one exactly like a design a model made; this module only turns it into the save's language and picks one.
// The page carries only the index (`stock.ts`: id, size, doors); the texts are in packs of ten (`packs/`), and the one with
// the quest an invitation may need is loaded ahead (`loadPick`), so the pick itself stays a plain synchronous call.
import * as Q from "@/shared/quest.js";
import { PACKS, STOCK } from "@/quests/stock";

export type Lang = "en" | "uk";
export type Door = "road" | "board";
export type Text = Record<Lang, string>;
export interface StockOption {
  label: Text;
  approach?: string;
  stake?: string;
  gives?: string;
  risks?: string;
  needs?: string;
  refuse?: true;
  good?: Text;
  bad?: Text;
}
export interface StockLayer { scene: Text; only_if?: string; otherwise?: true; options: StockOption[] }
export interface StockQuest {
  id: string;
  size: "trifle" | "adventure" | "matter";
  doors: Door[];
  title: Text;
  asker: Text;
  trouble: Text;
  truth: Text;
  layers: StockLayer[];
  final: { scene: Text; options: { label: Text; kind: string; approach?: string }[] };
  endings: Partial<Record<"win" | "part" | "fail" | "dark" | "refused", Text>>;
}

/** What the page knows of a quest before its pack is loaded. */
export interface StockEntry { id: string; size: StockQuest["size"]; doors: Door[]; pack: string }
export const stockQuests = (): StockEntry[] => STOCK as unknown as StockEntry[];
export const stockById = (id: unknown): StockEntry | null => stockQuests().find((q) => q.id === id) || null;

/** Runs a pack's script, which leaves its quests in `globalThis.freemarchStock`. A tests' page has another way to it. */
export const packs = {
  run: (url: string): Promise<unknown> => new Promise<void>((done, fail) => {
    const el = document.createElement("script");
    el.type = "module";
    el.crossOrigin = "anonymous";
    el.src = url;
    el.onload = () => (el.remove(), done());
    el.onerror = () => (el.remove(), fail(new Error("the pack did not come")));
    document.head.append(el);
  }),
};
const loaded = new Map<string, StockQuest>();
/** Drops what was loaded, as a page just opened has nothing (tests). */
export const forgetStock = (): void => loaded.clear();
/** The quest itself; null when its pack did not come (tried again the next time it is asked for). */
export async function loadStock(id: string): Promise<StockQuest | null> {
  const pack = stockById(id)?.pack;
  if (!pack) return null;
  if (!loaded.has(id)) {
    try {
      await packs.run(PACKS[pack]!);
      for (const q of (globalThis as any).freemarchStock?.[pack] || []) loaded.set(q.id, q);
    } catch {
      return null;
    }
  }
  return loaded.get(id) || null;
}

const isText = (v: any): v is Text => !!v && typeof v === "object" && typeof v.en === "string" && typeof v.uk === "string";
/** A stock value with every bilingual text put into one language. */
function inLang(v: any, lang: Lang): any {
  if (isText(v)) return v[lang];
  if (Array.isArray(v)) return v.map((x) => inLang(x, lang));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inLang(x, lang)]));
  return v;
}
/** The layered design of a stock quest, as a model's design call would return it. */
export function stockDesign(q: StockQuest, lang: Lang): any {
  const { title, trouble, layers, final, endings } = inLang(q, lang);
  return { title, premise: trouble, layers, final, endings };
}
/** The stranger and the trouble of a stock quest, as the premise step of a road quest gives them (land's
 *  `cleanRoadPremise`). A stock quest names nobody: the asker is their trade. */
export function stockPremise(q: StockQuest, lang: Lang): any {
  return { id: "road", title: q.title[lang], asker: { name: q.asker[lang], who: "" }, trouble: q.trouble[lang], truth: q.truth[lang], people: [], place: "" };
}

export interface PickOpts { key: string; door: Door; size: string; fixed?: boolean; fresh?: boolean; used?: string[] }
/** The quests the party may get, the one to try first in front. Each draws its own place from the seed, so what is
 *  filtered out, or added to the stock later, does not move the others. */
function inOrder(entry: any, opts: PickOpts): StockEntry[] {
  const used = opts.used || [];
  const rank = (q: StockEntry): number => {
    const at = used.lastIndexOf(q.id);
    // fresh ones of the size, fresh ones of another size, then the used ones from the oldest
    return at < 0 ? (q.size === opts.size ? -2 : -1) : at;
  };
  return stockQuests()
    .filter((q) => q.doors.includes(opts.door) && (!opts.fixed || q.size === opts.size) && (!opts.fresh || !used.includes(q.id)))
    .map((q) => ({ q, rank: rank(q), at: Q.rng(entry.seed, "stock", opts.key, q.id)() }))
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map((x) => x.q);
}
const playable = (q: StockQuest, entry: any, key: string): boolean =>
  !(Q.layeredQuest(stockDesign(q, entry.lang === "uk" ? "uk" : "en"), entry, { size: q.size, key }) as any).errors;

const LOAD_TRIES = 3; // packs that did not come before the page stops asking for this invitation
/** Loads what `pickStock` would pick with the same options. */
export async function loadPick(entry: any, opts: PickOpts): Promise<void> {
  let lost = 0;
  for (const { id } of inOrder(entry, opts)) {
    const q = await loadStock(id);
    if (q && playable(q, entry, opts.key)) return;
    if (!q && ++lost >= LOAD_TRIES) return;
  }
}
/**
 * Picks a stock quest that this party can play, among those already loaded (`loadPick`). `size`: the quest must be of it
 * (an invitation already accepted); without `fixed` it is only the size tried first. A quest already used in this world
 * comes back only when every other one that fits has been used, the longest unused first; with `fresh` it does not come
 * back at all. The same seed and key pick the same quest.
 */
export function pickStock(entry: any, opts: PickOpts): StockQuest | null {
  for (const { id } of inOrder(entry, opts)) {
    const q = loaded.get(id);
    if (q && playable(q, entry, opts.key)) return q;
  }
  return null;
}
