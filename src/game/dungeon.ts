// The dungeon layer: where the party stands inside a dungeon. The rules are plugins/dungeon/plugin.js
// (its byte copy src/shared/dungeon.js): the plan, the walk, the rolls. Land (src/shared/land.js) keeps the runs in
// `st.dungeons[place]` and pays what they return (`applyDungeon`). This module only holds what is on screen: the open
// floor, the walk's own real-time pace, a short log of what just happened and the fight on the hex board.
// Closing the screen leaves the party standing inside (the run is saved); "Enter" on the place goes on from there.
import { useSyncExternalStore } from "react";
import * as L from "@/shared/land.js";
import * as D from "@/shared/dungeon.js";
import { battleOutcome, closeBattle, openBattle } from "@/game/battle";
import { showDice } from "@/game/dice";
import { heroSex } from "@/game/hero";
import { SAVE_ID, game, markDirty, pauseGame, select, toast, worldChanged } from "@/game/store";
import { MOCK } from "@/lib/api";
import { translate as t } from "@/lib/i18n";

export type Cell = [number, number];
export interface Line { text: string; tone: "good" | "bad" | "info" }
export interface Dungeon {
  place: any;
  slot: any;
  plan: any;
  run: any;
  path: Cell[];
  log: Line[];
  roll: string; // the last roll, in words
  fight: any | null; // the fight on the hex board
  more: boolean; // the log is opened wide
}

let cur: Dungeon | null = null;
let revision = 0;
const subs = new Set<() => void>();
const emit = () => {
  revision++;
  subs.forEach((fn) => fn());
};
export function useDungeon(): Dungeon | null {
  useSyncExternalStore((fn) => (subs.add(fn), () => void subs.delete(fn)), () => revision);
  return cur;
}
export const dungeon = (): Dungeon | null => cur;


const plans = new Map<string, any>();
function planOf(input: any): any {
  const key = `${input.seed}|${input.place.id}|${input.floor}`;
  let plan = plans.get(key);
  if (!plan) {
    plan = D.dungeonPlan(input);
    plans.set(key, plan);
    if (plans.size > 12) plans.delete(plans.keys().next().value!);
  }
  return plan;
}
const modsOf = () => {
  const sheet = game().st.party.sheet;
  return { scouting: L.checkMod(sheet, "scouting"), thievery: L.checkMod(sheet, "thievery") };
};
const ENTER_ERRORS = ["far", "cleared", "dead", "paused", "hurt", "escorting"];
const STEP_ERRORS = ["fight", "outside", "far", "wall", "locked", "trap", "empty", "unknown", "guarded", "cleared", "inside", "used", "no stairs", "no door", "no trap", "no box", "no feature", "no fight"];
const key = (e: string) => e.replace(/ /g, "_");

const blocked = (): boolean => {
  const g = game();
  return !g.st || !!g.st.pause || !!g.st.dead || !!g.encounter || !!cur?.fight;
};

// ---------- opening, floors, closing ----------
export const dungeonKind = (kind: string): boolean => kind === "dungeon";
export function enterDungeon(place: any): void {
  const g = game();
  if (!g.st || !place || !dungeonKind(place.kind)) return;
  const e: any = L.enterDungeon(g.st, g.grid, place.id);
  if (!e.ok) return toast(t(`dg.enter.${ENTER_ERRORS.includes(e.error) ? e.error : "far"}`));
  if (!g.st.party.rest) pauseGame(); // nothing else runs while the party is underground; the walk charges its own minutes
  select(null); // the place card on the map gives way to the dungeon
  cur = { place, slot: e.slot, plan: null, run: null, path: [], log: [], roll: "", fight: null, more: false };
  load(e.floor, {});
  push(t("dg.in", { name: place.name }), "info");
  if (e.regrown) push(t("dg.regrown", { n: e.regrown }), "info"); // rooms cleared before are full again
  emit();
  if (cur.run.fight && !cur.run.left) startFight(D.fightOf(cur.plan, cur.run));
}
// Put a floor on screen: its plan from the seed and its run (new, or the one the world kept).
function load(floor: number, opt: { light?: number; up?: boolean }): void {
  const d = cur!;
  const g = game();
  const input = L.dungeonInput(g.st, g.grid, d.place.id, floor);
  const plan = planOf(input);
  let run = d.slot.runs[plan.floor];
  const light = opt.light != null ? opt.light : D.lightFor(plan.rank);
  if (!run) {
    run = D.newRun(plan, { light });
    d.slot.runs[plan.floor] = run;
  } else if (opt.up) D.arrive(plan, run, light);
  else if (run.left) D.reenter(plan, run, opt.light != null ? opt.light : D.lightFor(plan.rank));
  d.plan = plan;
  d.run = run;
  d.path = [];
  L.leaveDungeon(g.st, d.place.id, plan.floor);
  markDirty();
}
/** Close the screen: the party stays where it stands inside. */
export function closeDungeon(): void {
  stopWalk();
  if (cur?.fight) {
    closeBattle();
    // a battle left half way is a retreat: the dungeon's own rule
    D.afterFight(cur.plan, cur.run, { band: "miss", fled: true });
  }
  cur = null;
  markDirty(true);
  emit();
}

