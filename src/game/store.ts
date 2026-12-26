// The game's state in the page, and the clock. The rules live in plugins/land/plugin.js (src/shared/land.js is its byte copy, the same rules the
// headless run and the tests use): this module only runs `advance` four times a second with
// dt = real seconds * speed, keeps the page's copy of the world, saves it through the plugin, and asks the voice
// plugin for words during pauses. The model is never inside the clock: every voice call is a background
// promise, and the plain words that code already holds are shown first (the design notes sections 2 and 4).
import { useSyncExternalStore } from "react";
import * as L from "@/shared/land.js";
import { forgetFirstSteps } from "@/game/first-steps";
import * as V from "@/shared/voice.js";
import { battleOutcome, closeBattle, openBattle } from "@/game/battle";
import { showDice } from "@/game/dice";
import { call, MOCK } from "@/lib/api";
import { CATCH_UP, catchUpMinutes, parseStamp, runCatchUp } from "@/game/catch-up";
import { currentLang, setSkin, translate as t, refusal } from "@/lib/i18n";
import { moodOf, type Mood } from "@/lib/portrait";
import { clearBarks, ensureMateCards, mates, partyAfterEncounter, partyContract, partyEvents, partyTick, recentWords } from "@/game/party";
import { acceptQuest, designJob, openQuest, questMode } from "@/game/quest";
import { spice } from "@/game/heart";
import { leaveTown, town, townWalking } from "@/game/town";
import { closeDungeon, dungeon } from "@/game/dungeon";
import { heroSex } from "@/game/hero";
import { tripTo, type Trip } from "@/game/trip";
import { changesOf, snapParty, type Change } from "@/game/aftermath";

export interface Words {
  v?: number;
  province: { name: string; blurb: string } | null;
  places: Record<string, { name: string; words: string }>;
  people: Record<string, { name?: string; line?: string; card?: { look: string; manner: string; wants: string; secret?: string; speech?: string; fears?: string; backstory?: string } }>;
  band: { name: string; line: string } | null;
  party?: Record<string, { name: string; type: string; card: { look: string; manner: string; wants: string; secret?: string; speech?: string } }>;
  field?: Record<string, { level: number; text: string }>; // the field book's entries as a model worded them
}
export interface Toast { id: number; text: string; place?: string }
// `tone`: how it ended, for the colour of the outcome screen (win: a clean win, hard: won at a cost, loss, flee, calm: paid or hid)
export interface Outcome { title: string; lines: string[]; tone?: "win" | "hard" | "loss" | "flee" | "calm"; leave?: boolean; changes?: Change[] }
// `wait` and `quest` are a text quest's (src/game/quest.ts): waiting for its words, then playing it; `receipt`: what the last choice did
export interface Encounter { kind: string; t: number; phase: "choose" | "talk" | "battle" | "outcome" | "wait" | "quest"; text: string; line: string; outcome?: Outcome; talkWith?: string; toEnd: boolean; receipt?: string[]; site?: string }
export interface TalkLine { who: "me" | "them" | "note"; text: string; by?: string; } // `by`: the companion in the party chat
export type TalkIntent = "persuade" | "intimidate" | "deceive"; // land's TALK_INTENTS
export interface Talk { person: string; lines: TalkLine[]; busy: boolean; exchanges: number; options?: string[]; mood?: Mood; say?: string; deals?: number; id?: string; intent?: TalkIntent; ask?: string; flirt?: boolean; gift?: { base: string; taste: string }; job?: any; offered?: boolean; vibe?: number; said?: Record<string, number>; rich?: boolean; ended?: boolean; seek?: boolean } // `vibe`: this talk's mood, -5..5 in fractions (land's `talkVibe`), `said`: the tones and topics already heard in it, `rich`: the job on offer came from a fond or charmed giver, `ended`: the person ended the talk, `seek`: "Any trouble?" is on (the player is looking for work; without it the talk is just a talk); `job`: an errand the giver asked for in this talk, `offered`: one was already made here; `options`: the model's choices for the next line; `mood`: the person's look (src/lib/portrait.ts)
export interface Preview extends Trip { x: number; y: number }
export type Phase = "boot" | "none" | "making" | "ready" | "error";
export type SaveState = "saved" | "saving" | "error";
interface G {
  rev: number;
  phase: Phase;
  error: string;
  st: any;
  grid: any;
  words: Words;
  wordsPending: boolean;
  saveState: SaveState;
  toasts: Toast[];
  encounter: Encounter | null;
  talk: Talk | null;
  preview: Preview | null;
  selected: string | null;
  lastSpeed: number;
  tab: "place" | "hero" | "party" | "field" | "people" | "quests" | "chronicle" | "log" | "world"; // the section: Map, Hero, Party, the field book, and the Journal's pages (events "log", chronicle, quests, people, the world); the talk window is g.talk, not a section
  focus: string; // the person the People page puts first, chosen on a place's card
  sheetOf: string; // whose sheet the Party section shows: a companion ("c1")
  sheetTab: SheetTab; // the open tab of the Hero or Party section
  viewTab: SheetTab; // the open tab of someone else's window
  viewing: string | null; // a person of the world whose sheet is open in a window of its own
  guildOpen: boolean; // the guild's board is open
  campOpen: boolean; // the camp scene is open: the clock stands still while the player lays out the camp
  fastRest: boolean; // the player chose to skip the night: the rest runs at the top speed, once
  night: { how: string; ok: boolean; saw: boolean } | null; // what the camp being slept in was (for the morning card)
  morning: { pic: "hunt" | "empty" | "watch" | "morning" } | null; // the card that ends a camp night (not saved)
  memory: MemoryView | null; // the Journal's chronicle, from the memory plugin (null before the first read)
  worlds: WorldEntry[]; // the saved worlds, newest played first (the start screen's list)
  start: "list" | "new"; // the start screen's page: the list of worlds or the new world's form
  back: string; // the world the player left for the start screen ("" when none): "Back" opens it again
  world: any | null; // the world's skeleton (kingdoms, provinces' records, figures); null for a world of one province made before it
}
// A saved world as the land plugin's index lists it (`indexEntry` in plugins/land): older entries have only id, name, t, lang.
export interface WorldEntry { id: string; name: string; t: number; lang?: string; hero?: string; calling?: string; rank?: string; level?: number; dead?: boolean; archetype?: string; provinces?: number; kingdoms?: number }
export interface MemoryView { chapters: { id: string; week?: number; day: number; last?: number; label: string; text: string; plain?: boolean }[]; notes: { id: string; text: string; kind: string; pinned?: boolean }[]; deeds: number; people?: Record<string, BookPerson> }
/** A person's part of the memory, as the field book shows it (the memory plugin's `bookPeople`). */
export interface BookPerson { story: string; week: number; plain?: boolean; arcs: { from: number; to: number; label: string; facts: string[]; feel: string }[]; notes: { id: string; day: number; text: string; pinned?: boolean }[] }
export const MAX_EXCHANGES = 10; // a talk in an encounter; everyone else has patience instead (land: a day's for settled people, 15 lines and half a day's recovery for a companion)
// The world being played: its save id keys every plugin route. Several worlds live side by side;
// the one played last is remembered on the device and opened on load. A live binding: modules that import it read the
// current id at each call.
export let SAVE_ID = "w1";
const WORLD_KEY = "freemarch:world";
const SAVE_ID_RE = /^[a-z][a-z0-9]{0,19}$/;
export type SheetTab = "sheet" | "bag" | "profile" | "soul";
const EMPTY_WORDS: Words = { province: null, places: {}, people: {}, band: null };
const g: G = { rev: 0, phase: "boot", error: "", st: null, grid: null, words: EMPTY_WORDS, wordsPending: false, saveState: "saved", toasts: [], encounter: null, talk: null, preview: null, selected: null, lastSpeed: 1, tab: "place", sheetOf: "", sheetTab: "sheet", focus: "", viewTab: "sheet", viewing: null, guildOpen: false, campOpen: false, fastRest: false, night: null, morning: null, memory: null, worlds: [], start: "list", back: "", world: null };
const subs = new Set<() => void>();
let toastSeq = 0;
function emit(): void {
  g.rev++;
  subs.forEach((s) => s());
}
/** A redraw for modules beside the store (src/game/party.ts) that change `g.words`. */
export const notify = (): void => emit();
/** Called after every change of the game; for modules that watch the world without a page (src/game/haul.ts). */
export function onGameChange(cb: () => void): () => void {
  subs.add(cb);
  return () => subs.delete(cb);
}
export function useGame(): G {
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => g.rev,
    () => g.rev, // the view tests render on the server side of React
  );
  return g;
}
export const game = (): G => g;
const lang = () => currentLang();

// ---------- names: the model's words over the plain ones ----------
export const placeName = (id: string): string => g.words.places[id]?.name || L.placeById(g.st, id)?.name || "?";
export const placeWords = (id: string): string => {
  const p = L.placeById(g.st, id);
  return g.words.places[id]?.words || (p ? L.plainPlaceWords(g.st, g.grid, p, lang()) : "");
};
export const personName = (id: string): string => g.words.people[id]?.name || L.personById(g.st, id)?.name || "?";
export const personCard = (id: string) => {
  const p = L.personById(g.st, id);
  const plain = p ? L.plainCard(g.st, p, lang()) : null;
  const card = g.words.people[id]?.card;
  if (!card) return plain;
  // a card that Fill empty has only begun keeps the plain words under the fields it lacks
  return plain ? { ...plain, ...Object.fromEntries(Object.entries(card).filter(([, v]) => typeof v === "string" && v.trim())) } : card;
};
// the model's band words name the start province's band; another province's goes by its own
export const bandName = (): string => (L.bookKey(g.st, "band") === "band" && g.words.band?.name) || g.st.band.name;
// the model's province words name the world's start province; a province crossed into goes by its
// world record, which the DM's batches may have renamed since it was drawn
const awayFromStart = (): boolean => !!(g.world && g.st?.province?.id && g.st.province.id !== g.world.start);
export const provinceName = (): string =>
  awayFromStart() ? g.world.provinces.find((p: any) => p.id === g.st.province.id)?.name || g.st.province.name || "" : g.words.province?.name || g.st?.province?.name || "";
/** The log line of an event, with the model's names where they exist. */
export function eventLine(e: any): string {
  const st = g.st;
  const keep = new Map<string, string>();
  for (const p of st.places) {
    keep.set(p.id, p.name);
    p.name = placeName(p.id);
  }
  for (const n of st.people) {
    keep.set(n.id, n.name);
    n.name = personName(n.id);
  }
  const bn = st.band.name;
  st.band.name = bandName();
  const s = L.eventText(st, e, lang());
  for (const p of st.places) p.name = keep.get(p.id)!;
  for (const n of st.people) n.name = keep.get(n.id)!;
  st.band.name = bn;
  return s;
}

export const TOAST_MS = 6000; // how long a notice stays; the foot line of its tag runs down in the same time
export function toast(text: string, place?: string): void {
  const id = ++toastSeq;
  g.toasts = g.toasts.concat({ id, text, place }).slice(-3);
  setTimeout(() => {
    g.toasts = g.toasts.filter((x) => x.id !== id);
    emit();
  }, TOAST_MS);
}
export function dismissToast(id: number): void {
  g.toasts = g.toasts.filter((x) => x.id !== id);
  emit();
}

// ---------- saving: on pause, on events (at most every 10 s), at most every 90 s while walking ----------
let dirty = false;
let lastSave = 0;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saving = false;
let again = false; // a save asked for while one was running
let run: Promise<void> | null = null;
export function markDirty(urgent = false): void {
  dirty = true;
  if (urgent) return void saveNow();
  if (saveTimer) return;
  const wait = Math.max(0, lastSave + 10_000 - Date.now());
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void saveNow();
  }, wait);
}
/** Saves the world as it is now. Asked for while a save runs, it saves once more after it: that one carries an older
 *  state. The promise ends when the state of the moment of asking is stored, or a save failed (`g.saveState`). */
export function saveNow(): Promise<void> {
  if (!g.st) return Promise.resolve();
  if (saving) {
    again = true;
    return run ?? Promise.resolve();
  }
  run = saveLoop();
  return run;
}
async function saveLoop(): Promise<void> {
  do {
    again = false;
    await saveOnce();
  } while (again && g.st && g.saveState !== "error");
  run = null;
}
/** Before a route that works on the stored world and hands it back: false when the save failed. The stored world is then
 *  behind the page, and its answer would take back what the party did since. */
