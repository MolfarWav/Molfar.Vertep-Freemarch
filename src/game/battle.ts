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

export type Mode = "move" | "strike" | "ability" | "skill";
/** The type table, indexed by a figure's type. */
export const TYPES: Record<string, (typeof B.RULES.types)["line"]> = B.RULES.types;
export interface BattleUi {
  b: any;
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
  log: string;
  pick: string | null; // the figure being placed
  menu: boolean;
  retreatArmed: boolean;
  tutorial: number | null;
}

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
const worldSeed = (): string => String(ui?.b.seed).split("|")[0]; // the battle's seed starts with the world's (land's `battleSetup`)
const figurineFor = (u: any) => {
  // a person of the party keeps one figurine from fight to fight (src/game/hero.ts `partyFigure`)
  if (u.side === "us" && u.cmd && u.who) return partyFigure(worldSeed(), u.who, u.type, u.sex).v;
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
  ...(u.side === "us" && u.cmd && u.who ? { sex: partyFigure(worldSeed(), u.who, u.type, u.sex).sex } : {}),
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
  else later(codeStep, delay);
}

// ---------- applying the rules' events ----------
const ms = { hit: 1350, leave: 1650 };
function addFx(f: any, life: number): void {
  const n = ++fxSeq;
  const mine = ui;
  ui!.fx = ui!.fx.concat({ ...f, n, t0: performance.now() });
  setTimeout(() => {
    if (ui !== mine || !ui) return;
    ui.fx = ui.fx.filter((x) => x.n !== n);
    ui.now = performance.now();
    emit();
  }, life);
}
function order(action: any): boolean {
  if (!ui) return false;
  const b = ui.b;
  const before = new Map<string, any>(b.units.map((u: any) => [u.id, { ...u }]));
  const actor = B.activeUnit(b);
  const out = B.act(b, action);
  if (!out.ok) return false;
  ui.walk = 0;
  show(out.events, before, actor?.id ?? null);
  return true;
}
function show(events: any[], before: Map<string, any>, actorId: string | null): void {
  if (!ui) return;
  // a named figure goes by the first name: the log is one short line
  const who = (id: string) => {
    const u = before.get(id);
    return u.cmd ? nameOf(u).split(" ")[0] : nameOf(u);
  };
  let by = actorId;
  const lines: string[] = [];
  for (const e of events) {
    if (e.k === "move") {
      const steps = Array.isArray(e.path) ? e.path.length : 1;
      addFx({ kind: "move", id: e.id, from: e.from, path: Array.isArray(e.path) ? e.path : undefined }, walkMs(steps) + 100);
      ui.walk = Math.max(ui.walk || 0, walkMs(steps));
      lines.push(t("battle.log.moved", { a: who(e.id) }));
    } else if (e.k === "strike") {
      by = e.id;
      if (e.close) lines.push(t("battle.log.close", { a: who(e.id) }));
    } else if (e.k === "offhand") {
      by = e.id;
      lines.push(t("battle.log.offhand", { a: who(e.id) }));
    } else if (e.k === "swap") lines.push(t("battle.log.swap", { a: who(e.id), n: (before.get(e.id)?.kits?.[e.set]?.set ?? e.set + 1) }));
    else if (e.k === "counter") {
      by = e.id;
      lines.push(t(`battle.log.${e.perk || "counter"}`, { a: who(e.id) }));
    } else if (e.k === "ability") {
      by = e.id;
      lines.push(t(`battle.log.ability.${e.ability}`, { a: who(e.id) }));
    } else if (e.k === "skill") {
      by = e.id;
      lines.push(t("battle.log.skill", { a: who(e.id), s: perkName(e.skill) }));
    } else if (e.k === "pinned") lines.push(t("battle.log.pinned", { t: who(e.id) }));
    else if (e.k === "venom") lines.push(t("battle.log.venom", { t: who(e.id) }));
    else if (e.k === "poison") lines.push(t("battle.log.poison", { t: who(e.id) }));
    else if (e.k === "sundered") lines.push(t("battle.log.sundered", { t: who(e.id) }));
    else if (e.k === "raised") lines.push(t("battle.log.raised", { a: who(e.by), t: who(e.id) }));
    else if (e.k === "fire") lines.push(t("battle.log.fire"));
    else if (e.k === "burn") lines.push(t("battle.log.burn", { t: who(e.id) }));
    else if (e.k === "ordered") lines.push(t("battle.log.ordered", { t: who(e.id) }));
    else if (e.k === "surprised") lines.push(t("battle.log.surprised", { t: who(e.id) }));
    else if (e.k === "bought") lines.push(t("battle.log.bought", { t: who(e.id), n: e.n }));
    else if (e.k === "slipped") lines.push(t("battle.log.slipped", { t: who(e.id) }));
    else if (e.k === "hit") {
      const squad = before.get(e.id).max > 1 && e.losses > 0;
      addFx({ kind: "hit", id: e.id, c: e.c, r: e.r, label: `−${squad ? e.losses : e.dmg}` }, ms.hit);
      lines.push(t(squad ? "battle.log.losses" : "battle.log.damage", { a: who(by!), t: who(e.id), n: squad ? e.losses : e.dmg, m: e.morale }));
    } else if (e.k === "miss") {
      addFx({ kind: "hit", id: e.id, c: e.c, r: e.r, label: t("battle.miss") }, ms.hit);
      lines.push(t("battle.log.miss", { a: who(e.by), t: who(e.id) }));
    } else if (e.k === "heal") {
      addFx({ kind: "hit", id: e.id, c: e.c, r: e.r, label: `+${e.n}`, heal: true }, ms.hit);
      lines.push(t("battle.log.heal", { t: who(e.id), n: e.n }));
    } else if (e.k === "rally") lines.push(t("battle.log.rally", { t: who(e.id) }));
    else if (e.k === "pulled") lines.push(t("battle.log.pulled", { a: who(e.by), t: who(e.id) }));
    else if (e.k === "covered") lines.push(t("battle.log.covered", { a: who(e.by), t: who(e.id) }));
    else if (e.k === "rout" || e.k === "fell") {
      const u = before.get(e.id);
      const figure = { ...toFigure(u), c: e.c, r: e.r, morale: 0, hp: e.k === "fell" ? 0 : B.hpShare(u) };
      addFx({ kind: "leave", id: e.id, figure }, ms.leave);
      lines.push(t(`battle.log.${e.k}${u.max > 1 ? "Many" : ""}`, { t: who(e.id) }));
    } else if (e.k === "guard") lines.push(t("battle.log.guard", { a: who(e.id) }));
    else if (e.k === "wait") lines.push(t("battle.log.wait", { a: who(e.id) }));
    else if (e.k === "drink") lines.push(t("battle.log.drink", { a: who(e.id), item: itemName(e.base, currentLang()) }));
  }
  // the last two lines say the most: the blow and what it did
  if (lines.length) ui.log = lines.slice(-2).join(" ");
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
  if (ui.mode === "ability" || ui.mode === "skill") ui.mode = active()?.moved ? "strike" : "move";
  ui.skill = null;
  emit();
}
export function setMode(mode: Mode): void {
  if (!ui || !myTurn()) return;
  ui.mode = mode;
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
      ui.log = t("battle.log.noTarget");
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
/** Use a learned skill: one aimed at oneself goes at once, others wait for a target on the board. */
export function orderSkill(id: string): void {
  const a = active();
  if (!ui || !steers(a) || !(a.skills?.[id] > 0)) return;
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
    ui.log = t("battle.log.noTarget");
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
export function openBattle(setup: any, save: string, title: string): void {
  stopTimer();
  const b = B.createBattle(setup);
  ui = {
    b,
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
    pick: null,
    menu: false,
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
