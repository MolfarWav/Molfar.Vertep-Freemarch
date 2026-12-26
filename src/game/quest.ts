// Text quests in the page. Land offers a quest on the road and keeps the world paused; this module picks
// its frame and size (the quest plugin's rules, seeded by the invitation), asks voice for the words of the code graph
// in the background as soon as the invitation shows (pre-generate) — scene by scene for a quest
// assembled from blocks, so the quest starts once its first scene is told — and runs the quest one choice
// at a time with the quest plugin's runner. The graph and the run live in the pause (`st.pause.quest`, `.run`), so a
// reload resumes; land settles the result. The model never decides anything: a failed, late or unusable answer gives
// the plain quest. A stranger whose trouble no model told gets a quest written in advance instead, and so does a share of
// the strangers while the models work (`takeStock`, `mixRoll`).
import { showDice } from "@/game/dice";
import * as L from "@/shared/land.js";
import * as Q from "@/shared/quest.js";
import { call } from "@/lib/api";
import { nextSceneBatch } from "@/lib/scene-batch";
import { translate as t, refusal } from "@/lib/i18n";
import { loadPick, pickStock, stockById, stockDesign, stockPremise, type Lang } from "@/quests/pack";
import { SAVE_ID, eventLine, game, notify, personName, placeName, saveSoon, stillIn, toast, withTimeout, worldNow, type Outcome } from "@/game/store";

// how long the page waits for the words of one scene before it starts with the plain ones; "go on without" is there
// after a few seconds (live, 13 to 17 s for a words call, with thinking on)
export const QUEST_WAIT_MS = 45_000;
export const GEN_WAIT_MS = 90_000;
const WORDS_TIMEOUT_MS = 60_000;

/** One invitation's words. `pending` are the scenes still to be told, `skipped` those the player chose to read plain
 *  (words that come later never change them), `failed` the last reason a call gave none. */
interface Words {
  done: boolean;
  quest: any | null;
  start: string;
  scenes: Record<string, any>;
  endings: Record<string, string>;
  pending: Set<string>;
  skipped: Set<string>;
  failed: string;
  /** a layered quest: told one scene at a time, after each choice */
  layered?: boolean; lost?: Set<string>;
}
const words = new Map<string, Words>();
// the words, designs and built quests belong to one world: pause and job ids repeat across worlds, so a switch drops them
// and a late answer for the world left is not kept
let wordsWorld = -1;
function fresh(): void {
  const now = worldNow();
  if (now === wordsWorld) return;
  wordsWorld = now;
  words.clear();
  designs.clear();
  stockLoads.clear();
  built = null;
  layeredBuilt = null;
}
let waitTimer: ReturnType<typeof setTimeout> | null = null;
const waiting = (w: Words, node: string): boolean => !w.done && w.pending.has(node) && !w.skipped.has(node);

/** The frame and size of an invitation: the accepted ones, or the quest plugin's seeded pick for it. */
export function questPick(ps: any): { frame: string; size: string } {
  const e = ps.entry;
  const stock = ps.frame === "gen" && ps.stock ? stockById(ps.stock) : null;
  if (stock) return { frame: "gen", size: ps.size || stock.size };
  if (ps.frame === "gen") {
    const allowed: string[] = (L.RULES as any).questGenSizes;
    // a job from a talk has its size from the task (`want`); the road's quest is picked by the seed, a matter
    // now and then; a board contract's by the guild's weights, more often an adventure
    return { frame: "gen", size: ps.size || (allowed.includes(ps.want) ? ps.want : "") || Q.pickSize(e.seed, ps.id, ps.board ? "guild" : "road", allowed) || allowed[0] };
  }
  // the road picks only road frames; a townsman's help quest already carries its own (`ps.frame`)
  const frames = Object.keys(Q.FRAMES).filter((f) => !(Q.FRAMES as any)[f].where);
  const frame = ps.frame || frames[Math.floor(Q.rng(e.seed, "quest-frame", ps.id)() * frames.length)];
  const allowed = (Q.FRAMES as any)[frame].sizes.filter((s: string) => L.RULES.questSizes.includes(s));
  const size = ps.size || Q.pickSize(e.seed, ps.id, "road", allowed) || allowed[0];
  return { frame, size };
}
// A quest assembled from blocks is the same for the same entry and key, so it is built again whenever it is
// needed and only kept for the invitation that is open.
let built: { id: string; size: string; made: any } | null = null;
function assembled(ps: any): any {
  const { size } = questPick(ps);
  if (!built || built.id !== ps.id || built.size !== size) built = { id: ps.id, size, made: Q.assembleQuest(ps.entry, { size, key: ps.id }) };
  return built.made;
}
// A quest designed by a model in layers: built again from the design whenever needed, like an assembled
// one; null when the pause has no design or the design makes no quest, and the assembled quest stands in.
let layeredBuilt: { id: string; size: string; design: any; made: any } | null = null;
function layered(ps: any): any | null {
  if (!ps.design || ps.frame !== "gen") return null;
  const { size } = questPick(ps);
  if (!layeredBuilt || layeredBuilt.id !== ps.id || layeredBuilt.size !== size || layeredBuilt.design !== ps.design) layeredBuilt = { id: ps.id, size, design: ps.design, made: Q.layeredQuest(ps.design, ps.entry, { size, key: ps.id }) };
  return layeredBuilt.made.errors ? null : layeredBuilt.made;
}
export const manifestOf = (ps: any): any => {
  if (ps.frame === "gen") return (layered(ps) || assembled(ps)).manifest;
  const { frame, size } = questPick(ps);
  return Q.makeManifest(frame, size, ps.entry);
};
// The quest in the code's own plain words.
// The words of a townsman's own trouble open the first scene, so even a quest the model did not tell says what it is about.
function plainOf(ps: any, m: any): any {
  if (ps.frame !== "gen") return Q.plainQuest(m, ps.entry.lang);
  const lq = layered(ps);
  if (lq) return JSON.parse(JSON.stringify(lq.quest));
  const quest = JSON.parse(JSON.stringify(assembled(ps).quest));
  const asker = ps.for || ps.giver;
  // a road stranger's name is the model's own, not a person of the world
  const askerName = asker ? personName(asker) : ps.premise?.asker?.name || "";
  if (ps.premise?.trouble && askerName) {
    const first = quest.scenes.find((x: any) => x.id === quest.start);
    if (first) first.text = Q.cleanText(`${askerName}: «${ps.premise.trouble}» ${first.text}`, Q.QUEST_RULES.textMax) || first.text;
  }
  return quest;
}
// the nearest place, for the prompt's "Nearby"
function nearestPlace(st: any): string | undefined {
  const [x, y] = st.party.at;
  let best: any = null;
  for (const p of st.places) if (p.found !== false && (!best || Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) < Math.max(Math.abs(best.x - x), Math.abs(best.y - y)))) best = p;
  return best?.id;
}