async function stored(): Promise<boolean> {
  await saveNow();
  return g.saveState !== "error";
}
async function saveOnce(): Promise<void> {
  const mine = epoch;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  saving = true;
  dirty = false;
  g.saveState = "saving";
  emit();
  try {
    const snap = JSON.parse(JSON.stringify(g.st));
    await call("PUT", `/land/saves/${SAVE_ID}/state`, { state: snap });
    if (mine !== epoch) return; // the world was left meanwhile: nothing here belongs to the one on screen
    g.saveState = "saved";
    lastSave = Date.now();
    savedT = snap.clock.t;
    stampClosed();
    void chronicleSoon();
    void memorySoon();
  } catch (e) {
    if (mine !== epoch) return;
    // nothing is lost (the state is here); the clock stops until a save works
    g.saveState = "error";
    dirty = true;
    g.st.speed = 0;
    toast(t("save.failed"));
  } finally {
    saving = false;
    // a change made while the save was running waits for the next one
    if (dirty && g.saveState !== "error") markDirty();
    emit();
  }
}
export const retrySave = (): Promise<void> => saveNow();

// ---------- the DM's chronicle (the design notes) ----------
// The land's DM makes facts inside the clock; after a save, once four have piled up or the oldest waiting is a world
// day old, the dm plugin words them into the world book in the background. Nothing waits for it and nothing is shown:
// a failed call files plain lines on the plugin's side, a lost one leaves the facts for the next save.
let chronicling = false;
let chronicled = -1; // the book's cursor as the plugin last said; -1 before the first answer
const factNo = (f: { id: string }): number => Number(String(f.id).slice(1)) || 0;
async function chronicleSoon(): Promise<void> {
  const facts: { id: string; t: number }[] = g.st?.dm?.facts || [];
  if (chronicling || !facts.length) return;
  const waiting = facts.filter((f) => factNo(f) > chronicled);
  if (!waiting.length) return;
  const oldest = Math.min(...waiting.map((f) => f.t));
  if (chronicled >= 0 && waiting.length < 4 && g.st.clock.t - oldest < 1440) return;
  chronicling = true;
  const mine = epoch;
  try {
    const r = await withTimeout(call<{ filed?: number; cursor?: number }>("POST", `/dm/${SAVE_ID}/chronicle`, {}), 60_000);
    if (mine !== epoch) return;
    if (typeof r.cursor === "number") chronicled = r.cursor;
    else if (r.filed === 0) chronicled = Math.max(...facts.map(factNo));
  } catch {
    // the facts wait for the next save
  } finally {
    chronicling = false;
  }
}
// ---------- the party's memory (the design notes) ----------
// After a save, in the background: the memory plugin files the log's new deeds and, when a span of the world has
// closed, its chapter and the notes of its talks (a few spans in a row when they wait); then vectors for what has none.
// Nothing waits for it: a failed call leaves everything for the next save.
let remembering = false;
let rememberedAt = 0;
const MEMORY_EVERY_MS = 15_000;
async function memorySoon(): Promise<void> {
  if (remembering || Date.now() - rememberedAt < MEMORY_EVERY_MS) return;
  remembering = true;
  rememberedAt = Date.now();
  const id = SAVE_ID; // a switch of worlds mid-way must not send the next calls to the other world
  try {
    let chapters = 0;
    let embed = 0;
    for (let i = 0; i < 3; i++) {
      const r = await withTimeout(call<{ chapter?: string | null; waiting?: boolean; embed?: number }>("POST", `/memory/${id}/sync`, {}), 60_000);
      if (r.chapter) chapters++;
      embed = r.embed || 0;
      if (!r.waiting) break;
    }
    if (embed > 0) await withTimeout(call("POST", `/memory/${id}/embed`, {}), 60_000).catch(() => undefined);
    if ((chapters || !g.memory) && id === SAVE_ID) await loadMemory();
  } catch {
    // the deeds and talks wait for the next save
  } finally {
    remembering = false;
  }
}
/** The Journal's chronicle, read again (when the Journal opens, and after a new chapter). */
export async function loadMemory(): Promise<void> {
  try {
    const mine = epoch;
    const memory = await call<MemoryView>("GET", `/memory/${SAVE_ID}`);
    if (mine !== epoch) return;
    g.memory = memory;
    emit();
  } catch {
    // the Journal shows the log alone
  }
}
/** A correction of the memory (the design notes "Corrections"): the memory plugin checks and keeps it; the Journal's
 *  view comes back with it. Throws when the plugin refuses. */
export async function editMemory(body: Record<string, unknown>): Promise<void> {
  const mine = epoch;
  const memory = await call<MemoryView>("POST", `/memory/${SAVE_ID}/edit`, body);
  if (mine !== epoch) return;
  g.memory = memory;
  emit();
}
/** The player's own note on an entry of the field book: kept in the save, read by nothing but the book. */
export function noteEntry(key: string, text: string): void {
  if (!g.st) return;
  if (L.setNote(g.st, key, text)) markDirty();
  emit();
}
/** An entry of the field book worded by a model, once for each level it reaches. `facts` are the plain lines the
 *  book already shows; they stay on the page whatever comes back. Asked at most once a session for a level that failed. */
const asked = new Set<string>();
export async function wordEntry(key: string, level: number, name: string, kind: string, facts: string[]): Promise<void> {
  const have = g.words?.field?.[key];
  const mark = `${epoch}|${key}|${level}`;
  if ((have && have.level >= level) || asked.has(mark)) return;
  asked.add(mark);
  const mine = epoch;
  try {
    const r = await call<{ text?: string }>("POST", `/voice/${SAVE_ID}/entry`, { key, level, name, kind, facts });
    if (!r.text || mine !== epoch) return;
    g.words = { ...g.words, field: { ...(g.words.field || {}), [key]: { level, text: r.text } } };
    emit();
  } catch {
    // the plain lines stay
  }
}
/** Save at once (a step of a text quest, src/game/quest.ts). */
export const saveSoon = (): void => markDirty(true);

// ---------- the clock ----------
let raf = 0;
let last = 0;
let acc = 0;
let notifyAt = 0;
let walkSave = 0;
// A panel over the map (a section, a talk, a person's sheet, the board, a town card, the menu) slows the world; the
// screen tells the store when one is open. Camp, a morning card and an encounter already stop the clock outright.
// Tune by feel: 1 would be the slowest playing speed.
const PANEL_SLOW = 0.25;
let panelOpen = false;
export function setPanelOpen(open: boolean): void {
  panelOpen = open;
}
const LOUD =new Set(["stuck", "done", "downed", "expired", "raid", "woke", "rank", "mateleft", "mateowed", "matewarn", "matewants", "refused", "debtpaid", "debtdefault", "tired", "spent", "overmarch", "collapsed", "hungry", "watchsaw", "sitefound", "tended", "waylaid", "rescued", "marchend", "campunseen", "guestask", "guestjoin", "guesthome", "guesthurt", "guestlost", "guestlate", "guestleft", "escortgo", "escortnight", "escortheld", "escorthome", "escortlost", "escortleft"]); // said aloud when they happen
function onEvents(events: any[]): void {
  for (const e of events) {
    if (e.k === "watchsaw" && g.night) g.night.saw = true;
    if (e.k === "woke" && g.night) {
      const n = g.night, p = g.st.party;
      g.night = null;
      g.morning = { pic: n.how === "hunt" && n.ok ? "hunt" : p.hungry || n.how === "skip" || !n.ok ? "empty" : n.saw ? "watch" : "morning" };
    }
    if (e.k === "found") toast(eventLine(e), e.a);
    else if (LOUD.has(e.k)) toast(eventLine(e));
    if (e.k === "guestask" && g.st.guestAsk) askGuest(g.st.guestAsk.id);
  }
  if (events.length) markDirty();
  partyEvents(events);
}
function frame(ts: number): void {
  raf = requestAnimationFrame(frame);
  const st = g.st;
  const dt = Math.min(0.5, (ts - last) / 1000);
  last = ts;
  if (!st || g.phase !== "ready") return;
  let changed = false;
  if (!st.party.rest) g.fastRest = false;
  if (st.speed > 0 && !st.pause && !st.dead && !g.encounter && g.saveState !== "error" && !townWalking() && !g.campOpen && !g.morning && !training && !working) { // a lesson or a stint: the server's world is on its way
    // a rest runs at the speed the player chose; only "Sleep until dawn" skips it at the top speed
    const rate = L.RULES.speeds[st.party.rest && g.fastRest ? L.RULES.speeds.length - 1 : st.speed];
    // under an open panel the world crawls: at most a fraction of the slowest speed, whatever the clock is set to
    // a skipped night is the exception: the party sleeps, there is nothing to read, and the inn's own card stays open after
    // the bed is taken, so the slow-down would turn the night into minutes of real time
    const skipping = !!st.party.rest && g.fastRest;
    acc += dt * (panelOpen && !skipping ? Math.min(rate, L.RULES.speeds[1]) * PANEL_SLOW : rate);
    const n = Math.floor(acc / L.RULES.substep) * L.RULES.substep;
    if (n > 0) {
      const out = L.advance(st, g.grid, Math.min(n, L.RULES.maxAdvance), { stopWhenWalkEnds: true, stopWhenRestEnds: true });
      acc = Math.min(acc - out.used, L.RULES.maxAdvance);
      changed = true;
      onEvents(out.events);
      // the party reached its destination (or got stuck): the clock stops there, as on the pause button, until the
      // player sends it on or presses play; a camp or an inn night that runs out stops it the same
      // way; a pause raised on the same step still opens
      if (out.walkEnded || out.restEnded) {
        acc = 0;
        pauseGame();
      }
      if (st.pause) openEncounter();
      else partyTick();
      if (st.party.path.length && Date.now() - walkSave > 90_000) {
        walkSave = Date.now();
        markDirty();
      }
    }
  } else acc = 0;
  // the page redraws at most four times a second while the clock runs (the map moves the markers itself)
  if (changed && ts - notifyAt >= 250) {
    notifyAt = ts;
    emit();
  }
}
/** World time that passes outside the speed-driven clock: the cells of a walk in a town (src/game/town.ts). */
export function passTime(minutes: number): void {
  const st = g.st;
  if (!st || st.pause || st.dead || g.encounter) return;
  const out = L.advance(st, g.grid, Math.min(minutes, L.RULES.maxAdvance));
  onEvents(out.events);
  if (st.pause) openEncounter();
  else partyTick();
  markDirty();
  emit();
}
/** The world changed by a step inside a dungeon (src/game/dungeon.ts): the events it wrote, a pause the minutes may have raised. */
export function worldChanged(events: any[]): void {
  const st = g.st;
  if (!st) return;
  onEvents(events);
  if (st.pause) openEncounter();
  else partyTick();
  markDirty();
  emit();
}
function startLoop(): void {
  if (raf) return;
  last = performance.now();
  raf = requestAnimationFrame(frame);
}
export function play(): void {
  if (!g.st || g.st.pause || g.encounter) return;
  g.st.speed = g.st.speed > 0 ? g.st.speed : g.lastSpeed;
  emit();
}
export function pauseGame(): void {
  if (!g.st) return;
  if (g.st.speed > 0) g.lastSpeed = g.st.speed;
  g.st.speed = 0;
  markDirty(true);
  emit();
}
export function setSpeed(n: number): void {
  if (!g.st || g.st.pause || g.encounter) return;
  L.setSpeed(g.st, n);
  if (n > 0) g.lastSpeed = g.st.speed;
  else markDirty(true);
  emit();
}
// no `document` in the view tests (test/encounter-view.test.tsx)
globalThis.document?.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (g.st && g.st.speed > 0) pauseGame();
    stampClosed();
  } else catchUp();
});

// ---------- the world while the screen is closed (src/game/catch-up.ts) ----------
// The stamp belongs to the saved state: it is written only when the page's clock equals the last saved clock, so a
// catch-up never runs from a state the server does not hold. While the page is shown it is refreshed, so time spent
// looking at a paused world is not counted as time away.
const stampKey = (): string => `freemarch:closed-at:${SAVE_ID}`;
let savedT: number | null = null;
function stampClosed(): void {
  if (!g.st || g.phase !== "ready" || savedT !== g.st.clock.t) return;
  try {
    localStorage.setItem(stampKey(), JSON.stringify({ seed: g.st.seed, t: g.st.clock.t, at: Date.now() }));
  } catch {
    // no storage: the world waits while the screen is closed, as before
  }
}
setInterval(() => {
  if (globalThis.document && !document.hidden) stampClosed();
}, CATCH_UP.stampEveryMs);
/** On load and on return to a hidden page: run the world for the time away (capped) and say what happened. */
function catchUp(): void {
  const st = g.st;
  if (!st || g.phase !== "ready" || st.pause || g.encounter) return;
  if (dungeon()) return stampClosed(); // nothing else runs while the party is underground (src/game/dungeon.ts)
  let stamp = null;
  try {
    stamp = parseStamp(localStorage.getItem(stampKey()));
  } catch {
    return;
  }
  const minutes = catchUpMinutes(stamp, st, Date.now(), L.RULES.substep);
  if (minutes <= 0) return stampClosed();
  const out = runCatchUp(L.advance, st, g.grid, minutes, L.RULES.maxAdvance);
  if (out.used <= 0) return;
  const n = out.events.length; // every event is a journal line
  toast(t(n ? "away.toast" : "away.quiet", { time: L.durationWords(out.used, lang()), n }));
  if (st.pause) openEncounter();
  markDirty(true);
  emit();
}

