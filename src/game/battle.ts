// The battle the page is showing: the rules' battle (plugins/battle), what the player has picked but not confirmed,
// the motion in flight and the code that takes the turns nobody steers. The flow of taps follows this repository's
// mock, the design mock: a first tap picks, a second tap or the card confirms.
import { useSyncExternalStore } from "react";
import * as B from "@/shared/battle.js";
import { loadPictures } from "@/game/pictures";
import { partyFigure } from "@/game/hero";
import { currentLang, translate as t } from "@/lib/i18n";
import * as L from "@/shared/land.js";
import { itemName } from "@/shared/land.js";
import { walkMs, type Figure, type Fx, type Pictures } from "@/ui/battle/art";
import { SPELL_FX, SPELL_LIFE, spellLag } from "@/ui/battle/spell-fx";

export type Mode = "move" | "strike" | "ability" | "skill";
/** The type table, indexed by a figure's type. */
export const TYPES: Record<string, (typeof B.RULES.types)["line"]> = B.RULES.types;
export interface BattleUi {
  b: any;
  sex?: "f" | "m"; // the hero's, picked on the start screen: which figurine the hero stands as
  save: string;
  title: string;
  pictures: Pictures;
  sel: string | null;
  mode: Mode;
  skill: string | null; // the learned skill being aimed, in mode "skill"
  ghost: string | null;
  target: string | null;
  auto: boolean;
  controlAll: boolean;
  layer: boolean;
  fx: Fx[];
  now: number;
  walk?: number; // how long the last order's walk takes on the board, in ms
  cast?: number; // how long the last order's spell takes to land, in ms: the next turn waits for it
  log: string;
  past: Said[]; // what happened, the newest first
  why: string | null; // why the last order did not go, until the next tap
  at: string | null; // the cell last tapped: its ground is named over the board
  pick: string | null; // the figure being placed
  menu: boolean;
  book: boolean; // the spell book lies open over the board
  retreatArmed: boolean;
  tutorial: number | null;
}

/** One act of the fight, in words: whose it was, in which round. */
export interface Said { n: number; round: number; side: "us" | "them" | null; text: string }
const PAST_MAX = 60;

const CONTROL = "freemarch:battle-control-all";
const TAUGHT = "freemarch:battle-tutorial";
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    // private mode: asked again next time
  }
};

let ui: BattleUi | null = null;
let version = 0;
const listeners = new Set<() => void>();
const emit = () => {
  version++;
  listeners.forEach((l) => l());
};
export function useBattle(): BattleUi | null {
  useSyncExternalStore((cb) => (listeners.add(cb), () => void listeners.delete(cb)), () => version);
  return ui;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let fxSeq = 0;
const stopTimer = () => {
  if (timer) clearTimeout(timer);
  timer = null;
};
const later = (fn: () => void, ms: number) => {
  stopTimer();
  timer = setTimeout(fn, ms);
};

// ---------- names and figures ----------
export function nameOf(u: any): string {
  if (u.name) return u.name;
  if (u.beast) return t(`battle.beast.${u.beast}`);
  if (u.hero) return t("battle.hero");
  return t(u.max > 1 ? `battle.type.${u.type}.many` : `battle.type.${u.type}`);
}
// Which figurine of its pool a fighter stands as: steady through a battle, different from one to the next.
const figurineOf = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7) % 997;
// Fighters of one look (side, creature, rank, type) take consecutive figurines of their pool from a start the battle's
// seed picks, so no picture repeats in a fight while the pool has an unused one.
const lookOf = (u: any) => `${u.side}|${u.beast || ""}|${u.cmd ? 1 : 0}|${u.type}`;
const worldSeed = (): string => String(ui?.b.seed).split("|battle|")[0]; // the battle's seed starts with the world's (land's `battleSetup`), which may hold a bar of its own
const sexOf = (u: any) => (u.hero ? ui?.sex : u.sex);
const figurineFor = (u: any) => {
  // a person of the party keeps one figurine from fight to fight (src/game/hero.ts `partyFigure`)
  if (u.side === "us" && u.cmd && u.who) return partyFigure(worldSeed(), u.who, u.type, sexOf(u)).v;
  let before = 0;
  for (const x of ui?.b.units || []) {
    if (x.id === u.id) break;
    if (lookOf(x) === lookOf(u)) before++;
  }
  return figurineOf(`${ui?.b.seed}:${lookOf(u)}`) + before;
};
export const toFigure = (u: any): Figure => ({
  id: u.id,
  side: u.side,
  type: u.type,
  name: nameOf(u),
  cmd: u.cmd,
  hero: u.hero,
  beast: u.beast,
  who: u.who,
  ...(u.side === "us" && u.cmd && u.who ? { sex: partyFigure(worldSeed(), u.who, u.type, sexOf(u)).sex } : {}),
  v: figurineFor(u),
  count: u.count,
  max: u.max,
  hp: B.hpShare(u),
  morale: Math.round(u.morale),
  guard: u.guard,
  braced: u.braced,
  c: u.c,
  r: u.r,
});