/** Ask for the words of this invitation's graph, once; what comes is checked here and reaches the quest as it arrives. */
export function prefetchWords(ps: any): void {
  fresh();
  if (words.has(ps.id)) return;
  if (ps.stock && stockWords(ps)) return deliver(ps, words.get(ps.id)!);
  void readyStock(ps);
  if (mixRoll(ps)) return startMix(ps);
  tellWithModel(ps);
}
function tellWithModel(ps: any): void {
  if (layeredJob(ps) || layeredStranger(ps)) return startLayered(ps);
  tellAssembled(ps);
}
function tellAssembled(ps: any): void {
  const m = manifestOf(ps);
  const skeleton = plainOf(ps, m);
  const w: Words = { done: false, quest: null, start: skeleton.start, scenes: {}, endings: {}, pending: new Set(skeleton.scenes.map((x: any) => x.id)), skipped: new Set(), failed: "" };
  words.set(ps.id, w);
  void (ps.frame === "gen" ? tellGen : tellFrame)(ps, w, m, skeleton)
    .catch((e) => void (w.failed = reason(e)))
    .finally(() => {
      w.done = true;
      deliver(ps, w);
    });
}
const reason = (e: any): string => String(e?.message || e);
// a call that fails or is late answers like a route that could not tell
const tell = (body: any): Promise<any> => {
  const mine = worldNow();
  return withTimeout(call<any>("POST", `/voice/${SAVE_ID}/quest`, body), WORDS_TIMEOUT_MS)
    .catch((e) => ({ failed: reason(e) }))
    .then((r) => (stillIn(mine) ? r : { failed: "the world was left" }));
};
// the words so far, in the graph; kept only when the whole quest still passes the check
function merge(ps: any, w: Words, m: any, skeleton: any, raw: any): void {
  const applied = Q.applyWords(skeleton, raw);
  const checked = applied?.worded ? Q.checkQuest(applied.quest, m, ps.entry) : null;
  if (checked?.ok) w.quest = checked.quest;
  else w.failed = checked ? checked.errors.join("; ").slice(0, 200) : "the answer could not be read";
}
/** New words, or the news that none will come: start the quest once its first scene is settled, or put them into the
 *  running one. */
function deliver(ps: any, w: Words): void {
  const g = game();
  const open = g.st?.pause;
  if (words.get(ps.id) !== w || !open || open.id !== ps.id) return;
  if (g.encounter?.kind === "quest" && g.encounter.phase === "wait" && !waiting(w, w.start)) return begin(w.quest);
  if (open.run && !open.run.done && w.quest && !w.layered) {
    // a scene the player chose to read plain stays as they read it
    const kept = (x: any) => (w.skipped.has(x.id) && open.quest.scenes.find((y: any) => y.id === x.id)) || x;
    open.quest = { ...w.quest, scenes: w.quest.scenes.map(kept) };
    saveSoon();
  }
  notify();
}
// the single call of a quest with a frame
async function tellFrame(ps: any, w: Words, m: any, skeleton: any): Promise<void> {
  const r = await tell({ manifest: m, brief: Q.wordsBrief(m), place: nearestPlace(game().st) });
  if (r?.raw == null) w.failed = r?.failed || "";
  else merge(ps, w, m, skeleton, r.raw);
}
/**
 * Words for a quest assembled from blocks, in the steps of voice's quest route: the premise is the person's own trouble
 * (code chose it), then one call per scene, the one the player stands at first and then the brief's order, then the
 * endings. Every step has a plain answer: that piece keeps the code's words.
 */
