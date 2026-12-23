// The check of a stock quest (the design notes): the shape of its file, its texts in both languages, the closed lists
// of a layered design, and the quest plugin's own check of the quest it makes, for a rich, a poor, a hurt and an
// accompanied party. Used by the test and by `scripts/quest-stock.ts`; the page does not load it.
import * as Q from "../../plugins/quest/plugin.js";

// longest texts, in characters: what the invitation, the scene (with what came of the choice before it) and a button hold
export const TEXT_MAX = { title: 48, asker: 40, trouble: 240, truth: 240, label: 64, scene: 400, after: 180, end: 400 };
// a stranger has no trust to lose, a lone hero no companion, and the bag may be empty: no such stakes in advance
export const STOCK_STAKES = ["time", "coins", "wound", "standing", "item_gained", "clue"];
const GIVES = Q.GIVES.filter((f: string) => f !== "mate_way");
const SIZES = ["trifle", "adventure", "matter"];
const TOP = ["id", "size", "doors", "title", "asker", "trouble", "truth", "layers", "final", "endings"];

const inLang = (v: any, lang: string): any =>
  v && typeof v === "object" && typeof v.en === "string" && typeof v.uk === "string" ? v[lang]
    : Array.isArray(v) ? v.map((x) => inLang(x, lang))
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, inLang(x, lang)])) : v;

/** The parties a stock quest must work for: every one of them may meet it. */
export const PARTIES: Record<string, any> = {
  plain: { purse: 60, hp: 6, hpMax: 6, M: 20, xpRef: 30, bag: 2 },
  rich: { purse: 900, hp: 30, hpMax: 30, M: 200, xpRef: 120, bag: 12, mate: { who: "c1", hp: 80, hpMax: 100 }, skills: { oratory: 3, scouting: 2 } },
  poor: { purse: 0, hp: 6, hpMax: 6, M: 20, xpRef: 30, bag: 0 },
  hurt: { purse: 5, hp: 1, hpMax: 6, M: 20, xpRef: 30, bag: 0, mate: { who: "c1", hp: 1, hpMax: 100 } },
};