// ---------- the log ----------
function push(text: string, tone: Line["tone"] = "info"): void {
  if (!cur) return;
  cur.log = cur.log.concat({ text, tone }).slice(-40);
}
export function toggleMore(): void {
  if (!cur) return;
  cur.more = !cur.more;
  emit();
}
const trapName = (k: string) => t(`dg.trap.${k}`);
function lineOf(e: any): Line | null {
  switch (e.k) {
    case "door": return { text: t("dg.ev.door"), tone: "info" };
    case "trap": return { text: t("dg.ev.trap", { kind: trapName(e.b), n: e.n }), tone: "bad" };
    case "found": return { text: t(e.b === "door" ? "dg.ev.foundDoor" : "dg.ev.foundTrap"), tone: "good" };
    case "room": return e.b === "combat" || e.b === "guard" || e.b === "start" || e.b === "empty" ? null : { text: t(`dg.room.${e.b}`), tone: "info" };
    case "fight": return { text: t("dg.ev.fight"), tone: "bad" };
    case "cleared": return { text: t("dg.ev.cleared"), tone: "good" };
    case "boss": return { text: t("dg.ev.boss"), tone: "good" };
    case "open": return { text: t("dg.ev.open", { kind: t(`dg.box.${e.b}`) }), tone: "good" };
    case "unlock": return { text: t("dg.ev.unlock"), tone: "good" };
    case "stuck": return { text: t("dg.ev.stuck"), tone: "bad" };
    case "disarm": return { text: t("dg.ev.disarm"), tone: "good" };
    case "mimic": return { text: t(e.b === "wakes" ? "dg.ev.mimicWakes" : "dg.ev.mimicDead"), tone: e.b === "wakes" ? "bad" : "good" };
    case "use": return { text: t("dg.ev.use"), tone: "good" };
    case "nothing": return { text: t("dg.ev.nothing"), tone: "info" };
    case "retreat": return { text: t("dg.ev.retreat"), tone: "bad" };
    case "down": return { text: t("dg.ev.down", { n: e.b }), tone: "info" };
    case "up": return { text: t("dg.ev.up", { n: e.b }), tone: "info" };
    default: return null;
  }
}
const STOPS = new Set(["trap", "found", "fight", "room", "open", "cleared", "boss", "mimic", "down", "up", "unlock", "stuck", "disarm", "nothing", "retreat"]);

/**
 * Hand one result of the dungeon plugin to the world and to the log. Returns whether something happened that a walk
 * must stop for.
 */
function commit(res: any, box?: string): boolean {
  const d = cur!;
  const g = game();
  if (res.roll) {
    showDice({ what: "try", dice: res.roll.dice, mod: res.roll.mod, total: res.roll.total, band: res.roll.band });
    d.roll = t("dg.roll", { a: res.roll.dice[0], b: res.roll.dice[1], mod: `${res.roll.mod >= 0 ? "+" : "−"}${Math.abs(res.roll.mod)}`, total: res.roll.total, band: t(`dg.band.${res.roll.band}`) });
  }
  let stop = false;
  let said = false;
  for (const e of res.events || []) {
    const line = lineOf(e);
    if (line) {
      push(line.text, line.tone);
      said = true;
    }
    if (STOPS.has(e.k)) stop = true;
  }
  if (res.ok === false && res.error && !said) { // an event already told it (a lock that held)
    push(t(`dg.err.${STEP_ERRORS.includes(res.error) ? key(res.error) : "other"}`), "bad");
    stop = true;
  }
  const out: any = L.applyDungeon(g.st, g.grid, d.place.id, res, { rank: d.plan.rank, floor: d.plan.floor, box, status: D.status(d.plan, d.run) });
  if (out.ok) {
    if (out.coins || out.items) push(t("dg.loot", { coins: out.coins, items: out.items }), "good");
    if (out.dHp < 0 && !(res.events || []).some((e: any) => e.k === "trap")) push(t("dg.hurt", { n: -out.dHp }), "bad");
    worldChanged(out.events);
  }
  if (res.fight) startFight(res.fight);
  return stop;
}