async function tellGen(ps: any, w: Words, m: any, skeleton: any): Promise<void> {
  const brief = assembled(ps).brief;
  const st = game().st;
  // a townsman's own trouble, or a job asked for in a talk by anyone: the asker's name and trade, the texts, the village
  const askerId = ps.for || ps.giver;
  const person = askerId ? L.personById(st, askerId) : null;
  const who = person ? (person.folk ? L.folkTrade(person.folk.kind, "en") : L.roleName(person.role, "en")) : "";
  const mates = L.companionsOf(st).map((x: any) => ({ who: x.who, name: x.name, type: x.type }));
  const open = () => game().st?.pause?.id === ps.id;
  let premise = ps.premise && person ? { title: ps.premise.title, asker: { name: personName(askerId), who }, trouble: ps.premise.trouble, truth: ps.premise.truth, people: [], place: ps.job ? placeName(ps.entry.place) : "" } : null;
  // a stranger met on the road or who posted a board contract: the model invents the asker and the
  // trouble first; the pause keeps them, so a reload tells the same story and the invitation shows who asks
  if (!askerId) premise = ps.premise?.id === "road" ? ps.premise : await roadPremise(ps, m, brief, mates);
  if (!open() || words.get(ps.id) !== w) return;
  if (!askerId && !premise) {
    await readyStock(ps);
    if (!open() || words.get(ps.id) !== w) return;
    if (stockInstead()) return;
  }
  const base = { manifest: m, brief, premise, giver: askerId, place: ps.entry.place, mates };
  const told = () => merge(ps, w, m, skeleton, { scenes: w.scenes, endings: w.endings });
  const beats: Record<string, string> = {};
  const left: string[] = brief.scenes.map((x: any) => x.id);
  // scenes of one level are asked side by side: a scene waits only for the scenes before it on some route
  while (left.length) {
    if (!open()) return;
    const batch = nextSceneBatch(brief, left, game().st.pause.run?.node ?? w.start);
    for (const id of batch) left.splice(left.indexOf(id), 1);
    const asked = { ...beats };
    await Promise.all(batch.map(async (id) => {
      const r = await tell({ ...base, step: "scene", scene: id, beats: asked });
      if (!open()) return;
      if (r?.scene) {
        w.scenes[id] = r.scene;
        if (r.scene.beat) beats[id] = r.scene.beat;
        told();
      } else w.failed = r?.failed || "";
      w.pending.delete(id);
      deliver(ps, w);
    }));
  }
  if (!open()) return;
  const e = await tell({ ...base, step: "endings", beats });
  if (e?.endings) {
    w.endings = e.endings.endings || {};
    told();
  } else w.failed = e?.failed || "";
}

// The names and titles of the last road quests, so the model does not hand out the same stranger again (a live run named
// five of six askers Hanna). Kept in the page's storage, at most AVOID_MAX.
const AVOID_KEY = "freemarch.questAvoid";
const AVOID_MAX = 12;
function recentAskers(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(AVOID_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(-AVOID_MAX) : [];
  } catch {
    return [];
  }
}
function rememberAsker(premise: any): void {
  try {
    const next = [...recentAskers(), premise.asker.name, premise.title].filter(Boolean).slice(-AVOID_MAX);
    localStorage.setItem(AVOID_KEY, JSON.stringify(next));
  } catch {
    /* a page without storage sends no names */
  }
}
// The premise step for a road quest; null when the model gave none (the scenes are then told without one, and a failed
// scene keeps the code's words).
async function roadPremise(ps: any, m: any, brief: any, mates: any[]): Promise<any> {
  const r = await tell({ manifest: m, brief, step: "premise", place: nearestPlace(game().st), mates, avoid: recentAskers(), ...(ps.board ? { board: true } : {}) });
  const premise = r?.premise ? { id: "road", ...r.premise } : null;
  const open = game().st?.pause;
  if (open?.id === ps.id && open.stock) return null; // too late: the player went on with a quest written in advance
  if (!premise || !open || open.id !== ps.id) return premise;
  open.premise = premise;
  rememberAsker(premise);
  saveSoon();
  notify();
  return premise;
}