// ---------- travel ----------
/** While the party guards a caravan it goes where the wagon goes: true, and a notice says so. */
function withCaravan(): boolean {
  if (!g.st?.escort) return false;
  const said = t("escort.err.escorting");
  if (!g.toasts.some((x) => x.text === said)) toast(said); // every tap on the map comes here
  emit();
  return true;
}
export function previewTo(x: number, y: number): boolean {
  if (!g.st || g.st.pause || g.encounter) return false;
  if (withCaravan()) return false;
  const f = tripTo(g.st, g.grid, [x, y]);
  if (!f || !f.path.length) {
    g.preview = null;
    toast(f ? t("travel.here") : t("travel.cant"));
    emit();
    return false;
  }
  g.preview = { x, y, ...f };
  emit();
  return true;
}
export function clearPreview(): void {
  if (g.preview) {
    g.preview = null;
    emit();
  }
}
export function goPreview(): void {
  const p = g.preview;
  if (!p) return;
  g.preview = null;
  goTo(p.x, p.y);
}
export function goTo(x: number, y: number): void {
  if (!g.st || g.st.pause || g.encounter || withCaravan()) return;
  const r = L.travelTo(g.st, g.grid, x, y);
  if (!r.ok) {
    toast(r.error === "unreachable" ? t("travel.cant") : r.error === "collapsed" ? t("travel.collapsed") : t("travel.busy"));
    return void emit();
  }
  if (g.st.speed === 0) g.st.speed = g.lastSpeed;
  markDirty();
  emit();
}
export function goToPlace(id: string): void {
  const p = L.placeById(g.st, id);
  g.preview = null;
  if (p) goTo(p.x, p.y);
}
export function stopParty(): void {
  if (withCaravan()) return;
  L.stopParty(g.st);
  markDirty();
  emit();
}
export function select(id: string | null): void {
  g.selected = id;
  if (id) g.tab = "place";
  emit();
}
export function setTab(tab: G["tab"]): void {
  if (tab !== g.tab) g.sheetTab = "sheet";
  g.tab = tab;
  g.focus = "";
  emit();
}
/** The Journal's page of people, with `id` first when one is named. */
export function openPeople(id = ""): void {
  g.tab = "people";
  g.focus = id;
  emit();
}
/** The hero's own screens are the Hero section, a companion's the Party section; anyone else's open in a window. */
export function openSheet(who: string, tab: SheetTab = "sheet"): void {
  if (who === "hero") {
    g.tab = "hero";
    g.sheetTab = tab;
  } else if (L.companionsOf(g.st).some((c: any) => c.who === who)) {
    g.tab = "party";
    g.sheetOf = who;
    g.sheetTab = tab;
  } else {
    g.viewing = who;
    g.viewTab = tab;
  }
  emit();
}
export function setSheetTab(tab: SheetTab, window = false): void {
  if (window) g.viewTab = tab;
  else g.sheetTab = tab;
  emit();
}
export function setHeroProfile(field: "look" | "manner" | "wants" | "backstory", value: string): void {
  if (!g.st || (g.st.party.profile?.[field] || "") === value) return;
  g.st.party.profile = { ...(g.st.party.profile || {}), [field]: value };
  markDirty(true);
  emit();
}
export function closeSheetView(): void {
  g.viewing = null;
  emit();
}

// ---------- the inventory and the sheet (the functions behind the land routes; the snapshot saves what they change) ----------
export type KitMove =
  | { kind: "equip"; item: string; slot?: string }
  | { kind: "unequip"; slot: string }
  | { kind: "belt"; item: string; at: number | null }
  | { kind: "discard"; item: string }
  | { kind: "use"; item: string }
  | { kind: "set"; n: number };
/** `who`: a companion's id when the move is onto or off them; the belt and the bag are the party's. */
export function kitMove(m: KitMove, who = "hero"): void {
  if (!g.st || g.encounter) return;
  const mate = who !== "hero";
  const r: any = m.kind === "set" ? L.swapSet(g.st, m.n, who)
    : m.kind === "equip" ? (mate ? L.equipMate(g.st, who, m.item, m.slot ?? null) : L.equipItem(g.st, m.item, m.slot ?? null))
    : m.kind === "unequip" ? (mate ? L.unequipMate(g.st, who, m.slot) : L.unequipSlot(g.st, m.slot))
      : m.kind === "belt" ? L.beltItem(g.st, m.item, m.at, who)
        : m.kind === "discard" ? L.discardItem(g.st, m.item)
          : L.useItem(g.st, m.item, who);
  if (!r.ok) toast(refusal("hero.err", r.error));
  else {
    if (m.kind === "use") for (const e of r.events) toast(eventLine(e));
    onEvents(r.events);
    markDirty(true);
  }
  emit();
}
export function addPoint(attr: string, who = "hero"): void {
  if (!g.st || g.encounter) return;
  const r: any = L.spendPoint(g.st, attr, who);
  if (!r.ok) toast(refusal("hero.err", r.error));
  else markDirty(true);
  emit();
}
const PICK_ERRORS = ["rank", "already chosen", "bad perk", "pair unavailable"];
// A page snapshot cannot add a perk (`mergeSnapshot`), so the pick goes through its route, on a saved world.
export async function pickPerk(id: string, who = "hero"): Promise<void> {
  if (!g.st || g.encounter) return;
  if (who !== "hero") {
    // a companion's picks travel with the snapshot, like the rest of their sheet
    const r: any = L.choosePerk(g.st, id, who);
    if (!r.ok) toast(PICK_ERRORS.includes(r.error) ? t(`hero.err.${r.error}` as "hero.err.rank") : t("hero.err.failed"));
    else markDirty(true);
    emit();
    return;
  }
  try {
    const mine = epoch;
    if (!(await stored()) || mine !== epoch) return;
    const r = await call<{ state: any }>("POST", `/land/saves/${SAVE_ID}/perk`, { id });
    if (mine !== epoch) return;
    g.st.party.sheet.perks = r.state.party.sheet.perks;
  } catch (e) {
    const why = e instanceof Error ? e.message : "";
    toast(PICK_ERRORS.includes(why) ? t(`hero.err.${why}`) : t("hero.err.failed"));
  }
  emit();
}

// A world active from the Hero screen: land checks the rank and the wait, keeps the effect with its end time,
// and the snapshot carries the record (`perkUsed`, `perkFx`, `readLand`, `recalled`).
export function applyWorldActive(id: string): void {
  if (!g.st || !g.grid || g.encounter) return;
  const r: any = L.useWorldActive(g.st, g.grid, id);
  if (!r.ok) toast(t(r.error === "cooldown" ? "hero.err.cooldown" : r.error === "not_now" ? "hero.err.not_now" : r.error === "paused_by_event" ? "hero.err.paused_by_event" : r.error === "dead" ? "hero.err.dead" : "hero.err.failed"));
  else {
    const used = r.events.find((e: any) => e.k === "perkused");
    if (used) toast(eventLine(used));
    onEvents(r.events);
    markDirty(true);
  }
  emit();
}

// A face is bound once and a snapshot cannot change it, so the player's other choice goes through its route.
export async function chooseFace(personId: string, face: string): Promise<boolean> {
  if (!g.st || g.encounter) return false;
  try {
    const mine = epoch;
    if (!(await stored()) || mine !== epoch) return false;
    await call("POST", `/land/saves/${SAVE_ID}/face`, { person: personId, face });
    if (mine !== epoch) return false;
    L.chooseLook(g.st, personId, face);
  } catch {
    toast(t("hero.err.failed"));
    return false;
  }
  emit();
  return true;
}
// A lesson at the guild: a page snapshot cannot raise a rank either, so it goes through its route. Days pass.
let training = false;
export async function learnSkill(skill: string, who = "hero"): Promise<void> {
  if (!g.st || g.encounter || training) return;
  training = true;
  try {
    g.st.speed = 0;
    const mine = epoch;
    if (!(await stored()) || mine !== epoch) return;
    const r = await call<{ state: any; events?: any[] }>("POST", `/land/saves/${SAVE_ID}/train`, { skill, who });
    if (mine !== epoch) return; // the lesson stays with the world it was taken in
    g.st = r.state;
    g.st.speed = 0;
    savedT = g.st.clock.t;
    const events = r.events || [];
    const learned = events[events.length - 1];
    if (learned && !LOUD.has(learned.k)) toast(eventLine(learned));
    onEvents(events);
  } catch (e) {
    const why = e instanceof Error ? e.message : "";
    const known = ["bad skill", "paused_by_event", "busy", "not_here", "at max", "no_coins", "training_interrupted", "no_one"];
    toast(t((known.includes(why) ? `hero.err.${why}` : "hero.err.failed") as "hero.err.failed"));
  } finally {
    // the early return for a world that changed mid-lesson skipped this, and lessons stayed blocked until a reload
    training = false;
    emit();
  }
}

// An odd job in a settlement (`RULES.work` in plugins/land): one stint a day, its hours pass on the
// server and a die roll sets the pay, so it goes through its route as a lesson does.
let working = false;
export const isWorking = (): boolean => working;
const WORK_ERRORS = ["bad_job", "dead", "paused_by_event", "busy", "not_here", "worked_today", "closed", "work_interrupted"];
export const workErr = (why: string): string =>
  t((WORK_ERRORS.includes(why) ? `work.err.${why}` : "work.err.failed") as "work.err.failed", { from: L.RULES.work.open[0], to: L.RULES.work.open[1] });
export async function doWork(job: string, ask: boolean): Promise<void> {
  if (!g.st || g.encounter || working) return;
  working = true;
  emit();
  try {
    g.st.speed = 0;
    const mine = epoch;
    if (!(await stored()) || mine !== epoch) return;
    const r = await call<{ state: any; events?: any[] }>("POST", `/land/saves/${SAVE_ID}/work`, { job, ask });
    if (mine !== epoch) return; // the stint stays with the world it was worked in
    g.st = r.state;
    g.st.speed = 0;
    savedT = g.st.clock.t;
    const events = r.events || [];
    const done = events.find((e: any) => e.k === "work");
    if (done) toast(eventLine(done));
    onEvents(events);
  } catch (e) {
    toast(workErr(e instanceof Error ? e.message : ""));
  } finally {
    working = false;
    emit();
  }
}

// ---------- rest (the rules are camp and lodge in plugins/land/plugin.js) ----------
/** The inn's price where the party stands, or null when there is no inn here (only towns and villages have one). */
export function innHere(): { place: string; cost: number } | null {
  if (!g.st) return null;
  const at = L.placeAtCell(g.st, g.st.party.at[0], g.st.party.at[1]);
  const cost = at ? L.innPrice(g.st, at) : null;
  return at && cost != null ? { place: at.id, cost } : null;
}
export const isNight = (t: number): boolean => {
  const h = L.clockOf(t).hour;
  return h >= L.RULES.nightStart || h < L.RULES.nightEnd;
};
function rested(r: { ok: boolean; error?: string; events?: any[] }): void {
  if (!r.ok) {
    toast(refusal("rest.err", r.error));
    return void emit();
  }
  g.preview = null;
  onEvents(r.events || []);
  if (g.st.speed === 0) g.st.speed = g.lastSpeed; // the clock must run for the rest to pass
  markDirty(true);
  emit();
}
/** The camp scene: the clock stands still while the party lays out its camp. */
export function camp(): void {
  if (!g.st || g.st.pause || g.encounter || g.st.dead || g.st.party.rest || withCaravan()) return;
  g.campOpen = true;
  emit();
}
/** Run the rest on to its end at the top speed (the HUD's skip; the scene's "Sleep until dawn" does the same at its start). */
export function skipRest(): void {
  if (!g.st || !g.st.party.rest) return;
  g.fastRest = true;
  if (g.st.speed === 0) g.st.speed = g.lastSpeed;
  emit();
}
/** Close the card that ends a camp night. */
export function dismissMorning(): void {
  if (!g.morning) return;
  g.morning = null;
  emit();
}
export function closeCamp(): void {
  if (!g.campOpen) return;
  g.campOpen = false;
  emit();
}
export interface CampPlan { hours: number | null; meal: "auto" | "provisions" | "hunt" | "skip"; fast: boolean }
/** Make camp as the scene chose: the night's length, the supper, and whether the night is skipped at the top speed. */
export function startCamp(plan: CampPlan): void {
  if (!g.st || g.st.pause || g.encounter) return;
  const r = L.campParty(g.st, plan.hours);
  if (!r.ok) return rested(r);
  const m = L.supper(g.st, g.grid, plan.meal);
  const meal = (m as { meal?: { how: string; ok: boolean; fallback?: boolean; fed?: boolean } }).meal;
  // a hunt that missed and fell back on the rations was an ordinary supper (a short one leaves the party hungry)
  g.night = meal?.fallback ? { how: "provisions", ok: meal.fed !== false, saw: false } : { how: meal?.how ?? plan.meal, ok: meal ? meal.ok : true, saw: false };
  g.campOpen = false;
  g.fastRest = plan.fast;
  rested({ ok: true, events: [...(r.events || []), ...(m.ok ? m.events || [] : [])] });
}
/** What a night would give, played on a copy: the wake-up time, the bars and whether anything stops it (not the dice). */
export function campPreview(plan: CampPlan): { until: number; stamina: number; hp: number } | null {
  if (!g.st || !g.grid) return null;
  const copy = JSON.parse(JSON.stringify(g.st));
  copy.band.cooldown = 1e9; // a preview never meets the band
  const r = L.campParty(copy, plan.hours);
  if (!r.ok) return null;
  L.supper(copy, g.grid, plan.meal);
  const until = copy.party.rest.until;
  let left = until - copy.clock.t;
  while (left > 0) {
    const out = L.advance(copy, g.grid, Math.min(left, L.RULES.maxAdvance));
    if (out.used <= 0) break;
    left -= out.used;
  }
  return { until, stamina: Math.round(copy.party.stamina), hp: copy.party.hp };
}
/** Give one of the camp's jobs to a person of the party ("hero" or a companion's `who`), or free it (null); the jobs travel
 *  with the party's snapshot. */