// ---------- whose turn ----------
export const active = (): any => (ui ? B.activeUnit(ui.b) : null);
/** Whether the player gives this figure its orders. */
export const steers = (u: any): boolean => !!ui && !!u && !ui.auto && u.side === "us" && (ui.controlAll || u.hero);
export const myTurn = (): boolean => steers(active());

// hand the turn on: to the player (the card shows their figure) or to the code, after `delay`
function next(delay: number): void {
  if (!ui) return;
  const u = active();
  if (!u) return stopTimer();
  ui.ghost = null;
  ui.target = null;
  ui.mode = u.moved ? "strike" : "move";
  ui.skill = null;
  ui.sel = u.id;
  if (steers(u)) stopTimer();
  else later(codeStep, delay + (ui.cast || 0));
}

// ---------- applying the rules' events ----------
const ms = { hit: 1350, leave: 1650 };
function addFx(f: any, life: number, wait = 0): void {
  const n = ++fxSeq;
  const mine = ui;
  // numbers over one cell stand one above another, each a moment after the last
  if (f.kind === "hit") {
    const taken = ui!.fx.filter((x: any) => x.kind === "hit" && x.c === f.c && x.r === f.r).map((x: any) => x.row || 0);
    let row = 0;
    while (taken.includes(row)) row++;
    f = { ...f, row };
    wait += row * 160;
  }
  ui!.fx = ui!.fx.concat({ ...f, n, t0: performance.now() + wait });
  setTimeout(() => {
    if (ui !== mine || !ui) return;
    ui.fx = ui.fx.filter((x) => x.n !== n);
    ui.now = performance.now();
    emit();
  }, life + wait);
}
const stillScreen = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Whose doing each event is, starting from the one who acts: the last to strike, cast or strike back, and nobody's for
 *  what poison or burning ground does at the start of a turn. */
export function doers(events: any[], actorId: string | null): (string | null)[] {
  let by = actorId;
  return events.map((e) => {
    if (["strike", "offhand", "counter", "ability", "skill"].includes(e.k)) by = e.id;
    else if (e.k === "poison" || e.k === "burn") by = null;
    return by;
  });
}
/** The effect of the spell cast by `events[i]`: where it starts, where it is aimed and whom it reached. Null when the
 *  event is no spell of the book. */