// ---------- layered quests ----------
// Settings: which kind of quest a job taken in a talk, a stranger on the road and a board contract get. "layered": a
// model designs it (when the job is taken; for a stranger, once the invitation shows and the stranger is invented), code
// builds and runs it, and each scene is told after the choice before it. "assembled": the quest from blocks, as before.
const MODE_KEY = "freemarch.questMode";
export type QuestMode = "layered" | "assembled";
export function questMode(): QuestMode {
  try {
    return localStorage.getItem(MODE_KEY) === "assembled" ? "assembled" : "layered";
  } catch {
    return "layered";
  }
}
export function setQuestMode(mode: QuestMode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* a page without storage keeps the default */
  }
}
const DESIGN_TIMEOUT_MS = 120_000;
// one design call per job, kept while the page lives
const designs = new Map<string, Promise<void>>();
const matesBody = (st: any) => L.companionsOf(st).map((x: any) => ({ who: x.who, name: x.name, type: x.type }));
/** Ask for a layered job's design, once, as soon as the job is taken: the party walks while the model works. */
export function designJob(): Promise<void> {
  fresh();
  const st = game().st;
  const j = st?.job;
  if (!j || j.mode !== "layered") return Promise.resolve();
  if (j.design) return Promise.resolve();
  const had = designs.get(j.id);
  if (had) return had;
  const body = { step: "design", giver: j.giver, job: { title: j.title, trouble: j.trouble, truth: j.truth, place: j.place, ...(["fetch", "find"].includes(j.task) ? { bring: L.jobBringList() } : {}) }, decisions: Q.QUEST_RULES.sizes[j.size as "trifle"]?.decisions, mates: matesBody(st) };
  const mine = worldNow();
  const run = withTimeout(call<any>("POST", `/voice/${SAVE_ID}/quest`, body), DESIGN_TIMEOUT_MS)
    .then((r: any) => {
      if (!stillIn(mine)) return;
      const now = game().st;
      // the design is kept only when it can make a quest at all; the entry's own limits are checked when it begins
      if (!r?.design || !Q.cleanDesign(r.design) || now?.job?.id !== j.id) return;
      if ((L.setJobDesign(now, j.id, r.design) as any).ok) saveSoon();
    })
    .catch(() => undefined);
  designs.set(j.id, run);
  return run;
}
const layeredJob = (ps: any): boolean => {
  const j = game().st?.job;
  return !!ps.job && j?.id === ps.job && j.mode === "layered";
};
// A stranger's quest, met on the road or posted on the guild board: in the layered mode it is designed too,
// read when the invitation first asks for its words. A quest that already runs keeps the way it was made.
const strangers = new Map<string, boolean>();
const isStranger = (ps: any): boolean => ps.frame === "gen" && !ps.for && !ps.giver && !ps.job;
const layeredStranger = (ps: any): boolean => {
  if (!isStranger(ps)) return false;
  if (!strangers.has(ps.id)) strangers.set(ps.id, !!ps.design || (!ps.run && questMode() === "layered"));
  return strangers.get(ps.id)!;
};
/** Ask for a stranger's design, once per invitation: the premise first (the invitation shows who asks), then the design
 *  from it. Kept in the pause only while the quest has not begun, so a running quest never changes under the player. */
function designStranger(ps: any): Promise<void> {
  if (ps.design) return Promise.resolve();
  const had = designs.get(ps.id);
  if (had) return had;
  const run = (async () => {
    const st = game().st;
    const mates = matesBody(st);
    const m = assembled(ps).manifest;
    const premise = ps.premise?.id === "road" ? ps.premise : await roadPremise(ps, m, assembled(ps).brief, mates);
    const open = () => {
      const now = game().st?.pause;
      return now && now.id === ps.id && !now.run && !now.stock ? now : null;
    };
    if (!premise || !open()) return;
    const { size } = questPick(ps);
    const body = { step: "design", premise: { title: premise.title, asker: premise.asker, trouble: premise.trouble, truth: premise.truth }, place: ps.entry.place, ...(ps.board ? { board: true } : {}), decisions: Q.QUEST_RULES.sizes[size as "trifle"]?.decisions, mates };
    const r: any = await withTimeout(call<any>("POST", `/voice/${SAVE_ID}/quest`, body), DESIGN_TIMEOUT_MS).catch(() => null);
    const now = open();
    if (!r?.design || !Q.cleanDesign(r.design) || !now) return;
    now.design = r.design;
    saveSoon();
  })().catch(() => undefined);
  designs.set(ps.id, run);
  return run;
}
// ---------- quests written in advance ----------
const STOCK_USED_MAX = 400;
const STOCK_LOAD_MS = 8_000;
// The quest this invitation would get is loaded as soon as the invitation shows, whether or not it will be needed: the
// page carries only the stock's index. One load per invitation; `done` also when nothing came.
const stockLoads = new Map<string, { done: boolean; run: Promise<void> }>();
const stockOpts = (ps: any) => {
  const used: string[] = Array.isArray(game().st.stockUsed) ? game().st.stockUsed : [];
  return { key: ps.id, door: ps.board ? "board" as const : "road" as const, size: questPick(ps).size, used };
};
function readyStock(ps: any): Promise<void> {
  if (ps.frame !== "gen" || ps.run || ps.stock) return Promise.resolve();
  const had = stockLoads.get(ps.id);
  if (had) return had.run;
  const opts = stockOpts(ps);
  // the pick before the invitation is accepted, and the one of its size after
  const load = (async () => {
    await loadPick(ps.entry, { ...opts, fixed: true });
    await loadPick(ps.entry, opts);
  })();
  const at = { done: false, run: withTimeout(load, STOCK_LOAD_MS).catch(() => undefined).then(() => void (at.done = true)) };
  stockLoads.set(ps.id, at);
  return at.run;
}
const stockTried = (ps: any): boolean => ps.frame !== "gen" || !!ps.stock || !!stockLoads.get(ps.id)?.done;
// the words of a stock quest are all in its design: nothing is asked of a model
function stockWords(ps: any): boolean {
  const made = layered(ps);
  if (!made) return false;
  words.set(ps.id, { done: true, quest: JSON.parse(JSON.stringify(made.quest)), start: made.quest.start, scenes: {}, endings: {}, pending: new Set(), skipped: new Set(), failed: "" });
  return true;
}
/** Give the invitation a quest written in advance: of its size when it is accepted already, one this world has not had
 *  yet while there is one; `fresh` takes only such a one, of the size the invitation has. A person of the world keeps
 *  their own trouble on the invitation. False when none fits. */