// ---------- walking ----------
let timer: ReturnType<typeof setTimeout> | null = null;
function stopWalk(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (cur) cur.path = [];
}
const PACE = 130;
function walkStep(): void {
  timer = null;
  const d = cur;
  if (!d) return;
  if (blocked() || !d.path.length) {
    d.path = [];
    return emit();
  }
  const to = d.path[0];
  const res = D.step(d.plan, d.run, to, modsOf(), {});
  if (res.ok) d.path.shift();
  const stop = commit(res);
  if (!res.ok || res.fight || stop || !d.path.length) d.path = [];
  emit();
  if (d.path.length && cur === d) timer = setTimeout(walkStep, PACE);
}
/** Walk to a cell that has been seen, along the way the plugin finds (known traps are walked round). */
export function walkTo(to: Cell): void {
  const d = cur;
  if (!d || blocked()) return;
  stopWalk();
  if (d.run.at[0] === to[0] && d.run.at[1] === to[1]) return emit();
  const path = D.pathTo(d.plan, d.run, to);
  if (!path || !path.length) return;
  d.path = path as Cell[];
  emit();
  timer = setTimeout(walkStep, 0);
}
/** One step in a direction (the arrow keys); `force` walks onto a trap that is known. */
export function stepBy(dx: number, dy: number, force = false): void {
  const d = cur;
  if (!d || blocked()) return;
  stopWalk();
  const res = D.step(d.plan, d.run, [d.run.at[0] + dx, d.run.at[1] + dy], modsOf(), { force });
  commit(res);
  emit();
}
export const stepOnto = (cell: Cell): void => stepBy(cell[0] - cur!.run.at[0], cell[1] - cur!.run.at[1], true);
export const walking = (): boolean => !!cur && cur.path.length > 0;
/** Stop a walk in hand (a tap on the board, Escape, the stop button). Returns whether there was one. */
export function halt(): boolean {
  if (!cur || !cur.path.length) return false;
  stopWalk();
  emit();
  return true;
}

// ---------- what the party does where it stands ----------
function act(fn: (d: Dungeon) => any, box?: string): void {
  const d = cur;
  if (!d || blocked()) return;
  stopWalk();
  commit(fn(d), box);
  emit();
}
export const search = (): void => act((d) => D.search(d.plan, d.run, modsOf()));
export const openBox = (id: string, force = false): void => act((d) => D.open(d.plan, d.run, id, modsOf(), { force }), id);
export const unlock = (id: string): void => act((d) => D.unlock(d.plan, d.run, id, modsOf()));
export const disarm = (id: string): void => act((d) => D.disarm(d.plan, d.run, id, modsOf()));
export const drinkSpring = (id: string): void => act((d) => D.use(d.plan, d.run, id));
export function descend(): void {
  const d = cur;
  if (!d || blocked()) return;
  stopWalk();
  const res = D.descend(d.plan, d.run);
  commit(res);
  if (res.down) {
    load(res.to, { light: res.light });
  }
  emit();
}
/** The way back to where this floor was entered, and its minutes; null at the entrance itself or when no known way leads there. */
export function wayOut(d: Dungeon): { path: Cell[]; minutes: number } | null {
  const [x, y] = d.plan.entry as Cell;
  if (d.run.at[0] === x && d.run.at[1] === y) return null;
  const path = D.pathTo(d.plan, d.run, [x, y]) as Cell[] | null;
  return path?.length ? { path, minutes: path.length * D.RULES.minutes.step } : null;
}
/** The way out: at the entrance of the first floor the party leaves; on a lower floor it goes up the stairs. */
export function leave(): void {
  const d = cur;
  if (!d || blocked()) return;
  stopWalk();
  const res = D.leave(d.plan, d.run);
  if (!res.ok) {
    push(t(`dg.err.${STEP_ERRORS.includes(res.error) ? key(res.error) : "other"}`), "bad");
    return emit();
  }
  if (res.up) {
    commit(res);
    load(res.to, { light: res.light, up: true });
    return emit();
  }
  const name = d.place.name;
  closeDungeon();
  toast(t(res.cleared ? "dg.left.cleared" : "dg.left", { name }));
}