export function castOf(events: any[], i: number, before: Map<string, any>): any {
  const e = events[i];
  if (e?.k !== "skill" || !SPELL_FX.includes(e.skill)) return null;
  const at = (id: string): [number, number] => { const u = before.get(id); return [u.c, u.r]; };
  const struck: string[] = [];
  const by = doers(events, null);
  for (const [j, x] of events.entries()) {
    if (j <= i) continue;
    if (x.k === "poison" || x.k === "burn") break; // the next figure's turn has begun
    const reached = x.k === "heal" || x.k === "warded" || x.k === "hardened" || (x.k === "hit" && by[j] === e.id) || (x.k === "miss" && x.by === e.id);
    if (reached && !struck.includes(x.id)) struck.push(x.id);
  }
  const to = e.target ? at(e.target) : null;
  const S = (B.BATTLE_ACTIVES as any)[e.skill].spell || {}; // Arcana's older spells have rules of their own
  const free = ([c, r]: number[]) => B.inBoard(c, r) && !ui?.b.blockers[B.key(c, r)];
  const wide = to && e.skill === "flame_wall" ? [to, [to[0], to[1] - 1], [to[0], to[1] + 1]].filter(free) : to && (S.splash || S.blaze) ? [to, ...B.neighbours(to[0], to[1]).filter(free)] : [];
  return { kind: "spell", spell: e.skill, from: at(e.id), to, struck: struck.map(at), area: wide };
}
function order(action: any): boolean {
  if (!ui) return false;
  const b = ui.b;
  const before = new Map<string, any>(b.units.map((u: any) => [u.id, { ...u }]));
  const actor = B.activeUnit(b);
  const out = B.act(b, action);
  if (!out.ok) return false;
  ui.walk = 0;
  ui.why = null;
  ui.cast = 0;
  show(out.events, before, actor?.id ?? null);
  return true;
}
/** Keep a line of the fight for the log. */
function say(text: string, side: Said["side"] = null): void {
  if (ui) ui.past = [{ n: (ui.past[0]?.n ?? 0) + 1, round: ui.b.round, side, text }, ...ui.past].slice(0, PAST_MAX);
}
function show(events: any[], before: Map<string, any>, actorId: string | null): void {
  if (!ui) return;
  // a named figure goes by the first name: the log is one short line
  const who = (id: string) => {
    const u = before.get(id);
    return u.cmd ? nameOf(u).split(" ")[0] : nameOf(u);
  };
  const by = doers(events, actorId);
  const lines: string[] = [];
  let wait = 0; // a spell on its way: what it does shows when it lands
  for (const [i, e] of events.entries()) {
    const cast = stillScreen() ? null : castOf(events, i, before);
    if (cast) {
      ui.cast = wait = spellLag(cast.spell);
      addFx(cast, SPELL_LIFE);
    }
    const plain = wait > 0;
    if (e.k === "move") {
      const steps = Array.isArray(e.path) ? e.path.length : 1;
      addFx({ kind: "move", id: e.id, from: e.from, path: Array.isArray(e.path) ? e.path : undefined }, walkMs(steps) + 100, wait);
      ui.walk = Math.max(ui.walk || 0, walkMs(steps));
      lines.push(t("battle.log.moved", { a: who(e.id) }));
    } else if (e.k === "strike") {
      if (e.close) lines.push(t("battle.log.close", { a: who(e.id) }));
    } else if (e.k === "offhand") {
      lines.push(t("battle.log.offhand", { a: who(e.id) }));
    } else if (e.k === "swap") lines.push(t("battle.log.swap", { a: who(e.id), n: (before.get(e.id)?.kits?.[e.set]?.set ?? e.set + 1) }));
    else if (e.k === "counter") {
      lines.push(t(`battle.log.${e.perk || "counter"}`, { a: who(e.id) }));
    } else if (e.k === "ability") {
      lines.push(t(`battle.log.ability.${e.ability}`, { a: who(e.id) }));
    } else if (e.k === "skill") {
      lines.push(t("battle.log.skill", { a: who(e.id), s: perkName(e.skill) }));
    } else if (e.k === "pinned") lines.push(t("battle.log.pinned", { t: who(e.id) }));
    else if (e.k === "venom") lines.push(t("battle.log.venom", { t: who(e.id) }));
    else if (e.k === "poison") lines.push(t("battle.log.poison", { t: who(e.id) }));
    else if (e.k === "sundered") lines.push(t("battle.log.sundered", { t: who(e.id) }));
    else if (e.k === "hardened") lines.push(t("battle.log.hardened", { t: who(e.id) }));
    else if (e.k === "warded") lines.push(t("battle.log.warded", { t: who(e.id) }));
    else if (e.k === "raised") lines.push(t("battle.log.raised", { t: who(e.id) }));
    else if (e.k === "fire") lines.push(t("battle.log.fire"));
    else if (e.k === "burn") lines.push(t("battle.log.burn", { t: who(e.id) }));
    else if (e.k === "ordered") lines.push(t("battle.log.ordered", { t: who(e.id) }));
    else if (e.k === "surprised") lines.push(t("battle.log.surprised", { t: who(e.id) }));
    else if (e.k === "bought") lines.push(t("battle.log.bought", { t: who(e.id), n: e.n }));
    else if (e.k === "slipped") lines.push(t("battle.log.slipped", { t: who(e.id) }));
    else if (e.k === "hit") {
      const squad = before.get(e.id).max > 1 && e.losses > 0;
      addFx({ kind: "hit", id: e.id, c: e.c, r: e.r, label: `−${squad ? e.losses : e.dmg}`, plain }, ms.hit, wait);
      lines.push(t(`battle.log.${squad ? "losses" : "damage"}${by[i] ? "" : "Own"}`, { a: by[i] ? who(by[i]!) : "", t: who(e.id), n: squad ? e.losses : e.dmg, m: e.morale }));
    } else if (e.k === "miss") {
      addFx({ kind: "hit", id: e.id, c: e.c, r: e.r, label: t("battle.miss"), plain }, ms.hit, wait);
      lines.push(t("battle.log.miss", { a: who(e.by), t: who(e.id) }));
    } else if (e.k === "heal") {
      addFx({ kind: "hit", id: e.id, c: e.c, r: e.r, label: `+${e.n}`, heal: true, plain }, ms.hit, wait);
      lines.push(t("battle.log.heal", { t: who(e.id), n: e.n }));
    } else if (e.k === "rally") lines.push(t("battle.log.rally", { t: who(e.id) }));
    else if (e.k === "pulled") lines.push(t("battle.log.pulled", { a: who(e.by), t: who(e.id) }));
    else if (e.k === "covered") lines.push(t("battle.log.covered", { a: who(e.by), t: who(e.id) }));
    else if (e.k === "rout" || e.k === "fell") {
      const u = before.get(e.id);
      const figure = { ...toFigure(u), c: e.c, r: e.r, morale: 0, hp: e.k === "fell" ? 0 : B.hpShare(u) };
      addFx({ kind: "leave", id: e.id, figure }, ms.leave, wait);
      lines.push(t(`battle.log.${e.k}${u.max > 1 ? "Many" : ""}`, { t: who(e.id) }));
    } else if (e.k === "guard") lines.push(t("battle.log.guard", { a: who(e.id) }));
    else if (e.k === "wait") lines.push(t("battle.log.wait", { a: who(e.id) }));
    else if (e.k === "drink") lines.push(t("battle.log.drink", { a: who(e.id), item: itemName(e.base, currentLang()) }));
  }
  // the last two lines say the most: the blow and what it did
  if (lines.length) {
    ui.log = lines.slice(-2).join(" ");
    say(lines.join(" "), actorId ? before.get(actorId)?.side ?? null : null);
  }
  ui.now = performance.now();
}