function takeStock(ps: any, fresh = false): boolean {
  if (ps.frame !== "gen" || ps.run || ps.stock) return false;
  const st = game().st;
  const opts = stockOpts(ps);
  const q = pickStock(ps.entry, { ...opts, fixed: fresh || !!ps.size, fresh });
  if (!q) return false;
  const lang: Lang = ps.entry.lang === "uk" ? "uk" : "en";
  ps.stock = q.id;
  ps.design = stockDesign(q, lang);
  if (isStranger(ps)) ps.premise = stockPremise(q, lang);
  st.stockUsed = [...opts.used.filter((x) => x !== q.id), q.id].slice(-STOCK_USED_MAX);
  if (!stockWords(ps)) return false;
  saveSoon();
  return true;
}
/** A share of the strangers brings a quest written in advance although the models work: one this
 *  world has not had, of the size the invitation has. No such quest left: the model tells this one too. The roll is the
 *  invitation's own, so a reload never changes it. */
function mixRoll(ps: any): boolean {
  if (!isStranger(ps) || ps.premise || ps.design) return false;
  return Q.rng(ps.entry.seed, "stockmix", ps.id)() < L.RULES.questStockShare;
}
function startMix(ps: any): void {
  const w: Words = { done: false, quest: null, start: "n0", scenes: {}, endings: {}, pending: new Set(["n0"]), skipped: new Set(), failed: "", layered: true };
  words.set(ps.id, w);
  void readyStock(ps).then(() => {
    const now = game().st?.pause;
    if (words.get(ps.id) !== w || !now || now.id !== ps.id || now.run) return;
    words.delete(ps.id);
    if (takeStock(now, true)) deliver(now, words.get(now.id)!);
    else tellWithModel(now);
  });
}
/** No model told the stranger's trouble: the open invitation becomes a quest written in advance. */
function stockInstead(): boolean {
  const now = game().st?.pause;
  if (!now || !isStranger(now) || now.premise?.id === "road" || !takeStock(now)) return false;
  deliver(now, words.get(now.id)!);
  return true;
}
/** Which way the open quest was made, for the mark in the quest view: "stock" when it was written in advance, "layered" when a model's design runs it,
 *  "fallback" when the job asked for a design but none came that makes a quest (so the blocks stand in),
 *  "assembled" for a quest from blocks as before. Read once the quest runs: before that a design may still be coming. */
export type QuestKind = "stock" | "layered" | "fallback" | "assembled";
export function questKind(ps: any): QuestKind {
  fresh();
  if (layered(ps)) return ps.stock ? "stock" : "layered";
  return layeredJob(ps) || layeredStranger(ps) ? "fallback" : "assembled";
}
// The quest waits for its design (a job's, asked for when the job was taken, or now; a stranger's, asked for now); without
// a usable one the assembled quest is told as before.
function startLayered(ps: any): void {
  const w: Words = { done: false, quest: null, start: "n0", scenes: {}, endings: {}, pending: new Set(["n0"]), skipped: new Set(), failed: "", layered: true };
  words.set(ps.id, w);
  const ready = (at: any = ps): boolean => {
    const made = layered(at);
    if (made) {
      // a copy: the narration writes into the running quest, and `plainOf` must keep the design's own words to compare
      w.quest = JSON.parse(JSON.stringify(made.quest));
      w.pending.clear();
    }
    return !!made;
  };
  if (ready()) return deliver(ps, w);
  const open = (): any => {
    const now = game().st?.pause;
    return words.get(ps.id) === w && now && now.id === ps.id && !now.run ? now : null;
  };
  void (ps.job ? designJob() : designStranger(ps)).then(async () => {
    let now = open();
    if (!now) return;
    if (ready(now)) return deliver(now, w);
    await readyStock(now);
    now = open();
    if (!now) return;
    // nobody told the stranger's trouble: a quest written in advance; no design, or one that makes no quest for this
    // party: the assembled quest
    words.delete(ps.id);
    if (stockInstead()) return;
    tellAssembled(now);
  });
}
// what code decided at each step so far, for the storyteller
function storyOf(ps: any, made: any): any[] {
  const m = made.manifest;
  return ps.run.log.map((rc: any) => {
    const sc = made.brief.scenes.find((x: any) => x.id === rc.node);
    const label = ps.quest.scenes.find((x: any) => x.id === rc.node)?.choices.find((c: any) => c.action === rc.action)?.label || "";
    const got = rc.got || {};
    const changed = [
      ...(got.hp < 0 ? ["hurt"] : []), ...(got.mateHp < 0 ? ["mate"] : []), ...(rc.cost?.coins ? ["paid"] : []),
      ...(got.coins < 0 ? ["lostCoins"] : []), ...(got.coins > 0 ? ["gotCoins"] : []), ...(got.giver < 0 ? ["trustDown"] : []), ...(got.giver > 0 ? ["trustUp"] : []),
      ...(got.standing < 0 ? ["standDown"] : []), ...(got.standing > 0 ? ["standUp"] : []), ...(got.item < 0 ? ["itemOut"] : []), ...(got.item > 0 ? ["itemIn"] : []),
      ...(got.minutes > 0 || rc.cost?.minutes ? ["time"] : []),
    ];
    return { scene: sc?.scene || "", chose: label, result: rc.outcome, changed, flags: m.actions[rc.action]?.out?.[rc.outcome]?.set || [] };
  });
}
// Tell the scene the party now stands at, from what came of the choice before; the design's own text stays when no
// words come, or when the player chose to read on without them.
function narrate(ps: any, w: Words, made: any, node: string): void {
  const sc = made.brief.scenes.find((x: any) => x.id === node);
  if (!sc) return;
  w.pending.add(node);
  const body = { step: "layer", giver: ps.giver, asker: ps.premise?.asker?.name, quest: { title: made.brief.title, premise: made.brief.premise }, story: storyOf(ps, made), next: { scene: sc.scene, options: sc.choices.map((c: any) => c.label) }, mates: matesBody(game().st) };
  void tell(body).then((r: any) => {
    const open = game().st?.pause;
    w.pending.delete(node);
    if (words.get(ps.id) !== w || !open || open.id !== ps.id) return;
    const told = r?.text ? Q.cleanText(r.text, Q.QUEST_RULES.textMax) : null;
    const scene = open.quest?.scenes.find((x: any) => x.id === node);
    if (told && scene && !w.skipped.has(node)) {
      scene.text = told;
      saveSoon();
    } else if (!told) {
      w.failed = r?.failed || "";
      (w.lost ||= new Set()).add(node);
    }
    notify();
  });
}
// The ending, told after the outcome shows: it replaces the design's ending line when it comes in time.
function narrateEnd(ps: any, made: any, endingText: string): void {
  const done = ps.run.done;
  const body = { step: "layer", giver: ps.giver, asker: ps.premise?.asker?.name, quest: { title: made.brief.title, premise: made.brief.premise }, story: storyOf(ps, made), ending: { id: done.finish, text: endingText }, mates: matesBody(game().st) };
  void tell(body).then((r: any) => {
    const enc = game().encounter;
    const told = r?.text ? Q.cleanText(r.text, Q.QUEST_RULES.textMax) : null;
    if (!told || enc?.phase !== "outcome" || !enc.outcome) return;
    const at = enc.outcome.lines.indexOf(endingText);
    if (at < 0) return;
    enc.outcome.lines[at] = told;
    notify();
  });
}