export function assignJob(job: string, who: string | null): string | null {
  if (!g.st) return "no_world";
  const r = L.assignJob(g.st, job, who);
  if (!r.ok) return r.error ?? "error";
  markDirty();
  emit();
  return null;
}
export function lodge(): void {
  if (!g.st || g.st.pause || g.encounter) return;
  rested(L.lodge(g.st));
  // a night in a bed is skipped at the top speed, as "Sleep until dawn" is at camp; at 1x it crawled in 5-minute steps
  // for a minute and a half of real time. A raid or an event still stops it.
  if (g.st.party.rest) g.fastRest = true;
}
/** Buy party rations at the inn or tavern where the party stands (land's `buyRations`): `n`, clamped to what the party
 *  can carry and pay for. Returns the error key, or null. */
export function buyRations(n: number): string | null {
  if (!g.st || g.st.pause || g.encounter) return "paused_by_event";
  const r = L.buyRations(g.st, n);
  if (!r.ok) {
    toast(refusal("rations.err", r.error));
    emit();
    return r.error ?? "error";
  }
  onEvents(r.events || []);
  markDirty();
  emit();
  return null;
}
/** What the party's food looks like now: rations, the cap, days of food for everyone, mouths and the price. */
export function rationsInfo(): { have: number; cap: number; days: number; heads: number; price: number } | null {
  if (!g.st) return null;
  return { have: L.rationsOf(g.st), cap: L.rationCap(g.st), days: L.rationDays(g.st), heads: L.partyHeads(g.st), price: L.RULES.rations.price };
}
/** A wash at a bathhouse (land's `bathe`): a short rest of the inn's kind. */
export function bathe(): void {
  if (!g.st || g.st.pause || g.encounter) return;
  rested(L.bathe(g.st));
}
/** Get up before the rest runs out (`wakeParty`: the "woke" line, like a rest that ends). */
export function wake(): void {
  if (!g.st || !g.st.party.rest) return;
  g.fastRest = false;
  const r = L.wakeParty(g.st);
  if (r.ok) onEvents(r.events || []);
  // the rest is over: the clock stops, as when a night runs out
  pauseGame();
}

// ---------- the guild ----------
export function openGuild(): void {
  g.guildOpen = true;
  emit();
}
export function closeGuild(): void {
  g.guildOpen = false;
  emit();
}
export function takeContract(id: string): void {
  const r = L.takeContract(g.st, id);
  if (!r.ok) toast(refusal("guild.err", r.error));
  else {
    markDirty();
    const c = g.st.guild.board.find((x: any) => x.id === id);
    partyContract(c ? placeName(c.target) : "");
  }
  emit();
}
export function dropContract(id: string): void {
  const r = L.dropContract(g.st, id);
  if (r.error === "escorting") toast(t("escort.err.escorting"));
  markDirty();
  emit();
}
/** Answer a refused payment. The lines say what came of it: the window shows them, a toast would hide under it. */
export function settleJob(id: string, choice: "half" | "press" | "leave"): string[] {
  const r: any = L.settleContract(g.st, id, choice);
  if (!r.ok) {
    toast(refusal("guild.err", r.error));
    emit();
    return [];
  }
  const lines: string[] = r.events.map(eventLine);
  showDice(r.roll);
  markDirty(true);
  partyEvents(r.events);
  emit();
  return lines;
}
export const canTakeWork = (): boolean => {
  const town = L.placeById(g.st, g.st.guild.place);
  return Math.max(Math.abs(g.st.party.at[0] - town.x), Math.abs(g.st.party.at[1] - town.y)) === 0;
};

/** A rules step a screen asked for (the party's): its events are worded and saved, or its reason shown. */
export function applyStep(r: { ok: boolean; error?: string; events?: any[] }, errKey: string): boolean {
  if (!r.ok) toast(refusal(errKey, r.error));
  else {
    for (const e of r.events || []) if (e.k !== "skillup" && !LOUD.has(e.k)) toast(eventLine(e));
    onEvents(r.events || []);
    markDirty(true);
    showDice((r as any).roll);
  }
  emit();
  return r.ok;
}

// ---------- people and talk ----------
/** The companion this person is, when they walk with the hero. */
export const mateByPerson = (personId: string): { who: string; id: string; name: string; type: string } | null =>
  (g.st && (L.companionsOf(g.st) as { who: string; id: string; name: string; type: string }[]).find((c) => c.id === personId)) || null;
export function canTalk(personId: string): boolean {
  const p = L.personById(g.st, personId);
  if (!p) return false;
  if (mateByPerson(personId)) return true; // those who walk with the hero are always within earshot
  if (!p.place) return false; // a person met on the road is no longer here; talks in an encounter go through openTalk(id, true)
  const pl = L.placeById(g.st, p.place);
  return Math.max(Math.abs(g.st.party.at[0] - pl.x), Math.abs(g.st.party.at[1] - pl.y)) <= 1;
}
export const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
async function ensureCard(personId: string): Promise<void> {
  const p = L.personById(g.st, personId);
  if (!p || p.level === "card") return;
  const mine = epoch;
  try {
    await saveNow(); // the plugin reads the stored world, and this person may be new in it
    if (mine !== epoch) return;
    const r = await withTimeout(call<{ card?: any; plain?: boolean }>("POST", `/voice/${SAVE_ID}/card`, { person: personId }), 40_000);
    if (r.card && mine === epoch) {
      g.words.people[personId] = { ...(g.words.people[personId] || {}), card: r.card };
      p.level = "card";
      markDirty();
      emit();
    }
  } catch {
    // the plain card stays
  }
}
// A townsman's own trouble: while theirs is still the catalogue's, the talk that opens asks the
// voice for one of their own; land checks it and keeps the catalogue's when the call fails. A line said meanwhile waits
// for it, so the talk tells one trouble.
const troubleAsks = new Map<string, Promise<void>>();
function askTrouble(personId: string): void {
  if (troubleAsks.has(personId) || !L.troubleDue(g.st, personId)) return;
  const before = L.personById(g.st, personId)?.folk?.premise?.id;
  const mine = epoch;
  const run = (async () => {
    let got: any = null;
    try {
      await saveNow(); // the plugin reads the stored world
      const r = await withTimeout(call<{ trouble?: any }>("POST", `/voice/${SAVE_ID}/trouble`, { person: personId }), 25_000);
      got = r.trouble || null;
    } catch {
      got = null;
    }
    // a trouble that changed meanwhile (helped, an errand closed) is left alone, and so is another world's person
    if (mine !== epoch) return;
    if (L.personById(g.st, personId)?.folk?.premise?.id !== before) return;
    L.setFolkTrouble(g.st, personId, got);
    markDirty();
    emit();
  })().finally(() => {
    if (troubleAsks.get(personId) === run) troubleAsks.delete(personId);
  });
  troubleAsks.set(personId, run);
}
// ---------- a guest seen to a place ----------
// The model gives the name and the story of the one who asks, once; land checks them and keeps the table's otherwise.
const guestAsks = new Set<string>();
function askGuest(id: string): void {
  if (guestAsks.has(id)) return;
  guestAsks.add(id);
  const mine = epoch;
  void (async () => {
    try {
      await saveNow(); // the plugin reads the stored world
      const r = await withTimeout(call<{ guest?: any }>("POST", `/voice/${SAVE_ID}/guest`, { guest: id }), 25_000);
      if (mine !== epoch || !r.guest || !L.tellGuest(g.st, id, r.guest)) return;
      if (g.encounter?.kind === "guest" && g.st.pause?.guest?.id === id) g.encounter.text = L.guestStory(g.st.pause.guest, lang());
      markDirty();
      emit();
    } catch {
      /* the table's name and story stay */
    }
  })();
}
/** Take along the one who asks for company in this settlement. */
export function takeGuestAlong(): void {
  applyStep(L.takeGuest(g.st) as any, "guest.err");
}
/** Part with the guest before the end of the way. */
export function partWithGuest(): void {
  applyStep(L.dropGuest(g.st) as any, "guest.err");
}
// ---------- a caravan guarded for pay ----------
/** Set out with a caravan: `id` is the guild's contract, or the caravan met on the road. The party leaves the town and
 *  the map shows it on its way, with the clock running, as after any "Go". */
export function setOutEscort(id: string): void {
  if (!g.st || !g.grid || g.encounter) return;
  if (!applyStep(L.startEscort(g.st, g.grid, id) as any, "escort.err")) return;
  g.preview = null;
  g.night = null; // a camp broken up to go with the wagon has no morning card
  g.fastRest = false;
  g.guildOpen = false;
  g.selected = null;
  g.tab = "place";
  if (town()) leaveTown();
  if (g.st.speed === 0) g.st.speed = g.lastSpeed;
  emit();
}
/** Leave the caravan on its way: the job is lost. */
export function leaveEscort(): void {
  if (!g.st || g.encounter) return;
  applyStep(L.leaveEscort(g.st) as any, "escort.err");
}
/** Show the pause a button of the page has just opened (a townsman's help quest). */
export function openPause(): void {
  if (g.st.pause && !g.encounter) openEncounter();
  emit();
}
// The person's look now: code's pick from the standing, the last tone word and whether they have a trouble to be helped with.
function moodNow(p: any, tone?: string, topic?: string): Mood {
  const drawn = !L.minorOf(p) && (L.loverOf(p) || L.drawnTo(p.bond));
  return moodOf({ tier: L.standingOf(p.bond).tier, tone, topic, drawn, trouble: p.role === "townsfolk" && !L.helpBlock(g.st, p.id) });
}
export function openTalk(personId: string, inEncounter = false): void {
  const p = L.personById(g.st, personId);
  if (!p || (!inEncounter && !canTalk(personId))) return;
  p.met = true;
  L.greet(g.st, personId);
  const mate = mateByPerson(personId);
  const hello = mate ? t("talk.mateHello") : L.plainTalk(g.st, p, "hello", lang());
  g.talk = { person: personId, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, lines: [{ who: "them", text: hello }], busy: false, exchanges: 0, vibe: L.vibeStart(g.st, personId), said: {}, mood: moodNow(p), ...(!mate && L.hasShop(p) ? { say: t(`trade.say.open.${p.folk.kind}`) } : {}) };
  if (!inEncounter) {
    const met: any = L.meetVow(g.st, personId); // "I will be back": they are
    onEvents(met.events);
    vowNotes(personId, met);
  }
  markDirty();
  emit();
  // a companion keeps one card for the party chat, the Profile and this talk
  if (mate) void ensureMateCards();
  else void ensureCard(personId);
  if (!mate && p.role === "townsfolk") askTrouble(personId);
}
/** Take the errand the giver asked for in this talk: land checks it and keeps the record. */
export function takeTalkJob(): void {
  const tk = g.talk;
  if (!tk?.job) return;
  const r: any = L.takeJob(g.st, tk.person, tk.job, !!tk.rich, questMode());
  if (!applyStep(r, "job.err")) return;
  // a layered job's quest is designed now, while the party walks to the village
  void designJob();
  tk.job = undefined;
  tk.lines.push({ who: "note", text: eventLine(r.events[0]) });
  emit();
}
// The hand-in of a layered job in this talk: land pays with the reward picked ("" is the coins) and the talk
// shows what came of it.
function handIn(tk: any, reward: string): void {
  const h: any = L.handInJob(g.st, tk.person, reward);
  if (!h.ok) return;
  onEvents(h.events || []);
  for (const e of h.events || []) {
    const line = eventLine(e);
    if (line) tk.lines.push({ who: "note", text: line });
  }
  if (h.reward === "stay" || h.reward === "debt") tk.lines.push({ who: "note", text: t(`job.reward.${h.reward}` as "job.reward.stay") });
  markDirty();
}
/** The talk's "hand in" button: the party says it is back and the giver answers and pays. A talk with no line left
 *  hands it in at once, for the coins. */