function codeStep(): void {
  const u = active();
  if (!ui || !u || steers(u)) return;
  const plan = B.planTurn(ui.b)!;
  const finish = () => {
    const x = active();
    if (!ui || !x || x.id !== u.id) return;
    if (steers(x)) return;
    const action = x.moved && plan.move ? plan.action : B.planTurn(ui.b)!.action;
    if (!order(action)) order({ k: "wait" });
    next(1100);
    emit();
  };
  if (plan.move && order({ k: "move", c: plan.move[0], r: plan.move[1] })) {
    // a long guard may have ended the walker's turn on the way
    // the strike waits for the walk to end: a long walk goes cell by cell (walkMs)
    if (active()?.id === u.id) later(finish, Math.max(700, (ui.walk || 0) + 150));
    else next(1100);
  } else finish();
  emit();
}

// ---------- the player's orders ----------
const done = (delay = 900) => {
  next(delay);
  emit();
};
const learn = (step: number) => {
  if (ui && ui.tutorial !== null && ui.tutorial < step) ui.tutorial = step;
};

export function tap(c: number, r: number): void {
  if (!ui) return;
  const o = B.unitAt(ui.b, c, r);
  const k = B.key(c, r);
  ui.menu = false;
  ui.why = null;
  ui.at = k;
  if (ui.b.phase === "deploy") return tapDeploy(c, r, o);
  const a = active();
  if (!a) return;
  const mine = steers(a);
  if (o) {
    const abilityTargets = ui.mode === "ability" ? B.abilityTargets(ui.b, a) : ui.mode === "skill" && ui.skill ? B.skillTargets(ui.b, a, ui.skill) : null;
    const strikes = o.side !== a.side && B.dist(a, o) <= TYPES[a.type].range;
    if (mine && abilityTargets?.includes(o.id)) {
      ui.target = o.id;
      ui.ghost = null;
      ui.sel = a.id;
    } else if (mine && ui.mode !== "ability" && ui.mode !== "skill" && strikes) {
      if (ui.target === o.id) return confirmTarget();
      ui.target = o.id;
      ui.ghost = null;
      ui.sel = a.id;
    } else {
      ui.sel = o.id;
      ui.target = null;
      ui.ghost = null;
    }
    return emit();
  }
  ui.target = null;
  if (mine && ui.sel === a.id && !a.moved && ui.mode !== "ability" && ui.mode !== "skill" && B.reachCells(ui.b, a)[k] !== undefined) {
    if (ui.ghost === k) return confirmMove();
    ui.ghost = k;
    ui.mode = "move";
  } else {
    ui.ghost = null;
    // a tap on empty ground puts the selection back on the figure whose turn it is
    if (mine) ui.sel = a.id;
  }
  emit();
}
export function confirmMove(): void {
  if (!ui?.ghost || !myTurn()) return;
  const [c, r] = B.unkey(ui.ghost);
  const walker = active().id;
  if (order({ k: "move", c, r })) {
    learn(2);
    if (active()?.id !== walker) return done(); // fell or fled on the way
    ui.mode = "strike";
  }
  ui.ghost = null;
  emit();
}
/** The foes that would strike at the one whose turn it is on the way to the cell chosen, by name, and whether a
 *  careful step (one cell, no strike, the whole turn) would do instead. */