// ---------- the fight ----------
function startFight(spec: any): void {
  const d = cur;
  const g = game();
  if (!d || !spec) return;
  try {
    const setup: any = L.dungeonBattleSetup(g.st, g.grid, d.place.id, spec, d.plan.theme);
    if (!setup) throw new Error("no setup");
    d.fight = spec;
    openBattle(setup, SAVE_ID, t(spec.boss ? "dg.fight.boss" : "dg.fight.title"), heroSex(g.st));
  } catch (e) {
    console.error("freemarch: the dungeon fight did not start", e);
    d.fight = spec;
    failFight();
    return;
  }
  stopWalk();
  emit();
}
/** The grid battle is over: the world takes its result, then the dungeon's own rule says what the room is now. */
export function finishFight(): void {
  const d = cur;
  const g = game();
  const outcome = battleOutcome();
  if (!d || !d.fight || !outcome) return;
  const spec = d.fight;
  const r: any = L.resolveDungeonBattle(g.st, g.grid, d.place.id, spec, outcome);
  closeBattle();
  d.fight = null;
  if (!r.ok) {
    toast(t("battle.failed"));
    D.afterFight(d.plan, d.run, { band: "miss", fled: true });
    return emit();
  }
  worldChanged(r.events);
  const after = D.afterFight(d.plan, d.run, { band: outcome.band, fled: !!outcome.fled });
  if (r.won) push(t("dg.won"), "good");
  commit(after);
  if (r.downed) {
    const name = d.place.name;
    cur = null;
    toast(t("dg.carried", { name }));
    markDirty(true);
  }
  emit();
}
/** The battle screen broke: back as after a lost fight. */
export function failFight(): void {
  const d = cur;
  closeBattle();
  if (!d) return;
  d.fight = null;
  toast(t("battle.failed"));
  commit(D.afterFight(d.plan, d.run, { band: "miss", fled: true }));
  emit();
}

// ---------- the view of the board: zoom and pan are the screen's, kept here so they outlive a redraw ----------
export const ZOOM = { min: 0.6, max: 2, step: 1.25 };
let zoom = 1;
export const zoomNow = (): number => zoom;
export function setZoom(z: number): void {
  zoom = Math.max(ZOOM.min, Math.min(ZOOM.max, z));
  emit();
}
// ---------- what the screen needs ----------
export const viewOf = (d: Dungeon): any => D.view(d.plan, d.run);
const near = (a: Cell, o: { x: number; y: number }): boolean => Math.max(Math.abs(a[0] - o.x), Math.abs(a[1] - o.y)) <= 1;
/** What can be done next to the party now, from what the party has seen. */
export function nearby(d: Dungeon, v: any): { boxes: any[]; doors: any[]; traps: any[]; springs: any[]; stairs: any | null; entrance: boolean } {
  const at = d.run.at as Cell;
  return {
    boxes: v.boxes.filter((b: any) => b.state !== "open" && near(at, b)),
    doors: v.doors.filter((x: any) => x.state === "locked" && near(at, x)),
    traps: v.traps.filter((x: any) => x.state === "found" && near(at, x)),
    springs: v.features.filter((f: any) => !f.used && near(at, f)),
    stairs: v.stairs && near(at, v.stairs) ? v.stairs : null,
    entrance: at[0] === d.plan.entry[0] && at[1] === d.plan.entry[1],
  };
}

// the preview page (`?mock=1`) drives the layer from the console
if (MOCK) (window as any).__kmDungeon = { D, enterDungeon, closeDungeon, walkTo, stepBy, search, openBox, leave, descend, dungeon: () => cur, view: () => (cur ? viewOf(cur) : null) };