export function handInTalk(): void {
  const tk = g.talk;
  if (!tk || tk.busy || !L.handInOffer(g.st, tk.person)) return;
  const j = g.st.job;
  if (talkDone(tk)) {
    handIn(tk, "");
    emit();
    return;
  }
  void sendTalk(t("talk.handInSay", { what: j.title }), "");
}
/** Give up the errand on hand. */
export function dropTalkJob(): void {
  applyStep(L.dropJob(g.st) as any, "job.err");
}
/** Begin the errand now, standing in its village. */
export function startTalkJob(): void {
  if (!applyStep(L.startJob(g.st) as any, "job.err")) return;
  openPause();
}
export function closeTalk(): void {
  // the person keeps a line or two about it; a failed call leaves the plain one for their next talk
  const tk = g.talk, st = g.st;
  if (tk?.id && tk.exchanges > 0) void call<{ found?: any }>("POST", `/voice/${SAVE_ID}/recap`, { person: tk.person, talk: tk.id })
    .then((r) => {
      // a promise or a saying the person keeps, found in the hero's own words (passes A4 and B25)
      if (!r?.found || g.st !== st) return;
      const kept: any = L.noteWords(st, tk.person, r.found);
      onEvents(kept.events);
      for (const e of kept.events) toast(eventLine(e));
      markDirty(true);
      emit();
    })
    .catch(() => undefined);
  g.talk = null;
  emit();
}

// ---------- trade: the deal is the rules' (`buyOffer`, `sellItem`, `haggleShop`); the trader's lines are plain words from code ----------
const SAY_VARIANTS = 2;
function trader(): { tk: Talk; id: string } | null {
  const tk = g.talk;
  if (!g.st || !tk || g.encounter || tk.person === PARTY_TALK || !L.hasShop(L.personById(g.st, tk.person))) return null;
  return { tk, id: tk.person };
}
function tradeSay(tk: Talk, what: string): void {
  tk.deals = (tk.deals || 0) + 1;
  tk.say = t(`trade.say.${what}${what === "bought" || what === "sold" ? `.${tk.deals % SAY_VARIANTS}` : ""}`);
  emit();
}
export function tradeBuy(offer: number | string): void {
  const x = trader();
  if (!x) return;
  const r: any = L.buyOffer(g.st, x.id, offer);
  tradeSay(x.tk, applyStep(r, "trade.err") ? "bought" : r.error === "no_coins" ? "broke" : "no");
}
export function tradeSell(item: string): void {
  const x = trader();
  if (!x) return;
  const r: any = L.sellItem(g.st, item, x.id);
  tradeSay(x.tk, applyStep(r, "trade.err") ? "sold" : r.error === "no_cash" ? "poor" : "no");
}
// Mending and a paid healer: a smith mends one piece or all the purse covers; a priest or a herbalist treats
// the party's untreated injuries.
export function tradeRepair(item?: string): void {
  const x = trader();
  if (!x) return;
  const r: any = L.repairItems(g.st, x.id, item ?? null);
  tradeSay(x.tk, applyStep(r, "trade.err") ? "repaired" : r.error === "no_coins" ? "broke" : "no");
}
/** Buy the party's whetstone from a smith: once, for a few coins. */
export function tradeWhetstone(): void {
  const x = trader();
  if (!x) return;
  const r: any = L.buyWhetstone(g.st, x.id);
  tradeSay(x.tk, applyStep(r, "trade.err") ? "whetstone" : r.error === "no_coins" ? "broke" : "no");
}
export function tradeTreat(): void {
  const x = trader();
  if (!x) return;
  const r: any = L.payHealer(g.st, x.id);
  tradeSay(x.tk, applyStep(r, "trade.err") ? "healed" : r.error === "no_coins" ? "broke" : "no");
}
export function tradeHaggle(): void {
  const x = trader();
  if (!x) return;
  const r: any = L.haggleShop(g.st, x.id);
  if (!applyStep(r, "trade.err")) return;
  x.tk.mood = r.won ? "warm" : "wary";
  tradeSay(x.tk, r.won ? "won" : "lost");
}

// ---------- trade in lots: the province's goods by the sack and the cart ----------
export function tradeLots(placeId: string, good: string, n: number, side: "buy" | "sell"): void {
  if (!g.st) return;
  applyStep(L.tradeLots(g.st, placeId, good, n, side) as any, "lots.err");
}
export function tradeCart(side: "buy" | "sell"): void {
  if (!g.st) return;
  applyStep(L.tradeCart(g.st, side) as any, "lots.err");
}
// the party's money in the province
export function investWork(placeId: string, work: string): void {
  if (!g.st) return;
  applyStep(L.investWork(g.st, placeId, work) as any, "stakes.err");
}
export function tradeShare(placeId: string, to: string, side: "in" | "out"): void {
  if (!g.st) return;
  applyStep(L.tradeShare(g.st, placeId, to, side) as any, "stakes.err");
}
export function tradePlot(placeId: string, side: "buy" | "sell"): void {
  if (!g.st) return;
  applyStep(L.tradePlot(g.st, placeId, side) as any, "stakes.err");
}
// what stands on the plot, its store, and a road the party pays for
export function plotBuild(placeId: string, kind: string): void {
  if (!g.st) return;
  applyStep(L.plotBuild(g.st, placeId, kind) as any, "stakes.err");
}
export function plotStore(placeId: string, good: string, n: number, side: "put" | "take"): void {
  if (!g.st) return;
  applyStep(L.plotStore(g.st, placeId, good, n, side) as any, "stakes.err");
}
export function openRoad(placeId: string, to: string): void {
  if (!g.st || !g.grid) return;
  applyStep(L.openRoad(g.st, g.grid, placeId, to) as any, "stakes.err");
}
export function payDues(placeId: string): void {
  if (!g.st) return;
  applyStep(L.payDues(g.st, placeId) as any, "stakes.err");
}

// ---------- the party chat: the companions answer the leader; who answers first is code's choice ----------
export const PARTY_TALK = "party";
export const PARTY_EXCHANGES = 10;
export function openParty(): void {
  if (!g.st || g.encounter || g.st.pause || g.st.dead) return;
  const tk: Talk = { person: PARTY_TALK, lines: [], busy: true, exchanges: 0, options: [] };
  g.talk = tk;
  clearBarks();
  emit();
  void ensureMateCards();
  // someone speaks first, with choices for the leader; without a model the leader starts from the plain choices
  const ms = mates();
  const first = ms.length ? ms[Math.floor(Math.random() * ms.length)].who : null; // nobody is asked: anyone may start
  void withTimeout(call<{ lines?: { who: string; text: string }[]; options?: string[] }>("POST", `/voice/${SAVE_ID}/party`, { open: true, mates: ms, first, recent: recentWords() }), 30_000)
    .then((r) => {
      if (g.talk !== tk) return;
      for (const l of r.lines || []) tk.lines.push({ who: "them", by: l.who, text: l.text });
      tk.options = r.options || [];
    })
    .catch(() => undefined)
    .finally(() => {
      if (g.talk !== tk) return;
      tk.busy = false;
      emit();
    });
}
export async function sendParty(text: string): Promise<void> {
  const tk = g.talk;
  if (!tk || tk.person !== PARTY_TALK || tk.busy || tk.exchanges >= PARTY_EXCHANGES) return;
  const said = text.trim().slice(0, 300);
  if (!said) return;
  const ms = mates();
  const history = tk.lines.filter((l) => l.who !== "note").slice(-8).map((l) => ({ who: l.who === "me" ? "me" : l.by || "", text: l.text }));
  tk.lines.push({ who: "me", text: said });
  tk.busy = true;
  emit();
  const first = V.firstSpeaker(said, ms, history);
  let lines: { who: string; text: string }[] | null = null;
  tk.options = [];
  try {
    const r = await withTimeout(call<{ lines?: { who: string; text: string }[]; options?: string[]; plain?: boolean }>("POST", `/voice/${SAVE_ID}/party`, { text: said, mates: ms, first, history, recent: recentWords() }), 30_000);
    lines = r.lines && r.lines.length ? r.lines : null;
    tk.options = r.options || [];
  } catch {
    // a late or failed answer: the plain line
  }
  if (g.talk !== tk) return;
  for (const l of lines || V.plainParty(first, ms, lang(), tk.exchanges)) tk.lines.push({ who: "them", by: l.who, text: l.text });
  tk.exchanges++;
  tk.busy = false;
  emit();
}
// ---------- social checks in talk ----------
/** An intent's state for the person in the talk: whether it may be armed now, why not, the odds and what weighs in them. */
export interface TalkWant { k: string; n?: number; base?: string }
/** What the armed intent may ask of this person for real; nothing armed, nothing to ask. */
export function asksNow(): TalkWant[] {
  const tk = g.talk;
  return tk?.intent && tk.person !== PARTY_TALK ? (L.talkAsks(g.st, tk.person, tk.intent) as TalkWant[]) : [];
}
export function setAsk(k: string | undefined): void {
  const tk = g.talk;
  if (!tk) return;
  tk.ask = k && asksNow().some((x) => x.k === k) ? k : undefined;
  emit();
}
/** A promised thing or sum of this talk's person: what it is, why it cannot be given now, or null when none is owed. */
export function vowInfo(id: string): { v: any; block: string | null } | null {
  const v: any = L.vowOf(g.st, id);
  return v ? { v, block: L.vowBlock(g.st, id) } : null;
}
export function vowText(v: any): string {
  return v.k === "pay" ? t("vow.pay", { n: v.n }) : v.k === "bring" ? t("vow.bring", { what: L.itemName(v.base, lang()).toLowerCase() }) : t("vow.back");
}
export function payVow(id: string): void {
  const r: any = L.payVow(g.st, id);
  if (!r.ok) return void toast(refusal("vow.err", r.error));
  onEvents(r.events || []);
  vowNotes(id, r);
  markDirty(true);
  emit();
}
function vowNotes(id: string, r: any): void {
  const tk = g.talk;
  if (!tk || tk.person !== id || !r.events.length) return;
  for (const e of r.events) tk.lines.push({ who: "note", text: eventLine(e) });
  tk.lines.push({ who: "note", text: stakeLine(id, r.steps || null) });
}
export function intentInfo(intent: TalkIntent): { block: string | null; tenths: number; parts: { k: string; n: number }[] } {
  const tk = g.talk;
  if (!tk || tk.person === PARTY_TALK) return { block: "no_one", tenths: 0, parts: [] };
  const block = tk.ended ? "ended" : L.talkCheckBlock(g.st, tk.person, intent);
  const { odds } = L.talkOdds(g.st, tk.person, intent, tk.vibe || 0, tk.intent === intent ? tk.ask : undefined);
  return { block, tenths: Math.round((odds.yesbut + odds.full) * 10), parts: L.talkParts(g.st, tk.person, intent, tk.vibe || 0, tk.ask) };
}
/** Lines a person still has for the hero (today, or for a companion until their half day is up), or null when this
 *  talk is counted by its own length instead (an encounter). */
export function linesLeft(tk: Talk): number | null {
  return g.encounter ? null : L.patienceLeft(g.st, tk.person);
}
/** No more lines in this talk: they ended it, or their time (or the talk's length) is used up. A line on its way does
 *  not close the box under the player. */
export function talkDone(tk: Talk): boolean {
  if (tk.ended) return true;
  const left = linesLeft(tk);
  return left == null ? tk.exchanges >= MAX_EXCHANGES : left <= 0 && !tk.busy;
}
/** "Any trouble?": the player is looking for work. Off, a talk is just a talk. */
export function setSeek(on: boolean): void {
  const tk = g.talk;
  if (!tk) return;
  tk.seek = on;
  emit();
}
/** Arm one intent for the next line, or none. */
export function setIntent(intent: TalkIntent | undefined): void {
  const tk = g.talk;
  if (!tk) return;
  tk.intent = intent && !intentInfo(intent).block ? intent : undefined;
  if (!asksNow().some((x) => x.k === tk.ask)) tk.ask = undefined;
  if (tk.intent) tk.flirt = false;
  emit();
}
// ---------- the heart ----------
/** The flirt toggle's state: whether it may be armed now, why not, and the odds of it landing. Anyone may be flirted
 *  with, a companion and a traveller on the road too. */