export function partingWarning(): { names: string[]; step: boolean } | null {
  const a = active();
  if (!ui?.ghost || !myTurn() || a.moved) return null;
  const to = B.unkey(ui.ghost) as [number, number];
  const prev = {};
  B.reachCells(ui.b, a, prev);
  const foes: any[] = B.partingOn(ui.b, a, to, prev);
  const names = new Map<string, number>(); // three wolves are "Wolf ×3"
  for (const f of foes) names.set(nameOf(f), (names.get(nameOf(f)) || 0) + 1);
  return foes.length ? { names: [...names].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n)), step: B.dist(a, { c: to[0], r: to[1] }) === 1 } : null;
}
export function carefulStep(): void {
  if (!ui?.ghost || !myTurn()) return;
  const [c, r] = B.unkey(ui.ghost);
  if (order({ k: "step", c, r })) done();
}
/** `close`: a ranged figure's close blow at an adjacent foe instead of the point-blank shot. */
export function confirmTarget(close = false): void {
  if (!ui?.target || !myTurn()) return;
  const action = ui.mode === "skill" ? { k: "skill", id: ui.skill, target: ui.target } : ui.mode === "ability" ? { k: "ability", target: ui.target } : { k: "strike", target: ui.target, ...(close ? { close: true } : {}) };
  if (order(action)) {
    learn(3);
    done();
  }
}
export function cancel(): void {
  if (!ui) return;
  ui.ghost = null;
  ui.target = null;
  ui.why = null;
  if (ui.mode === "ability" || ui.mode === "skill") ui.mode = active()?.moved ? "strike" : "move";
  ui.skill = null;
  emit();
}
/** Why the order in hand cannot be given, in words, or null: a strike with nobody in reach says what to do next. */
export function whyNot(): string | null {
  const a = active();
  if (!ui || !myTurn()) return null;
  if (ui.why || ui.mode !== "strike") return ui.why;
  if (B.standing(ui.b, "them").some((u: any) => B.dist(a, u) <= TYPES[a.type].range)) return null;
  return t(a.moved ? "battle.why.farMoved" : "battle.why.far");
}
/** What a spell does to the foes on the field, as the forecast counts it: the least and the most of its damage. */
export function spellDamage(id: string): { lo: number; hi: number } | null {
  const a = active();
  if (!ui || !a || !(B.BATTLE_ACTIVES as Record<string, { blow?: boolean }>)[id]?.blow) return null;
  const all = B.standing(ui.b, "them").filter((u: any) => u.c >= 0).map((u: any) => B.skillPreview(ui!.b, a, u, id, "strike"));
  return all.length ? { lo: Math.min(...all.map((p: any) => p.lo)), hi: Math.max(...all.map((p: any) => p.hi)) } : null;
}
/** A skill's line without the numbers the book shows on its own: the damage factor and the uses. */
export const spellLine = (id: string): string =>
  perkLine(id).replace(/[,;]? *(damage|шкода|шкоди)? ?×\d+([.,]\d+)?( each| кожному)?/gi, "").replace(/:,/g, ":").replace(/[,;.] *(uses \d+|(одне|два|три|чотири|\d+) використання)\.?$/i, "").trim();