/** The quest pause opened (or reopened after a reload): resume where it stands, and ask for the words early. */
export function openQuest(): void {
  fresh();
  const g = game();
  const ps = g.st?.pause;
  const enc = g.encounter;
  if (!ps || ps.kind !== "quest" || !enc) return;
  if (ps.run && !ps.run.done) {
    enc.phase = "quest";
    return;
  }
  prefetchWords(ps);
  if (ps.size) startWaiting();
}
function startWaiting(): void {
  const g = game();
  const ps = g.st.pause;
  const enc = g.encounter!;
  const w = words.get(ps.id);
  if (w && !waiting(w, w.start)) return begin(w.quest);
  enc.phase = "wait";
  if (waitTimer) clearTimeout(waitTimer);
  waitTimer = setTimeout(() => {
    waitTimer = null;
    const now = game();
    if (now.encounter?.phase === "wait" && now.st?.pause?.id === ps.id) skipWords();
  }, ps.frame === "gen" ? GEN_WAIT_MS : QUEST_WAIT_MS);
}
/** "Take it on": land keeps the frame and size, then the quest starts when its words are in (or the plain one). */
export function acceptQuest(): void {
  fresh();
  const g = game();
  const ps = g.st?.pause;
  if (!ps || ps.kind !== "quest") return;
  const res: any = L.resolve(g.st, g.grid, "accept", questPick(ps));
  if (!res.ok) {
    toast(refusal("enc.err", res.error));
    return notify();
  }
  prefetchWords(ps);
  startWaiting();
  saveSoon();
  notify();
}
/** "Go on without the storyteller": the scene waited for keeps the code's words; the later ones may still arrive. */
export function skipWords(): void {
  fresh();
  const ps = game().st?.pause;
  if (!ps || ps.kind !== "quest") return;
  const w = words.get(ps.id);
  w?.skipped.add(ps.run ? ps.run.node : w.start);
  if (!ps.run) return begin(w?.quest ?? null);
  notify();
}
/** The stock quest is still on its way (the player was faster than the pack): begin when it is in, or known not to come. */
function beginLater(ps: any): void {
  const mine = worldNow();
  game().encounter!.phase = "wait";
  void readyStock(ps).then(() => {
    const g = game();
    if (stillIn(mine) && g.st?.pause?.id === ps.id && !g.st.pause.run && g.encounter?.phase === "wait") begin(words.get(ps.id)?.quest ?? null);
  });
  notify();
}
function begin(quest: any | null): void {
  const g = game();
  const ps = g.st?.pause;
  const enc = g.encounter;
  if (!ps || ps.kind !== "quest" || !ps.size || !enc || ps.run) return;
  if (waitTimer) {
    clearTimeout(waitTimer);
    waitTimer = null;
  }
  // the player went on before any stranger was told of, or the blocks made no quest that passes: one written in advance
  let told = quest;
  const untold = !told && isStranger(ps) && ps.premise?.id !== "road";
  if (untold && !stockTried(ps)) return beginLater(ps);
  if (untold && takeStock(ps)) told = words.get(ps.id)!.quest;
  let m = manifestOf(ps);
  let plain: any = told ? null : Q.checkQuest(plainOf(ps, m), m, ps.entry);
  if (plain && !plain.ok && !stockTried(ps)) return beginLater(ps);
  if (plain && !plain.ok && takeStock(ps)) {
    told = words.get(ps.id)!.quest;
    m = manifestOf(ps);
    plain = null;
  }
  // no stock quest came either: the blocks as they are, rather than an invitation that cannot begin
  ps.quest = told || plain.quest || plainOf(ps, m);
  ps.run = Q.newRun(ps.quest, m, ps.entry);
  enc.phase = "quest";
  enc.receipt = [];
  // the player went on while a layered quest still waited for its design: the assembled quest that stands in
  // gets the model's words for its later scenes; the one on screen keeps the words it was read with
  if (!told && words.get(ps.id)?.layered) {
    tellAssembled(ps);
    words.get(ps.id)!.skipped.add(ps.run.node);
  }
  saveSoon();
  notify();
}