export function flirtInfo(): { block: string | null; tenths: number } {
  const tk = g.talk;
  if (!tk || tk.person === PARTY_TALK) return { block: "no_one", tenths: 0 };
  const block = tk.ended ? "ended" : L.flirtBlock(g.st, tk.person);
  const { odds } = L.flirtOdds(g.st, tk.person, tk.vibe || 0);
  return { block, tenths: Math.round((odds.yesbut + odds.full) * 10) };
}
export function setFlirt(on: boolean): void {
  const tk = g.talk;
  if (!tk) return;
  tk.flirt = on && !flirtInfo().block;
  if (tk.flirt) tk.intent = undefined;
  emit();
}
/** Asking to be together: the reason it cannot be asked now, the chance in tenths, and whether they are lovers. */
export function togetherInfo(personId: string): { block: string | null; tenths: number; lover: boolean } {
  const p = L.personById(g.st, personId);
  const block = L.togetherBlock(g.st, personId);
  const mod = L.togetherMod(g.st, personId);
  const yes = L.bandOdds(mod); // 7+ on 2d6 is a yesbut or better
  return { block, tenths: Math.round((yes.yesbut + yes.full) * 10), lover: L.loverOf(p) };
}
export function askTogether(personId: string): void {
  const r: any = L.askTogether(g.st, personId);
  if (!r.ok) return void toast(refusal("heart.err", r.error));
  showDice(r.roll);
  onEvents(r.events || []);
  const tk = g.talk;
  if (tk && tk.person === personId) {
    for (const e of r.events || []) tk.lines.push({ who: "note", text: eventLine(e) });
    tk.lines.push({ who: "note", text: stakeLine(personId, r.steps || null) });
  }
  markDirty(true);
  emit();
}
export function endTogether(personId: string): void {
  const r: any = L.endTogether(g.st, personId);
  if (!r.ok) return;
  onEvents(r.events || []);
  const tk = g.talk;
  if (tk && tk.person === personId) {
    for (const e of r.events || []) tk.lines.push({ who: "note", text: eventLine(e) });
    tk.lines.push({ who: "note", text: stakeLine(personId, r.steps || null) });
  }
  markDirty(true);
  emit();
}
/** Gives an item from the bag. In a talk with them the next line hears it and the face follows. */
export function giveGift(personId: string, itemId: string): void {
  const r: any = L.giveGift(g.st, personId, itemId);
  if (!r.ok) return void toast(t(`heart.giftErr.${r.error}` as "heart.giftErr.no_item"));
  onEvents(r.events || []);
  const tk = g.talk;
  if (tk && tk.person === personId) {
    for (const e of r.events || []) tk.lines.push({ who: "note", text: eventLine(e) });
    tk.lines.push({ who: "note", text: stakeLine(personId, r.steps || null) });
    tk.gift = { base: r.base, taste: r.taste };
    const p = L.personById(g.st, personId);
    if (p) tk.mood = r.taste === "disliked" ? "wary" : moodNow(p);
  }
  markDirty(true);
  emit();
}
/** What the hero calls them; "" clears it. */
export function setPetName(personId: string, word: string): void {
  const r: any = L.setPetName(g.st, personId, word);
  if (!r.ok) return void toast(t("heart.petErr"));
  markDirty(true);
  emit();
}
// The bond change a check's deed returned, as one note line ("Ada: +Respect, +Attraction").
function stakeLine(personId: string, steps: Record<string, number> | null): string {
  const moved = Object.entries(steps || {}).filter(([, n]) => n);
  const who = personName(personId);
  if (!moved.length) return t("talk.stakeNone", { who });
  return t("talk.stake", { who, what: moved.map(([k, n]) => `${n > 0 ? "+" : "−"}${t(`soul.stat.${k}` as "soul.stat.trust")}`).join(", ") });
}
const CHECK_WORDS: Record<string, string> = { flirt: "talk.flirtCheck", intimidate: "talk.threatCheck", deceive: "talk.lieCheck" };
const TWIST_EVENTS = ["talkshut", "talkgossip", "talkfine", "talkheard"];
const GIVEN_EVENTS = ["found", "askprice", "askbed", "askloan", "itemgot", "vowmade"];
// What the voice hears of an ask: the thing, the sum and the promise asked in return, all decided by land.
function askSaid(check: any): Record<string, unknown> {
  const a = check.ask, v = check.vow;
  if (!a) return {};
  const named = (base: string) => L.itemName(base, lang()).toLowerCase();
  const found = check.given && a.k === "news" ? (check.events || []).find((e: any) => e.k === "found") : null;
  return { ask: a.k, ...(a.base ? { what: named(a.base) } : found ? { what: placeName(found.a) } : {}), ...(a.n ? { n: a.n } : {}), ...(v ? { vow: { k: v.k, n: v.n, days: Math.round((v.due - v.made) / 1440), ...(v.base ? { what: named(v.base) } : {}) } } : {}) };
}
export async function sendTalk(text: string, topic: string): Promise<void> {
  const tk = g.talk;
  if (!tk || tk.busy || talkDone(tk)) return;
  const p = L.personById(g.st, tk.person);
  const said = text.trim().slice(0, 300);
  if (!said || !p) return;
  // an armed check is rolled before the line goes out: code decides, the voice only words the band
  let check: any = null;
  if (tk.intent || tk.flirt) {
    const flirt = !!tk.flirt;
    const intent = tk.intent || "persuade";
    const wanted = flirt ? undefined : tk.ask;
    tk.ask = undefined;
    tk.intent = undefined;
    tk.flirt = false;
    check = flirt ? L.flirtCheck(g.st, tk.person, tk.vibe || 0) : L.talkCheck(g.st, tk.person, intent, tk.vibe || 0, wanted);
    if (!check.ok) {
      toast(refusal("talk.persuade.err", check.error));
      check = null;
    } else {
      onEvents(check.events || []);
      showDice(check.roll);
    }
  }
  // no check armed: a flirt's dice are cast ahead, and the voice says whether the line was one (hints)
  const peekVibe = tk.vibe || 0; // kept with the dice, so the band the voice words is the band that is kept
  const peek: any = check ? null : L.flirtPeek(g.st, tk.person, peekVibe);
  tk.lines.push({ who: "me", text: said });
  tk.busy = true;
  // the line costs one of the person's lines for the day; near the end they show it (a closed word, no number)
  const counted = linesLeft(tk) != null;
  // every talk has an end, so every talk takes its leave: a settled person by the day's patience, a companion or an
  // encounter talk by the talk's length
  const left = counted ? L.spendPatience(g.st, tk.person) : MAX_EXCHANGES - tk.exchanges - 1;
  const patience = L.leaveWord(left);
  emit();
  const own = troubleAsks.get(tk.person);
  if (own) await own;
  if (g.talk !== tk) return;
  const eff = L.topicEffect(g.st, p, topic);
  // up to twelve earlier lines go out; the voice keeps the last six, or more with a wider context window
  const history = tk.lines.filter((l) => l.who !== "note").slice(-13, -1).map((l) => ({ who: l.who, text: l.text }));
  let reply = "";
  let tone: string | undefined;
  tk.options = [];
  // land says whether, and to which villages, this person may send the party (once a talk); the voice only words the ask
  // a cool or colder talk offers no job, a fond or charmed one a rich one
  // not before a few exchanges of a warm talk: a stranger does not trust an errand at the third line
  // only a player looking for work ("Any trouble?") is asked anything
  // a companion sends the party on no errand
  const jobAsk = tk.offered || !tk.seek || mateByPerson(tk.person) ? null : L.jobOffer(g.st, tk.person, tk.vibe || 0, tk.exchanges);
  // a layered job brought back: land offers the rewards, the giver picks one in the reply
  const handAsk: any = L.handInOffer(g.st, tk.person);
  let reward = "";
  let petNote = "";
  let hinted: any = null; // a flirt the voice read in the line, kept with the dice cast ahead
  const mine = epoch;
  const giftNow = tk.gift; // the gift just given is heard once
  tk.gift = undefined;
  let bye = false; // the model took its leave in this reply (a closed flag; code adds a line when it did not)
  let heard: string | undefined; // the tone the model heard in the line, for the vibe even after a check
  let landed: string | undefined; // how the line landed on this person, the model's closed word
  try {
    const r = await withTimeout(call<{ reply?: string; options?: string[]; plain?: boolean; tone?: string; land?: string; job?: any; reward?: string; pet?: string; bye?: boolean }>("POST", `/voice/${SAVE_ID}/talk`, { person: tk.person, text: said, topic, history, talk: tk.id, vibe: L.vibeWord(tk.vibe || 0), ...(check ? { check: { intent: check.intent || "persuade", band: check.band, ...(check.twist ? { twist: check.twist } : {}), ...askSaid(check) } } : {}), spice: spice(), ...(giftNow ? { gift: giftNow } : {}), ...(peek ? { hint: { band: peek.band } } : {}), ...(jobAsk ? { job: jobAsk } : {}), ...(handAsk ? { handin: handAsk } : {}), ...(tk.seek ? { seek: true } : {}), ...(patience ? { patience } : {}) }), 30_000);
    if (mine !== epoch) return; // the same ids name other people in another world
    reply = r.reply || "";
    reward = r.reward || "";
    bye = r.bye === true;
    // the pet name they picked for the hero, kept once
    if (r.pet && L.keepPetName(g.st, tk.person, r.pet)) petNote = t("heart.petGot", { name: personName(tk.person), word: r.pet });
    tk.options = r.options || [];
    if (r.job) {
      tk.job = r.job;
      tk.offered = true;
      tk.rich = !!jobAsk?.rich;
    }
    heard = r.tone;
    landed = r.land;
    // how the player's line landed, picked from a closed list; after a check the roll already moved the bond
    // a flirt the model heard in a plain line moves the heart a little, and a lover in the party may see it
    if (r.tone === "flirt" && !check && peek && g.talk === tk) {
      // the hinted flirt: the dice cast before the call are kept, and the reply already words their band
      const f: any = L.flirtCheck(g.st, tk.person, peekVibe, peek.dice);
      if (f.ok) {
        hinted = f;
        onEvents(f.events || []);
        showDice(f.roll);
      }
    } else if (r.tone === "flirt" && !check) {
      const f: any = L.flirtTone(g.st, tk.person);
      onEvents(f.events || []);
      for (const e of f.events || []) tk.lines.push({ who: "note", text: eventLine(e) });
    } else if (r.tone && !check) L.talkTone(g.st, tk.person, r.tone);
    tone = check ? undefined : r.tone;
  } catch {
    // a late or failed answer: the plain line
  }
  if (g.talk !== tk) return;
  if (counted) L.refundPatience(g.st, tk.person, landed);
  const mate = mateByPerson(tk.person);
  const plain = check ? t(`${CHECK_WORDS[check.intent] || "talk.check"}.${check.band}` as "talk.check.full") : mate ? V.plainParty(mate.who, mates(), lang(), tk.exchanges)[0].text : L.plainTalk(g.st, p, topic || "hello", lang());
  tk.lines.push({ who: "them", text: reply || plain });
  // the last line of a talk is a goodbye: when the model was late or failed, or did not take its leave, code does, in
  // the person's own words by role. Never a question.
  if (patience === "last" && !(reply && bye)) tk.lines.push({ who: "them", text: L.plainFarewell(g.st, p, lang(), !!mate, tk.exchanges) });
  if (petNote) tk.lines.push({ who: "note", text: petNote });
  // a player looking for work, a talk ripe for it, and the model named no errand: code asks with the person's own
  // trouble. In the assembled mode the help button is that way already.
  if (jobAsk && !tk.job && questMode() === "layered") {
    const trouble: any = L.troubleJob(g.st, tk.person, jobAsk);
    if (trouble) {
      tk.job = trouble;
      tk.offered = true;
      tk.rich = !!jobAsk.rich;
      tk.lines.push({ who: "note", text: t("talk.ownTrouble", { who: personName(tk.person), what: trouble.trouble }) });
    }
  }
  if (check) {
    tk.lines.push({ who: "note", text: stakeLine(p.id, check.steps || null) });
    // what a miss brought on top (pass B49): the person ends the talk, tells the place, calls the watch, warns somebody
    if (check.twist || check.given) for (const e of (check.events || []).filter((x: any) => TWIST_EVENTS.includes(x.k) || (check.given && GIVEN_EVENTS.includes(x.k)))) tk.lines.push({ who: "note", text: eventLine(e) });
  }
  const threat = check?.intent === "intimidate";
  if (threat) heard = "threat"; // whatever the model heard, a threat is a threat, and no band of it warms the talk
  if (check?.intent === "deceive" && heard === "honest") heard = undefined; // a lie that sounds honest earns no name for honesty
  if (hinted) {
    for (const e of hinted.events || []) tk.lines.push({ who: "note", text: eventLine(e) });
    tk.lines.push({ who: "note", text: stakeLine(p.id, hinted.steps || null) });
  }
  // the hand-in happens with this reply; without the model's pick the whole pay in coins (land's first offer)
  if (handAsk) handIn(tk, reward);
  tk.mood = moodNow(p, threat ? "threat" : check ? (check.band === "miss" ? "rude" : check.band === "nobut" ? undefined : "warm") : tone, topic);
  // the talk's vibe moves by closed words only, weighed by this person's temperament; at its bottom the person ends
  // the talk and the offence is a deed
  const moved = L.talkVibe(g.st, tk.person, tk.vibe || 0, tk.said, { tone: heard, land: landed, topic, band: threat ? undefined : check?.band });
  tk.vibe = moved.vibe;
  tk.said = moved.said;
  if (L.vibeEnds(tk.vibe)) {
    const off: any = L.talkOffended(g.st, p.id);
    if (off.ok) {
      onEvents(off.events || []);
      tk.lines.push({ who: "note", text: eventLine(off.events[0]) });
      tk.lines.push({ who: "note", text: stakeLine(p.id, off.steps || null) });
    }
    tk.ended = true;
    tk.intent = undefined;
    tk.flirt = false;
    tk.options = [];
    tk.mood = "angry";
  }
  if (eff && eff.found) {
    tk.lines.push({ who: "note", text: eventLine({ k: "found", a: eff.found }) });
    toast(eventLine({ k: "found", a: eff.found }), eff.found);
  }
  tk.exchanges++;
  tk.busy = false;
  if (talkDone(tk)) {
    tk.options = [];
    tk.intent = undefined;
    tk.flirt = false;
  }
  markDirty();
  emit();
}