export function setMode(mode: Mode): void {
  if (!ui || !myTurn()) return;
  ui.mode = mode;
  ui.why = null;
  if (mode !== "skill") ui.skill = null;
  ui.sel = active().id;
  ui.ghost = null;
  ui.target = null;
  emit();
}
export function orderAbility(): void {
  const a = active();
  if (!ui || !steers(a) || a.uses <= 0) return;
  if (B.needsTarget(a.type)) {
    if (ui.mode === "ability") return cancel();
    if (!B.abilityTargets(ui.b, a).length) {
      ui.why = t("battle.log.noTarget");
      return emit();
    }
    return setMode("ability");
  }
  if (order({ k: "ability" })) {
    learn(3);
    done();
  }
}
/** A learned skill's name in the page's language. */
export function perkName(id: string): string {
  const p = (L.PERKS as any[]).find((x) => x.id === id) || (L.CREATURE_SKILLS as Record<string, any>)[id];
  return p ? p.name[currentLang()] || p.name.en : id;
}
/** What a learned skill (or a creature's own) does, in the page's language. */
export function perkLine(id: string): string {
  const p = (L.PERKS as any[]).find((x) => x.id === id) || (L.CREATURE_SKILLS as Record<string, any>)[id];
  return p ? p.line[currentLang()] || p.line.en : "";
}
/** The learned skills of the one whose turn it is, with the uses left in this battle. */
export function skillsOf(a: any): { id: string; name: string; left: number }[] {
  if (!a?.skills) return [];
  return Object.entries(a.skills as Record<string, number>).map(([id, left]) => ({ id, name: perkName(id), left }));
}
export function openBook(): void {
  if (!ui || !myTurn()) return;
  cancel(); // a spell being aimed goes back into the book
  ui.book = true;
  emit();
}
export function closeBook(): void {
  if (!ui) return;
  ui.book = false;
  emit();
}
/** How many can be aimed at with a learned skill from here; null when it needs no target. */
export function spellTargets(id: string): number | null {
  const targets = ui && B.skillTargets(ui.b, active(), id);
  return targets ? targets.length : null;
}
/** Use a learned skill: one aimed at oneself goes at once, others wait for a target on the board. */
export function orderSkill(id: string): void {
  const a = active();
  if (!ui || !steers(a) || !(a.skills?.[id] > 0)) return;
  ui.book = false;
  const targets = B.skillTargets(ui.b, a, id);
  if (targets === null) {
    if (order({ k: "skill", id })) {
      learn(3);
      done();
    }
    return;
  }
  if (ui.mode === "skill" && ui.skill === id) return cancel();
  if (!targets.length) {
    ui.why = t("battle.log.noTarget");
    return emit();
  }
  setMode("skill");
  ui.skill = id;
  emit();
}
/** Another weapon set into the hands of the one whose turn it is: it takes the move; the turn goes on. */
export function swapSet(n: number): void {
  if (!ui || !myTurn()) return;
  if (order({ k: "swap", set: n })) {
    ui.mode = "strike";
    ui.ghost = null;
    ui.target = null;
    emit();
  }
}
/** The weapon sets of a figure to switch to: index into its `kits`, the set's number and its figure type. */
export function setsOf(a: any): { i: number; n: number; type: string }[] {
  if (!a?.kits || a.kits.length < 2) return [];
  return a.kits.map((k: any, i: number) => ({ i, n: k.set, type: k.type })).filter((x: any) => x.i !== (a.kitAt || 0));
}
export function guard(): void {
  if (myTurn() && order({ k: "guard" })) done();
}
export function endTurn(): void {
  if (myTurn() && order({ k: "wait" })) done(500);
}
/** The one whose turn it is drinks from their belt instead of the whole turn. */
export function drink(item: string): void {
  if (myTurn() && order({ k: "drink", item })) done();
}
/** What can be drunk right now: by the one whose turn it is, before moving, when hurt. One entry for each kind. */
export function draughts(): { id: string; name: string }[] {
  const a = active();
  if (!ui || !myTurn() || !a.who || a.moved || a.pool >= a.per * a.count) return [];
  const belt: { id: string; base: string }[] = (ui.b.belt || []).filter((x: any) => (x.who || "hero") === a.who);
  return belt.filter((x, i) => belt.findIndex((y) => y.base === x.base) === i).map((x) => ({ id: x.id, name: itemName(x.base, currentLang()) }));
}
export function toggleAuto(): void {
  if (!ui || ui.b.phase !== "fight") return;
  ui.auto = !ui.auto;
  next(400);
  emit();
}
export function toggleControl(): void {
  if (!ui) return;
  ui.controlAll = !ui.controlAll;
  write(CONTROL, ui.controlAll ? "1" : "0");
  const a = active();
  ui.log = t(ui.controlAll ? "battle.log.youAll" : "battle.log.youHero");
  // the turn changes hands at once when it is a companion's
  if (a && a.side === "us" && !a.hero) next(500);
  emit();
}
export function toggleLayer(): void {
  if (ui) ui.layer = !ui.layer;
  emit();
}
export function toggleMenu(open?: boolean): void {
  if (!ui) return;
  ui.menu = open ?? !ui.menu;
  ui.retreatArmed = false;
  emit();
}
/** Retreat asks once: the first press arms it, the second leaves the field. */
export function retreatBattle(): void {
  if (!ui) return;
  if (!ui.retreatArmed) {
    ui.retreatArmed = true;
    return emit();
  }
  stopTimer();
  B.retreat(ui.b);
  ui.menu = false;
  ui.log = t("battle.log.retreat");
  say(ui.log, "us");
  emit();
}
export function selectFigure(id: string): void {
  if (!ui) return;
  ui.sel = id;
  ui.ghost = null;
  ui.target = null;
  emit();
}