/** The current scene: its text and the choices code shows, with costs, odds and locks. `waiting`: its words are on the
 *  way; `plain`: these are the code's own words, and `why` says what the storyteller answered instead. */
export function questScene(): { waiting: boolean; node: string; text: string; plain: boolean; why: string; choices: any[] } | null {
  fresh();
  const ps = game().st?.pause;
  if (!ps?.run || !ps.quest) return null;
  const scene = ps.quest.scenes.find((s: any) => s.id === ps.run.node);
  if (!scene) return null;
  const w = words.get(ps.id);
  if (w && waiting(w, scene.id)) return { waiting: true, node: scene.id, text: "", plain: false, why: "", choices: [] };
  const m = manifestOf(ps);
  // a layered quest's own words are the model's design: only a narration that was asked for and never came is "plain"
  const plain = layered(ps) ? !!w?.lost?.has(scene.id) : plainOf(ps, m).scenes.find((s: any) => s.id === scene.id)?.text === scene.text;
  return { waiting: false, node: scene.id, text: scene.text, plain, why: plain ? w?.failed || "" : "", choices: Q.choicesAt(ps.run, ps.quest, m).map((c: any) => ({ ...c, optOut: !!m.actions[c.action]?.optOut })) };
}
/** One choice: the runner rolls and applies it; at an ending land settles the quest. */
export function chooseQuest(action: string): void {
  fresh();
  const g = game();
  const ps = g.st?.pause;
  const enc = g.encounter;
  if (!ps?.run || !enc) return;
  const m = manifestOf(ps);
  const r: any = Q.stepRun(ps.run, ps.quest, m, { action, rev: ps.run.rev });
  if (r.error) {
    toast(t("quest.err"));
    return notify();
  }
  // a quest written in advance says itself what came of the choice, ahead of the next scene
  const after = ps.stock ? Q.afterLine(m.actions[action], r.receipt.outcome) : "";
  const next = after && !r.run.done ? ps.quest.scenes.find((x: any) => x.id === r.run.node) : null;
  if (next) next.text = Q.cleanText(`${after} ${next.text}`, Q.QUEST_RULES.textMax) || next.text;
  ps.run = r.run;
  enc.receipt = receiptLines(r.receipt);
  const rc = r.receipt;
  if (rc.dice) showDice({ what: "quest", dice: rc.dice, mod: rc.mod || 0, total: rc.dice[0] + rc.dice[1] + (rc.mod || 0), band: rc.outcome });
  const w = words.get(ps.id);
  const made = w?.layered ? layered(ps) : null;
  if (made && !r.run.done) narrate(ps, w!, made, r.run.node);
  if (r.run.done) {
    const endingText = ps.quest.endings.find((e: any) => e.id === r.run.done.ending)?.text || "";
    settle(m);
    if (made) narrateEnd(ps, made, endingText);
  }
  saveSoon();
  notify();
}
function settle(m: any): void {
  const g = game();
  const ps = g.st.pause;
  const enc = g.encounter!;
  const done = ps.run.done;
  const optOut = ps.run.log.some((x: any) => m.actions[x.action]?.optOut);
  const ending = ps.quest.endings.find((e: any) => e.id === done.ending);
  const res: any = L.settleQuest(g.st, g.grid, done, { optOut, finish: ending?.finish });
  if (!res.ok) {
    toast(t("quest.err"));
    return;
  }
  for (const e of res.events) {
    if (["found", "rank", "folkhelped", "folklet"].includes(e.k)) toast(L.eventText(g.st, e, ps.entry.lang));
    else if (["jobdone", "joblost"].includes(e.k)) toast(eventLine(e)); // with the names the world was told in
  }
  words.delete(ps.id);
  enc.phase = "outcome";
  enc.outcome = outcomeOf(res.result, ending?.text || "");
}
const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);
/** What a finished quest moved beyond coins, health, XP and time: a companion's health and trust, the
 *  asker's trust, the place's goodwill, an item in or out, skill marks. Only what really moved, as land settled it. */