// ---------- encounters ----------
function openEncounter(): void {
  const ps = g.st.pause;
  if (!ps || (g.encounter && g.encounter.t === ps.t)) return;
  const enc: Encounter = { kind: ps.kind, t: ps.t, phase: "choose", text: ps.kind === "quest" ? "" : encounterPlain(), line: "", toEnd: false };
  g.encounter = enc;
  clearBarks();
  g.talk = null;
  markDirty(true);
  if (ps.kind === "quest") {
    openQuest();
    return void emit();
  }
  emit();
  if (ps.kind === "guest") return askGuest(ps.guest.id);
  if (ps.kind === "robbers" || ps.kind === "site" || ps.rescue) return; // plain words: not the named band, and nothing voice is told of
  void call<{ scene?: string; line?: string; plain?: boolean }>("POST", `/voice/${SAVE_ID}/encounter`, {})
    .then((r) => {
      if (r.scene && g.encounter === enc) {
        enc.text = r.scene;
        enc.line = r.line || "";
        emit();
      }
    })
    .catch(() => undefined);
}
function encounterPlain(): string {
  const st = g.st;
  const keep = st.band.name;
  st.band.name = bandName();
  const lead = L.personById(st, st.band.leader);
  const ln = lead.name;
  lead.name = personName(lead.id);
  const s = L.plainEncounter(st, lang());
  st.band.name = keep;
  lead.name = ln;
  return s;
}
export function encounterOdds(): { word: string; win: number; lose: number; perks: number; foes: number; gear: number } {
  const st = g.st;
  const ps = st.pause || { kind: g.encounter?.kind };
  const strength = ps.kind === "band" || ps.kind === "raid" ? st.band.strength : ps.strength || 4;
  const o = L.fightOdds(st, strength);
  const win = o.yesbut + o.full;
  // `perks`: what the party's battle perks and actives add to the roll; `foes`: what a pack's creatures and the
  // party's damage against them add or take, a named leader included; `gear`: the party's weapons and
  // armour. The odds already hold them all.
  return { win, lose: o.miss, perks: L.perkFightMod(st), foes: L.foeFightMod(st), gear: L.gearFightMod(st), word: win > 0.65 ? t("enc.odds.good") : win > 0.35 ? t("enc.odds.even") : t("enc.odds.poor") };
}
/** What a settled choice or fight says on the outcome screen. */
function outcomeText(r: any, townFight = false): Outcome {
  const st = g.st;
  const lines: string[] = [];
  let leave = false; // the party is out of the settlement it stood in: its view closes with the encounter
  let title = "";
  let tone: Outcome["tone"] = "calm";
  if (r.kind === "pay") {
    title = t("enc.paid", { n: r.toll });
  } else if (r.kind === "fine") {
    title = t(r.bounty ? "enc.bountyPaid" : "enc.finePaid", { n: r.n });
  } else if (r.kind === "threaten" && r.ok) {
    // a threat that worked: no blow struck
    title = t("enc.threatened");
    tone = "win";
    if (r.coins) lines.push(t("enc.robbedLine", { n: r.coins }));
  } else if (r.kind === "hide") {
    title = t("enc.hid");
    lines.push(t("enc.hidLost"));
    if (r.lost) lines.push(t("enc.lostCoins", { n: r.lost }));
  } else {
    const f = r.fight;
    if ((r.kind === "flee" && r.ok) || (r.kind === "battle" && r.fled)) {
      title = t("enc.fled");
      tone = "flee";
    } else {
      tone = f?.died || f?.band === "miss" ? "loss" : f?.band === "nobut" ? "flee" : f?.band === "yesbut" ? "hard" : "win";
      if (r.kind === "flee") lines.push(t("enc.fledFail"));
      if (r.kind === "threaten") lines.push(t("enc.threatFail"));
      title = eventLine({ k: "fight", b: f.band });
    }
    // what came of the caravan the party guards: its events are not said again as notices
    const wagon = r.escort || f?.escort;
    if (wagon) lines.push(t(wagon === "held" ? "enc.escortHeld" : "enc.escortLost"));
    if (f) {
      if (f.loot) lines.push(t("enc.loot", { n: f.loot }));
      if (f.thanks) lines.push(t("enc.thanks", { n: f.thanks }));
      if (f.fined) lines.push(t("enc.fined", { n: f.fined }));
      // coins and health lost are chips of their own beside the text (`changes`), counted over the whole stop
      if (f.downed) lines.push(t("enc.downed", { place: placeName(st.guild.place) }));
      // capture: the jail, and how the party got out of it
      if (f.jailed) lines.push(t(f.jailed.escaped ? "enc.escaped" : "enc.jailed", { place: placeName(f.jailed.place), n: f.jailed.days }));
      if (f.jailed || f.downed) leave = true;
      if (townFight && !r.fled && !f.jailed && !f.downed && !f.died && (f.band === "yesbut" || f.band === "full")) {
        lines.push(t("enc.brokeOut"));
        leave = true;
      }
      if (f.died) lines.push(t("enc.died"));
    }
  }
  return { title, lines, tone, ...(leave ? { leave } : {}) };
}

/** The name of an attack on the caravan the party guards: men, or what the beasts are. */
export const escortTitle = (ps: any): string =>
  ps.kind === "robbers" ? t("enc.escort.men") : t("enc.escort.beasts", { who: t(`enc.beasts.name${ps.family && ps.family !== "wolves" ? `.${ps.family}` : ""}`) });

// ---------- the grid battle (plugins/battle) ----------
function startFieldBattle(enc: Encounter): void {
  const st = g.st;
  try {
    const setup: any = L.battleSetup(st, g.grid);
    if (!setup) return;
    if (setup.foe.leaderName) setup.foe.leaderName = personName(st.band.leader);
    if (setup.foe.named) setup.foe.leaderName = L.monsterName(setup.foe.named, lang()); // a named monster
    const named = setup.foe.named ? setup.foe.leaderName : null;
    const title0 = st.pause.escort ? escortTitle(st.pause) : st.pause.town ? t(`enc.town.${L.placeById(st, st.pause.town)?.kind === "village" ? "militia" : "guards"}`, { place: placeName(st.pause.town) }) : st.pause.rob ? t(`enc.rob.${st.pause.victim}`) : st.pause.kind === "robbers" && st.pause.bounty ? t("enc.hunters") : st.pause.kind === "robbers" && st.pause.guards !== undefined ? t("enc.guards") : enc.kind === "robbers" ? t("enc.robbers") : enc.kind === "beasts" ? t(st.pause.family && st.pause.family !== "wolves" ? `enc.beasts.${st.pause.family}` : "battle.title.beasts") : enc.kind === "raid" ? t("battle.title.raid", { place: placeName(st.pause.place) }) : t("battle.title.band", { name: bandName() });
    openBattle(setup, SAVE_ID, named ? `${named}: ${title0}` : title0, heroSex(st));
  } catch (e) {
    console.error("freemarch: the battle did not start", e);
    toast(t("battle.failed"));
    return void emit();
  }
  enc.phase = "battle";
  emit();
}
/** The battle is over: the world takes its result. */
export function finishBattle(): void {
  const enc = g.encounter;
  const st = g.st;
  const outcome = battleOutcome();
  if (!enc || !st || !outcome) return;
  const townFight = !!st.pause?.town; // a settlement's watch: a won fight breaks out of it
  const was = snapParty(st, personName);
  const res: any = L.resolveBattle(st, g.grid, outcome, { toEnd: enc.toEnd });
  closeBattle();
  if (!res.ok) {
    toast(refusal("enc.err", res.error));
    return void closeEncounter();
  }
  enc.phase = "outcome";
  enc.outcome = { ...outcomeText(res.result, townFight), changes: changesOf(was, snapParty(st, personName)) };
  showDice(res.result.fight?.jailed?.roll);
  markDirty(true);
  emit();
}
/** The battle screen broke: back to the choices, where the one-roll fight still is. */
export function failBattle(): void {
  closeBattle();
  if (g.encounter) g.encounter.phase = "choose";
  toast(t("battle.failed"));
  emit();
}

export function chooseEncounter(choice: string): void {
  const enc = g.encounter;
  const st = g.st;
  if (!enc || !st) return;
  if (enc.kind === "quest") {
    if (choice === "accept") return acceptQuest();
    if (choice !== "pass" || !L.resolve(st, g.grid, "pass").ok) return;
    markDirty(true);
    return closeEncounter();
  }
  if (choice === "talk" && enc.kind === "band") {
    enc.phase = "talk";
    enc.talkWith = st.band.leader;
    openTalk(st.band.leader, true);
    return;
  }
  if (choice === "battle") return startFieldBattle(enc);
  const townFight = !!st.pause?.town;
  const was = snapParty(st, personName);
  const res: any = L.resolve(st, g.grid, choice, { toEnd: enc.toEnd });
  if (!res.ok) {
    toast(refusal("enc.err", res.error));
    return void emit();
  }
  const r = res.result;
  if (enc.kind === "guest") {
    onEvents(res.events);
    markDirty(true);
    return closeEncounter();
  }
  if (enc.kind === "site" || (choice === "pass" && enc.kind !== "traveller")) {
    for (const e of res.events) if (e.k === "waylaid") toast(eventLine(e));
    markDirty(true);
    // somebody was home, or the find leads to a matter: the next screen takes over
    if (st.pause) {
      g.encounter = null;
      return openEncounter();
    }
    if (r.kind !== "site") return closeEncounter();
    enc.site = r.site; // the pause is over, the picture stays
    enc.phase = "outcome";
    enc.outcome = { title: L.siteById(st, r.site)?.name || "", tone: r.found === "nothing" ? "calm" : "win", lines: [r.found === "coins" ? t("enc.site.coins", { n: r.n }) : r.found === "item" ? t("enc.site.item") : t("enc.site.nothing")] };
    emit();
    return;
  }
  if (enc.kind === "traveller") {
    if (choice === "talk") {
      enc.phase = "talk";
      enc.talkWith = r.person;
      openTalk(r.person, true);
    } else closeEncounter();
    markDirty(true);
    return;
  }
  // a flight that failed is two rolls: the run, then the fight it led to (and a capture, the escape)
  showDice(r.roll, r.fight?.roll, r.fight?.jailed?.roll);
  enc.phase = "outcome";
  enc.outcome = { ...outcomeText(r, townFight), changes: changesOf(was, snapParty(st, personName)) };
  markDirty(true);
  emit();
}
/** The "fight to the end" switch of the open encounter: with it on, a lost fight kills the party. */
export function setToEnd(on: boolean): void {
  if (g.encounter && g.encounter.phase === "choose") {
    g.encounter.toEnd = on;
    emit();
  }
}
/** After a death: a new rank F party in the same world. With `hero` (the hero panel) land builds the new hero
 *  on the server, because a page snapshot cannot grow the sheet past the stored one; without it the page restarts as before. */
let restarting = false;
export async function restartAfterDeath(hero?: HeroSpec): Promise<void> {
  const st = g.st;
  if (!st || !st.dead || restarting) return;
  let res: any;
  if (hero) {
    restarting = true;
    try {
      const mine = epoch;
      if (!(await stored()) || mine !== epoch) return;
      const r = await call<{ state: any; events?: any[] }>("POST", `/land/saves/${SAVE_ID}/restart`, { hero });
      if (mine !== epoch) return; // the world was left meanwhile; the new hero waits in it
      g.st = r.state;
      g.st.speed = 0;
      savedT = g.st.clock.t;
      res = { ok: true, events: r.events || [] };
    } catch {
      toast(t("hero.err.failed"));
      emit();
      return;
    } finally {
      restarting = false;
    }
  } else {
    res = L.restartParty(st, g.grid);
    if (!res.ok) return;
  }
  clearBarks();
  g.encounter = null;
  g.talk = null;
  g.preview = null;
  g.selected = null;
  g.tab = "place";
  g.sheetOf = "";
  g.viewing = null;
  g.guildOpen = false;
  for (const e of res.events) toast(eventLine(e));
  if (!hero) markDirty(true);
  emit();
}
/** The model's words for the hero's empty profile fields; null when the call fails or nothing comes back,
 *  and the panel keeps what it has (a hero without a profile is the plain fallback). Asked before a world exists, so it
 *  names the current or the default save id only to reach the route. `now`: the road so far, when the hero is already on it
 *  (the Profile tab's Fill empty). */