// ---------- placing the party ----------
function tapDeploy(c: number, r: number, o: any): void {
  if (!ui) return;
  if (o && o.side === "them") {
    ui.sel = o.id;
    ui.pick = null;
    return emit();
  }
  if (o && (!ui.pick || ui.pick === o.id)) {
    ui.pick = o.id;
    ui.sel = o.id;
    return emit();
  }
  if (ui.pick && B.deploy(ui.b, ui.pick, c, r)) {
    ui.sel = ui.pick;
    const nextOne = ui.b.units.find((x: any) => x.side === "us" && x.c < 0);
    ui.pick = nextOne?.id ?? null;
    ui.log = t(nextOne ? "battle.log.placeNext" : "battle.log.placed", { a: nextOne ? nameOf(nextOne) : "" });
  }
  emit();
}
export function pickFigure(id: string): void {
  if (!ui) return;
  ui.pick = id;
  ui.sel = id;
  emit();
}
export function placeAll(): void {
  if (!ui || ui.b.phase !== "deploy") return;
  B.autoDeploy(ui.b);
  ui.pick = null;
  ui.log = t("battle.log.placed", { a: "" });
  emit();
}
export function beginBattle(): void {
  if (!ui || !B.startBattle(ui.b)) return;
  learn(1); // the placing hint is done with
  ui.pick = null;
  ui.log = t("battle.log.start");
  learn(1);
  done(900);
}

export function closeTutorial(): void {
  if (!ui) return;
  ui.tutorial = null;
  write(TAUGHT, "1");
  emit();
}

// ---------- opening and closing ----------
export function openBattle(setup: any, save: string, title: string, sex?: "f" | "m"): void {
  stopTimer();
  const b = B.createBattle(setup);
  ui = {
    b,
    sex,
    save,
    title,
    pictures: {},
    sel: "hero",
    mode: "move",
    skill: null,
    ghost: null,
    target: null,
    auto: false,
    controlAll: read(CONTROL) === "1",
    layer: true,
    fx: [],
    now: performance.now(),
    log: b.phase === "deploy" ? t("battle.log.place") : t("battle.log.night"),
    past: [],
    why: null,
    at: null,
    pick: null,
    menu: false,
    book: false,
    retreatArmed: false,
    tutorial: read(TAUGHT) ? null : b.phase === "deploy" ? 0 : 1,
  };
  if (b.phase === "deploy") ui.pick = "hero";
  const mine = ui;
  void loadPictures(save)
    .then((pictures) => {
      mine.pictures = pictures;
      emit();
    })
    .catch(() => undefined);
  if (b.phase === "fight") next(1200);
  emit();
}
export function closeBattle(): void {
  stopTimer();
  ui = null;
  emit();
}
export const battleOutcome = (): any => (ui && ui.b.phase === "over" ? B.outcomeOf(ui.b) : null);