export function questMoveLines(r: any, lang: string): string[] {
  const out: string[] = [];
  if (r.mate && r.mateHp) out.push(t("quest.moved.mateHp", { who: personName(r.mate), n: signed(r.mateHp) }));
  if (r.mate && r.bond) out.push(t(r.bond > 0 ? "quest.moved.trustUp" : "quest.moved.trustDown", { who: personName(r.mate) }));
  if (r.asker && r.giver) out.push(t(r.giver > 0 ? "quest.moved.trustUp" : "quest.moved.trustDown", { who: personName(r.asker) }));
  if (r.place && r.standing) out.push(t("quest.moved.place", { place: placeName(r.place), n: signed(r.standing) }));
  if (r.items?.in) out.push(t("quest.moved.itemIn"));
  if (r.items?.out) out.push(t("quest.moved.itemOut"));
  const marks = (r.marks || []).map((k: string) => (L.SKILL_NAMES as any)[k]?.[lang === "uk" ? "uk" : "en"]).filter(Boolean);
  if (marks.length) out.push(t("quest.moved.marks", { skills: marks.join(", ") }));
  return out;
}
function outcomeOf(r: any, ending: string): Outcome {
  const lines = [...(ending ? [ending] : [])];
  if (r.coins > 0) lines.push(t("quest.gotCoins", { n: r.coins }));
  if (r.coins < 0) lines.push(t("quest.lostCoins", { n: -r.coins }));
  if (r.jobPaid > 0) lines.push(t("quest.jobPaid", { n: r.jobPaid, who: personName(r.giver) }));
  if (r.dHp < 0) lines.push(t("enc.lostHp", { n: -r.dHp }));
  if (r.failed) lines.push(t("quest.failedNote"));
  lines.push(...questMoveLines(r, game().st.lang));
  if (r.xp > 0) lines.push(t("quest.xp", { n: r.xp }));
  if (r.minutes > 0) lines.push(t("quest.time", { time: L.durationWords(r.minutes, game().st.lang) }));
  if (r.clue) lines.push(t("quest.clue"));
  return { title: t(r.walked ? "quest.walked" : "quest.over"), lines };
}
/** An outcome's losses in words ("−1 health, −1 on a later roll"), as a choice shows them and as the receipt tells them. */
export function lossParts(loss: any, lang: string): { icon: LossIcon; text: string }[] {
  const out: { icon: LossIcon; text: string }[] = [];
  const add = (icon: LossIcon, text: string) => out.push({ icon, text });
  if (loss.hp) add("heart", t("quest.loss.hp", { n: loss.hp }));
  if (loss.mateHp) add("party", t("quest.loss.mateHp", { n: loss.mateHp }));
  if (loss.coins) add("coin", t("quest.lostCoins", { n: loss.coins }));
  if (loss.giver) add("wary", t("quest.loss.giver"));
  if (loss.bond) add("wary", t("quest.loss.bond"));
  if (loss.standing) add("people", t("quest.loss.standing"));
  if (loss.item) add("bag", t("quest.loss.item"));
  if (loss.minutes) add("clock", L.durationWords(loss.minutes, lang));
  if (loss.penalty) add("dice", t("quest.loss.penalty"));
  return out;
}
type LossIcon = "heart" | "party" | "coin" | "wary" | "people" | "bag" | "clock" | "dice";
/** The same as one line of words, for the receipt of a choice. */
export const lossWords = (loss: any, lang: string): string => lossParts(loss, lang).map((x) => x.text).join(", ");
// What a choice did, in words: the dice when it rolled, and what it cost or gave.
function receiptLines(rc: any): string[] {
  const out: string[] = [];
  if (rc.dice) out.push(t("quest.dice", { a: rc.dice[0], b: rc.dice[1], mod: rc.mod ? (rc.mod > 0 ? ` + ${rc.mod}` : ` − ${-rc.mod}`) : "", band: t(`quest.band.${rc.outcome}`) }));
  if (rc.cost?.coins) out.push(t("quest.paid", { n: rc.cost.coins }));
  const got = rc.got || {};
  if (got.coins > 0) out.push(t("quest.gotCoins", { n: got.coins }));
  const lost = lossWords(rc.loss || {}, game().st.lang);
  if (lost) out.push(t("quest.took", { what: lost }));
  return out;
}
/** What a roll's odds read as, from its modifier (land's 2d6 bands). */
export function rollWord(mod: number): string {
  const o = L.bandOdds(mod);
  const win = o.yesbut + o.full;
  return win > 0.65 ? t("enc.odds.good") : win > 0.35 ? t("enc.odds.even") : t("enc.odds.poor");
}
/** The invitation's title and words, by frame, in the page's language. */
export const inviteOf = (ps: any): { title: string; text: string } => {
  const { frame } = questPick(ps);
  const name = ps.for || ps.giver ? personName(ps.for || ps.giver) : ps.premise?.asker?.name || "";
  // a stranger on the road, or the one who posted a board contract, whose trouble the model has not told (yet, or at all)
  if (frame === "gen" && !(ps.for || ps.giver) && !(name && ps.premise?.trouble)) return { title: ps.premise?.title || t("quest.title.gen"), text: t(ps.board ? "quest.invite.board" : "quest.invite.road") };
  if (frame === "gen") return { title: ps.premise?.title || t("quest.title.gen"), text: t("quest.invite.gen", { name, trouble: ps.premise.trouble }) };
  return { title: t(`quest.title.${frame}`), text: t(`quest.invite.${frame}`, { name }) };
};