function textErrors(at: string, v: any, max: number): string[] {
  const out: string[] = [];
  if (!v || typeof v !== "object" || Object.keys(v).sort().join() !== "en,uk") return [`${at}: needs exactly "en" and "uk"`];
  for (const lang of ["en", "uk"]) {
    const s = v[lang];
    if (typeof s !== "string" || !s.trim()) out.push(`${at}.${lang}: empty`);
    else {
      if (Q.cleanText(s, max) !== s) out.push(`${at}.${lang}: ${s.length > max ? `${s.length} characters, at most ${max}` : "stray spaces or marks"}`);
      if (/[—–]/.test(s)) out.push(`${at}.${lang}: a long dash`);
      if (/\d/.test(s)) out.push(`${at}.${lang}: a number in figures`);
      if (lang === "en" && /[Ѐ-ӿ]/.test(s)) out.push(`${at}.en: Cyrillic letters`);
      if (lang === "uk" && /[A-Za-zыэъёЫЭЪЁ]/.test(s)) out.push(`${at}.uk: letters that Ukrainian has not`);
      if (lang === "uk" && /["“”]/.test(s)) out.push(`${at}.uk: quotes must be « »`);
      if (lang === "en" && /["«»]/.test(s)) out.push(`${at}.en: quotes must be “ ”`);
    }
  }
  return out;
}
const sets = (l: any): Set<string> => new Set((l.options || []).flatMap((o: any) => [o.gives, o.risks, o.stake === "clue" ? "clue" : null]).filter(Boolean));

/** What is wrong with one stock quest; empty when it can go into the game. `file`: its file's name without `.json`. */
export function checkStockQuest(q: any, file?: string): string[] {
  const err: string[] = [];
  if (!q || typeof q !== "object") return ["not an object"];
  for (const k of Object.keys(q)) if (!TOP.includes(k)) err.push(`unknown key "${k}"`);
  if (typeof q.id !== "string" || !/^[a-z][a-z0-9-]{2,39}$/.test(q.id)) err.push("id: 3 to 40 of a-z, 0-9 and -");
  if (file && q.id !== file) err.push(`id "${q.id}" is not the file's name`);
  if (!SIZES.includes(q.size)) err.push(`size: one of ${SIZES.join(", ")}`);
  if (!Array.isArray(q.doors) || !q.doors.length || q.doors.some((d: any) => d !== "road" && d !== "board")) err.push(`doors: "road", "board" or both`);
  for (const k of ["title", "asker", "trouble", "truth"] as const) err.push(...textErrors(k, q[k], TEXT_MAX[k]));
  if (!Array.isArray(q.layers) || !q.final || !Array.isArray(q.final.options) || !q.endings) return [...err, "layers, final and endings are needed"];
  const earned = new Set<string>();
  let longest = 0; // the longest line that may stand before the next scene
  let before = 0;
  q.layers.forEach((l: any, i: number) => {
    const at = `layer ${i + 1}`;
    const prev = q.layers[i - 1];
    for (const k of Object.keys(l)) if (!["scene", "only_if", "otherwise", "options"].includes(k)) err.push(`${at}: unknown key "${k}"`);
    err.push(...textErrors(`${at} scene`, l.scene, TEXT_MAX.scene));
    if (l.only_if && (!prev || prev.only_if || prev.otherwise || !sets(prev).has(l.only_if))) err.push(`${at}: only_if "${l.only_if}" must be set by the layer just before, which stands on every route`);
    if (l.otherwise && !prev?.only_if) err.push(`${at}: otherwise must follow an only_if layer`);
    if (l.otherwise && l.only_if) err.push(`${at}: only_if and otherwise together`);
    if (!Array.isArray(l.options) || l.options.length < 2 || l.options.length > 3) return err.push(`${at}: 2 or 3 options`);
    // the beside layer is not a way in: the scene after the pair hears the lines of both
    const heard = l.otherwise ? before : longest;
    for (const lang of ["en", "uk"]) if (String(l.scene?.[lang] || "").length + heard + 1 > Q.QUEST_RULES.textMax) err.push(`${at} scene.${lang}: with the longest line before it, over ${Q.QUEST_RULES.textMax} characters`);
    let here = 0;
    l.options.forEach((o: any, n: number) => {
      const w = `${at} option ${n + 1}`;
      for (const k of Object.keys(o)) if (!["label", "approach", "stake", "gives", "risks", "needs", "refuse", "good", "bad"].includes(k)) err.push(`${w}: unknown key "${k}"`);
      err.push(...textErrors(`${w} label`, o.label, TEXT_MAX.label));
      if (o.refuse) {
        if (i) err.push(`${w}: a refusal belongs to the first layer`);
        if (Object.keys(o).some((k) => !["label", "refuse"].includes(k))) err.push(`${w}: a refusal has a label only`);
        return;
      }
      if (o.approach != null && !Q.APPROACHES.includes(o.approach)) err.push(`${w}: unknown approach "${o.approach}"`);
      if (!STOCK_STAKES.includes(o.stake)) err.push(`${w}: stake must be one of ${STOCK_STAKES.join(", ")}`);
      if (o.stake === "item_gained" && (q.size === "trifle" || !o.approach)) err.push(`${w}: item_gained only on a roll, and not in a trifle`);
      if (o.gives != null && !GIVES.includes(o.gives)) err.push(`${w}: unknown gives "${o.gives}"`);
      if (o.risks != null && (!Q.RISKS.includes(o.risks) || !o.approach)) err.push(`${w}: risks "${o.risks}" is unknown, or there is no roll`);
      if (o.needs != null && !earned.has(o.needs)) err.push(`${w}: needs "${o.needs}", which no earlier layer gives`);
      err.push(...textErrors(`${w} good`, o.good, TEXT_MAX.after));
      if (o.approach) err.push(...textErrors(`${w} bad`, o.bad, TEXT_MAX.after));
      else if (o.bad) err.push(`${w}: bad on a sure step`);
      for (const t of [o.good, o.bad]) for (const lang of ["en", "uk"]) here = Math.max(here, String(t?.[lang] || "").length);
    });
    if (l.options.filter((o: any) => o.stake !== "coins" && !o.needs).length < 2) err.push(`${at}: two options must need neither coins nor a flag`);
    for (const f of sets(l)) earned.add(f);
    before = longest;
    longest = l.only_if || l.otherwise ? Math.max(longest, here) : here;
  });
  err.push(...textErrors("final scene", q.final.scene, TEXT_MAX.scene));
  for (const lang of ["en", "uk"]) if (String(q.final.scene?.[lang] || "").length + longest + 1 > Q.QUEST_RULES.textMax) err.push(`final scene.${lang}: with the longest line before it, over ${Q.QUEST_RULES.textMax} characters`);
  const kinds = q.final.options.map((o: any) => o.kind);
  if (q.final.options.length < 2 || q.final.options.length > 3 || !kinds.includes("risk")) err.push("final: 2 or 3 options, one of them a risk");
  q.final.options.forEach((o: any, n: number) => {
    for (const k of Object.keys(o)) if (!["label", "kind", "approach"].includes(k)) err.push(`final option ${n + 1}: unknown key "${k}"`);
    err.push(...textErrors(`final option ${n + 1} label`, o.label, TEXT_MAX.label));
    if (!Q.FINAL_KINDS.includes(o.kind)) err.push(`final option ${n + 1}: unknown kind "${o.kind}"`);
    if (o.kind === "risk" ? !Q.APPROACHES.includes(o.approach) : o.approach != null) err.push(`final option ${n + 1}: a risk names an approach, the others do not`);
  });
  const refusal = q.layers[0]?.options?.some((o: any) => o.refuse);
  if (!refusal) err.push("layer 1: one option must refuse");
  const want = ["win", "part", "fail", "refused", ...(kinds.includes("dark") ? ["dark"] : [])].sort().join();
  if (Object.keys(q.endings).sort().join() !== want) err.push(`endings: exactly ${want}`);
  for (const [k, v] of Object.entries(q.endings)) err.push(...textErrors(`ending ${k}`, v, TEXT_MAX.end));
  if (err.length) return err;
  // the quest it makes, for every party and in both languages, with every written layer in it
  for (const lang of ["en", "uk"]) for (const [who, p] of Object.entries(PARTIES)) {
    const { title, trouble, layers, final, endings } = inLang(q, lang);
    const made: any = Q.layeredQuest({ title, premise: trouble, layers, final, endings }, { seed: "stock", id: q.id, lang, place: "p1", ...p }, { size: q.size, key: q.id });
    if (made.errors) err.push(...made.errors.map((e: string) => `${who} party, ${lang}: ${e}`));
    else if (made.quest.scenes.length !== q.layers.length + 1) err.push(`${who} party, ${lang}: code cut the layers to fit the size`);
    else if (made.quest.scenes.some((s: any) => s.choices.length !== (q.layers.concat([q.final])[made.quest.scenes.indexOf(s)].options.length))) err.push(`${who} party, ${lang}: an option was left out`);
    if (err.length) break;
  }
  return err;
}

const words = (s: string): string[] => s.toLowerCase().match(/[a-zа-яіїєґ'’]+/gi) || [];
function textsOf(v: any, lang: string, out: string[] = []): string[] {
  if (v && typeof v === "object") {
    if (typeof v[lang] === "string") out.push(v[lang]);
    else for (const x of Object.values(v)) textsOf(x, lang, out);
  }
  return out;
}
export const SHARED_WORDS = 7; // as many words in a row in two quests are a copied phrase
/** What is wrong between the quests: the same id, title or structure twice, a phrase copied from one into another. */
export function checkStockSet(list: any[]): string[] {
  const err: string[] = [];
  const seen = new Map<string, string>();
  const once = (what: string, key: string, id: string) => {
    const k = `${what}|${key}`;
    if (seen.has(k) && seen.get(k) !== id) err.push(`${id}: the same ${what} as ${seen.get(k)}`);
    else if (seen.has(k)) err.push(`${id}: ${what} twice`);
    seen.set(k, id);
  };
  const phrases = new Map<string, string>();
  for (const q of list) {
    once("id", q.id, q.id);
    for (const lang of ["en", "uk"]) once(`${lang} title`, String(q.title?.[lang]).toLowerCase(), q.id);
    // the bare structure: layers, conditions and what every option rolls, risks and gives
    once("structure", JSON.stringify([(q.layers || []).map((l: any) => [l.only_if || !!l.otherwise, (l.options || []).map((o: any) => [o.approach, o.stake, o.gives])]), (q.final?.options || []).map((o: any) => [o.kind, o.approach])]), q.id);
    const told = new Set<string>();
    for (const lang of ["en", "uk"]) for (const t of textsOf(q, lang)) {
      const w = words(t);
      for (let i = 0; i + SHARED_WORDS <= w.length; i++) {
        const p = w.slice(i, i + SHARED_WORDS).join(" ");
        const other = phrases.get(p);
        if (other && other !== q.id && !told.has(other)) {
          err.push(`${q.id}: shares a phrase with ${other}: "${p}"`);
          told.add(other);
        }
        if (!other) phrases.set(p, q.id);
      }
    }
  }
  return err;
}