export async function draftHero(hero: HeroSpec, lang: string, direction = "", now?: { days: number; rank: string; titles: string[] }): Promise<Record<string, string> | null> {
  try {
    const r = await call<{ profile?: Record<string, string> }>("POST", `/voice/${SAVE_ID}/hero`, { ...hero, lang, ...(direction ? { direction } : {}), ...(now ? { now } : {}) });
    return r.profile || null;
  } catch {
    return null;
  }
}
export function closeEncounter(): void {
  const after = g.encounter?.phase === "outcome";
  if (after && g.encounter?.outcome?.leave && town()) leaveTown(); // broke out of the settlement, or taken from it
  g.encounter = null;
  g.talk = null;
  emit();
  if (after && g.st) partyAfterEncounter(g.st.log);
}
export function backToChoices(): void {
  if (g.encounter) {
    g.encounter.phase = "choose";
    g.talk = null;
    emit();
  }
}

// ---------- worlds ----------
// the words of the world on screen: the land module's names and the page's strings read them
function adoptTerms(): void {
  L.useTerms(g.st?.terms ?? null);
  setSkin(g.st?.terms ?? null);
}
// ---------- worlds: several saves side by side ----------
// A world is one save (`saves/<id>/` on the plugins' side, where every plugin keeps its files); the index lists them.
// Leaving a world saves it and clears the page; opening one loads it as a fresh page load would. `epoch` grows at each
// switch, so a background answer for the world just left (its words, its chronicle) is dropped, not shown in the next.
// The names a model makes for a new world outlive the visit: see `nameWorld`.
let epoch = 0;
/** The world a call was sent for: keep `worldNow()` before the call and test `stillIn(mine)` after it, so a late answer
 *  for a world left mid-call is dropped, not written into the next one. */
export const worldNow = (): number => epoch;
export const stillIn = (mine: number): boolean => mine === epoch;
const rememberWorld = (id: string): void => {
  try {
    localStorage.setItem(WORLD_KEY, id);
  } catch {
    // no storage: the newest world opens next time
  }
};
const rememberedWorld = (): string => {
  try {
    return localStorage.getItem(WORLD_KEY) || "";
  } catch {
    return "";
  }
};
/** The first free id of the form w1, w2, ... (the land plugin takes `^[a-z][a-z0-9]{0,19}$`). */
export function freeWorldId(taken: string[]): string {
  const used = new Set(taken);
  for (let n = 1; ; n++) if (!used.has(`w${n}`)) return `w${n}`;
}
export async function listWorlds(): Promise<WorldEntry[]> {
  const list = await call<{ saves: WorldEntry[] }>("GET", "/land/saves");
  g.worlds = (list.saves || []).filter((w) => w && SAVE_ID_RE.test(w.id));
  return g.worlds;
}
/** Clears the page's world: what a switch or a fresh start begins from. */
function clearWorld(): void {
  epoch++;
  troubleAsks.clear();
  guestAsks.clear();
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  dirty = false;
  g.st = null;
  g.grid = null;
  adoptTerms();
  g.words = EMPTY_WORDS;
  g.wordsPending = false;
  g.world = null;
  g.memory = null;
  g.encounter = null;
  g.talk = null;
  g.preview = null;
  g.selected = null;
  g.tab = "place";
  g.sheetOf = "";
  g.viewing = null;
  g.guildOpen = false;
  g.campOpen = false;
  g.fastRest = false;
  g.night = null;
  g.morning = null;
  g.saveState = "saved";
  savedT = null;
  acc = 0;
  chronicled = -1;
  rememberedAt = 0;
  clearBarks();
}
/** Saves the world being played and closes it; the page shows the start screen. A save that fails keeps the world open. */
export async function leaveWorld(page: G["start"] = "list"): Promise<boolean> {
  if (g.st && g.phase === "ready") {
    if (town()) leaveTown();
    if (dungeon()) closeDungeon();
    g.st.speed = 0;
    if (!(await stored())) return false;
    g.back = SAVE_ID;
  }
  clearWorld();
  g.start = page;
  g.phase = "none";
  emit();
  void listWorlds().then(emit, () => undefined);
  return true;
}
/** The party crosses the border it stands at into a neighbouring province: the world is saved, the
 *  server keeps the province left and loads (or draws) the next, and the page opens the world again. */
export async function crossBorder(to: string): Promise<void> {
  if (!g.st || g.phase !== "ready" || g.st.pause || g.encounter) return;
  if (g.st.guest) return void toast(t("cross.guest", { name: g.st.guest.name, place: placeName(g.st.guest.to) }));
  if (g.st.escort) return void toast(t("cross.escort", { place: placeName(g.st.escort.to) }));
  if (town()) leaveTown();
  if (dungeon()) closeDungeon();
  g.st.speed = 0;
  if (!(await stored())) return void emit();
  const id = SAVE_ID;
  try {
    await call("POST", `/land/saves/${id}/cross`, { to });
  } catch {
    toast(t("cross.cant"));
    return void emit();
  }
  await openWorld(id);
}
/** Opens a saved world by its id (the start screen's list, Back, the load of the page). */
export async function openWorld(id: string): Promise<void> {
  if (!SAVE_ID_RE.test(id)) return;
  if (g.st && g.phase === "ready" && id !== SAVE_ID && !(await leaveWorld())) return;
  clearWorld();
  const mine = epoch;
  const names = naming.get(id); // taken before the world is read, so names that land while it is read are not missed
  g.phase = "boot";
  emit();
  try {
    const w = await call<{ state: any; grid: any }>("GET", `/land/saves/${id}`);
    if (mine !== epoch) return; // another world was opened meanwhile
    SAVE_ID = id;
    rememberWorld(id);
    g.st = w.state;
    g.grid = w.grid;
    adoptTerms();
    g.st.speed = 0;
    const words = await call<Words>("GET", `/voice/${id}/words`).catch(() => EMPTY_WORDS);
    const world = await call<{ world: any }>("GET", `/land/saves/${id}/world`).catch(() => ({ world: null }));
    if (mine !== epoch) return;
    g.words = words;
    g.world = world.world || null;
    g.back = "";
    g.phase = "ready";
    savedT = g.st.clock.t;
    // a world saved at a pause (a reload in an encounter or a text quest) opens it again; the clock waits for it
    if (g.st.pause) openEncounter();
    else catchUp();
    startLoop();
    if (names) followNames(id, names, true);
  } catch (e) {
    if (mine !== epoch) return;
    g.phase = "error";
    g.error = e instanceof Error ? e.message : String(e);
  }
  emit();
}
export async function boot(): Promise<void> {
  try {
    const worlds = await listWorlds();
    const want = rememberedWorld();
    // the world played last on this device, else the newest; none: the start screen with the new world's form
    const pick = worlds.find((w) => w.id === want) || worlds[0];
    if (pick) return void (await openWorld(pick.id));
    g.start = "new";
    g.phase = "none";
  } catch (e) {
    g.phase = "error";
    g.error = e instanceof Error ? e.message : String(e);
  }
  emit();
}
/** The start screen's pages. */
export function showStart(page: G["start"]): void {
  g.start = page;
  emit();
}
/** The hero the start screen made; the land plugin checks it (`cleanHeroSpec`), so a page cannot start stronger. */
export interface HeroSpec { name: string; sex: "" | "f" | "m"; calling?: string; points?: Record<string, number>; profile?: Record<string, string> }
// `world`: the setup of a world of many provinces (land's `cleanWorldSpec`); `province` is then what the player
// changed on the start province over its record
export interface NewWorldOptions { direction: string; lang: string; seed: string; terms?: unknown; hero?: HeroSpec; province?: Record<string, unknown> | null; world?: Record<string, unknown> | null }
/** Makes a new world beside the others (it never overwrites one) and opens it. */
export async function createWorld(o: NewWorldOptions): Promise<void> {
  if (g.st && g.phase === "ready" && !(await leaveWorld("new"))) return;
  g.phase = "making";
  emit();
  try {
    const taken = (await listWorlds().catch(() => g.worlds)).map((w) => w.id);
    const id = freeWorldId(taken);
    let shape: unknown = null;
    if (o.direction) {
      try {
        const result = await Promise.race([
          call<{ shape?: unknown }>("POST", `/voice/${id}/shape`, { direction: o.direction }),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("shape timed out")), 10000)),
        ]);
        shape = result.shape || null;
      } catch { /* A plain world is always available. */ }
    }
    const w = await call<{ state: any; grid: any; world?: any }>("POST", "/land/saves", { id, lang: o.lang, shape, ...(o.seed ? { seed: o.seed } : {}), ...(o.terms ? { terms: o.terms } : {}), ...(o.hero ? { hero: o.hero } : {}), ...(o.province ? { province: o.province } : {}), ...(o.world ? { world: o.world } : {}) });
    clearWorld();
    SAVE_ID = id;
    rememberWorld(id);
    forgetFirstSteps(id);
    g.st = w.state;
    g.grid = w.grid;
    g.world = w.world || null;
    adoptTerms();
    g.back = "";
    g.phase = "ready";
    savedT = g.st.clock.t;
    stampClosed();
    startLoop();
    if (g.st.pause) openEncounter(); // only a preview stage starts at a pause
    emit();
    nameWorld(id, o.direction);
    void listWorlds().then(emit, () => undefined);
  } catch (e) {
    g.phase = "error";
    g.error = e instanceof Error ? e.message : String(e);
    emit();
  }
}
/** The model names a new world in the background: its places and people (`words`), then its kingdoms, figures and provinces
 *  (`realm`, one call, then batches nearest the start first). The calls belong to the world, not to the page's
 *  visit to it: a player who leaves and comes back before they are done still gets the names. */
interface Naming { words: Promise<Words | null> | null; realm: Promise<Realm | null> | null; batches: number }
interface Realm { world?: any; left?: number; plain?: boolean }
const REALM_BATCHES = 12;
const naming = new Map<string, Naming>();
const askRealm = (id: string, body: Record<string, unknown>) => call<Realm>("POST", `/voice/${id}/realm`, body).catch(() => null);
function nameWorld(id: string, direction: string): void {
  const n: Naming = {
    words: call<{ words?: Words }>("POST", `/voice/${id}/world`, { direction }).then((r) => r.words || null, () => null), // null: the plain names stay
    realm: g.world ? askRealm(id, { direction }) : null,
    batches: REALM_BATCHES,
  };
  naming.set(id, n);
  followNames(id, n, false);
}
/** Puts the names on the page as they come. `again`: the world was opened anew while they were made, so the page reads what
 *  the plugins keep now; the answer itself may be older than what the page has. */
function followNames(id: string, n: Naming, again: boolean): void {
  void followWords(id, n, again);
  void followRealm(id, n, again);
}
async function followWords(id: string, n: Naming, again: boolean): Promise<void> {
  if (!n.words) return;
  const mine = epoch;
  g.wordsPending = true;
  emit();
  let words = await n.words;
  if (words && again && mine === epoch) words = await call<Words>("GET", `/voice/${id}/words`).catch(() => null);
  if (mine !== epoch) return; // the world was left: `openWorld` follows again
  n.words = null;
  if (words) g.words = words;
  g.wordsPending = false;
  emit();
}
async function followRealm(id: string, n: Naming, again: boolean): Promise<void> {
  const mine = epoch;
  while (n.realm) {
    const r = await n.realm;
    let world = r?.world;
    if (world && again && mine === epoch) world = (await call<{ world: any }>("GET", `/land/saves/${id}/world`).catch(() => ({ world: null }))).world;
    if (mine !== epoch) return;
    if (world) g.world = world;
    // a failed call keeps code's names and stops the batches
    n.realm = r?.world && (r.left || 0) > 0 && n.batches-- > 0 ? askRealm(id, { batch: true }) : null;
    emit();
  }
}
/** Deletes a saved world for good (the start screen asks first). The world being played is left first. */
export async function deleteWorld(id: string): Promise<void> {
  if (!SAVE_ID_RE.test(id)) return;
  naming.delete(id); // a new world may take the freed id
  if (g.st && g.phase === "ready" && id === SAVE_ID) {
    clearWorld();
    g.phase = "none";
    g.start = "list";
  }
  try {
    await call("DELETE", `/land/saves/${id}`);
  } catch {
    // already gone
  }
  try {
    localStorage.removeItem(`freemarch:closed-at:${id}`);
    if (rememberedWorld() === id) localStorage.removeItem(WORLD_KEY);
  } catch {
    // nothing kept
  }
  if (g.back === id) g.back = "";
  await listWorlds().catch(() => undefined);
  if (!g.worlds.length) g.start = "new";
  emit();
}

if (MOCK) (window as any).__km = { game: () => g, L, saveNow, openPause, openTalk, openGuild };
