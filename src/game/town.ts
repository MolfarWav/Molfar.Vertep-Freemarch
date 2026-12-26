// The town layer: where the party stands inside a village or town. The rules (quarters, plans, walking,
// minutes) are plugins/town/plugin.js, imported as its byte copy src/shared/town.js. Where the party stands in a town is
// not saved: a reload puts it back on the world map at the place. The town itself is: its quarter graph and
// each quarter's plan go to the save when first made and are read back ever after, so no update moves a building. Entering, the walk's own real-time pace and charging the world
// for the cells walked are copied from this repository's branch codex/town-layer-91 (commit 77eb8d5), src/game/town.ts.
import { useSyncExternalStore } from "react";
import * as L from "@/shared/land.js";
import * as T from "@/shared/town.js";
import * as V from "@/shared/voice.js";
import { call, MOCK } from "@/lib/api";
import { currentLang } from "@/lib/i18n";
import { SAVE_ID, camp, game, openGuild, passTime, pauseGame, placeName, saveNow, stillIn, worldNow } from "@/game/store";
import { partyTown } from "@/game/party";
import { HOMES, KEEPERS } from "@/game/keepers";
import { packOf, peopleOf } from "@/ui/town/packs";

export type Cell = [number, number];
export type Card = { building: string } | { gate: string } | { folk: number; kind: string; fig?: string; sexes?: string[]; old?: number } | null;
/** A building the party walks to, through as many quarters as it takes, and what opens at its door. */
export interface Goal { quarter: string; building: string; open: "card" | "board" }
export interface Town {
  place: any;
  people: string;
  input: any;
  graph: any;
  quarter: string;
  plan: any;
  walk: any;
  target: Cell | null;
  exit: string | null; // the side of the gate the party is walking to leave by
  route: string[]; // quarters still to pass after that gate
  goal: Goal | null; // the door the walk is for
  card: Card;
  info: boolean; // a phone: the settlement's own sheet is open
  places: boolean; // the list of the settlement's places is open
  rumours: string[];
  rumourDay: number;
  kept: Kept; // what the save holds of this town
}
// what the save holds of a town: its plans as saved (`plans`), and the same bound to today's pictures (`bound`)
interface Kept {
  plans: Record<string, any>;
  bound: Record<string, any>;
}

let current: Town | null = null;
let revision = 0;
const subscribers = new Set<() => void>();
const emit = () => {
  revision++;
  subscribers.forEach((fn) => fn());
};
export function useTown(): Town | null {
  useSyncExternalStore(
    (fn) => {
      subscribers.add(fn);
      return () => void subscribers.delete(fn);
    },
    () => revision,
  );
  return current;
}
export const town = (): Town | null => current;

// the preview page can try another people or a capital before the world has them (`?mock=1&people=elf&capital=1`)
const preview = (key: string): string | null => (MOCK ? new URLSearchParams(location.search).get(key) : null);

function inputOf(place: any): { input: any; people: string } {
  const g = game();
  const dirs = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
  const rivers = new Set<string>((g.grid.rivers || []).flat().map((xy: number[]) => xy.join(",")));
  const roads: number[] = [];
  let river = rivers.has(`${place.x},${place.y}`);
  dirs.forEach(([dx, dy], i) => {
    const x = place.x + dx, y = place.y + dy;
    if (L.isRoad(g.grid, x, y)) roads.push(i);
    if (rivers.has(`${x},${y}`) || L.terrainAt(g.grid, x, y) === "w") river = true;
  });
  const people = peopleOf(preview("people") || place.race);
  const residents = place.residents.map((id: string) => L.personById(g.st, id)).filter(Boolean).map((p: any) => ({ id: p.id, role: p.role }));
  return {
    people,
    input: {
      seed: g.st.seed,
      place: { id: place.id, kind: place.kind, capital: !!place.capital || preview("capital") === "1" },
      guild: g.st.guild.place === place.id,
      roads,
      river,
      residents,
      sprites: packOf(people).sprites,
    },
  };
}

// the town the save holds, or null (a world from before this, a first visit, a preview with its own people, no answer)
const keepable = (): boolean => !MOCK || (!preview("people") && !preview("capital"));
async function loadKept(place: any): Promise<{ graph: any; plans: Record<string, any> } | null> {
  if (!keepable()) return null;
  try {
    const out = await call<{ town: { graph?: any; plans?: Record<string, any> } | null }>("GET", `/land/saves/${SAVE_ID}/town/${place.id}`);
    return out.town?.graph ? { graph: out.town.graph, plans: out.town.plans || {} } : null;
  } catch {
    return null;
  }
}
// the plan of a quarter: the saved one (pictures bound to today's pack, residents seated again), else made now and kept
function quarterPlan(t: { place: any; input: any; people: string; graph: any; kept: Kept }, quarter: string): any {
  const bound = t.kept.bound[quarter];
  if (bound) return bound;
  const saved = t.kept.plans[quarter];
  if (saved) {
    const plan = T.reseat(t.input, t.graph, T.bindArt(structuredClone(saved), t.input.sprites));
    return (t.kept.bound[quarter] = plan);
  }
  const plan = T.stampArt(planOf(t.input, t.people, t.graph, quarter), t.input.sprites);
  t.kept.bound[quarter] = plan;
  t.kept.plans[quarter] = plan;
  if (keepable()) {
    const body = { graph: t.graph, plans: { [quarter]: plan } };
    call("PUT", `/land/saves/${SAVE_ID}/town/${t.place.id}`, body).catch((e) => console.warn("a town could not be saved; it will be made again from its seed", e));
  }
  return plan;
}

const plans = new Map<string, any>();
function planOf(input: any, people: string, graph: any, quarter: string): any {
  const key = JSON.stringify([input.seed, input.place, people, quarter, input.guild, input.roads, input.river, input.residents]);
  let plan = plans.get(key);
  if (!plan) {
    plan = T.townPlan(input, quarter, graph);
    plans.set(key, plan);
    if (plans.size > 24) plans.delete(plans.keys().next().value!);
  }
  return plan;
}
// the party comes in by the gate that leads back where it came from; from the world map, by a road
function arrive(plan: any, from: string | null): any {
  const gate = plan.gates.find((g: any) => g.quarter === from) || plan.gates.find((g: any) => !g.quarter) || plan.gates[0];
  return T.newWalk(T.entry(plan, gate), T.gateCell(gate));
}

export const settlementKind = (kind: string): boolean => kind === "town" || kind === "village";
let entering = false;
export async function enterTown(place: any): Promise<void> {
  const g = game();
  const blocked = () => !g.st || !place || !settlementKind(place.kind) || g.st.party.at[0] !== place.x || g.st.party.at[1] !== place.y || g.st.party.path.length || g.st.pause;
  if (entering || blocked()) return;
  entering = true;
  const { input, people } = inputOf(place);
  const mine = worldNow();
  const saved = await loadKept(place);
  entering = false;
  if (!stillIn(mine) || blocked() || current) return; // the world moved on (or was left) while the save was read
  const graph = saved?.graph ?? T.townGraph(input);
  const quarter = (graph.quarters.find((q: any) => q.roads.length) || graph.quarters[0]).id;
  const kept: Kept = { plans: saved?.plans ?? {}, bound: {} };
  const plan = quarterPlan({ place, input, people, graph, kept }, quarter);
  if (!g.st.party.rest) pauseGame(); // nothing runs while the player reads cards; a walk passes its own time
  current = { place, people, input, graph, quarter, plan, walk: arrive(plan, null), target: null, exit: null, route: [], goal: null, card: null, info: false, places: false, rumours: [], rumourDay: 0, kept };
  emit();
  void hearRumours();
}
export function leaveTown(): void {
  stop();
  current = null;
  emit();
}
export function showCard(card: Card): void {
  if (!current) return;
  current = { ...current, card, info: false, places: false };
  emit();
}
export function showInfo(info: boolean): void {
  if (!current) return;
  current = { ...current, info, card: null, places: false };
  emit();
}
export function showPlaces(places: boolean): void {
  if (!current) return;
  current = { ...current, places, card: null, info: false };
  emit();
}

// ---------- the places of a settlement ----------
export interface PlaceRow { id: string; kind: string; twin: number } // twin: its number among the quarter's own of its kind, 0 for the only one
export interface QuarterPlaces { quarter: string; places: PlaceRow[] }
/** What a building offers: a house of a family, a barn or a gazebo is not on the list. */
const offers = (b: any): boolean => !HOMES.has(b.kind) && (b.kind === "guild" || !!KEEPERS[b.kind] || b.residents.length > 0);
// the plan of a quarter nobody has walked into yet is drawn to be read, and is not put into the save
const readPlan = (t: Town, quarter: string): any => (t.kept.bound[quarter] || t.kept.plans[quarter] ? quarterPlan(t, quarter) : planOf(t.input, t.people, t.graph, quarter));
/** Every place of the settlement by quarter: the one the party is in first, then the nearest. */
export function townPlaces(t: Town): QuarterPlaces[] {
  const far = (id: string): number => (id === t.quarter ? 0 : T.quarterRoute(t.graph, t.quarter, id)?.length ?? 99);
  return t.graph.quarters
    .map((q: any) => q.id as string)
    .sort((a: string, b: string) => far(a) - far(b))
    .map((quarter: string) => {
      const list = readPlan(t, quarter).buildings.filter(offers);
      const places = list.map((b: any) => {
        const twins = list.filter((o: any) => o.kind === b.kind);
        return { id: b.id, kind: b.kind, twin: twins.length > 1 ? twins.indexOf(b) + 1 : 0 };
      });
      return { quarter, places: places.sort((a: PlaceRow, b: PlaceRow) => Number(b.kind === "guild") - Number(a.kind === "guild")) };
    });
}
export function campOutside(): void {
  leaveTown();
  camp();
}

// ---------- walking ----------
let raf = 0, last = 0, owed = 0;
export const townWalking = (): boolean => !!current && T.walking(current.walk);
function stop(): void {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}
const blocked = (): boolean => {
  const g = game();
  return !g.st || !!g.st.pause || !!g.st.dead || !!g.st.party.rest || !!g.encounter || g.saveState === "error";
};
function halt(): void {
  stop();
  if (!current) return;
  // the token stops where it is: the cell it is crossing to becomes the last one
  current.walk.path = [];
  current = { ...current, target: null, exit: null, route: [], goal: null };
  emit();
}
const gateOn = (t: Town, side: string) => t.plan.gates.find((g: any) => g.side === side);

function go(to: Cell, exit: string | null, route: string[], goal: Goal | null = null): void {
  if (!current || blocked()) return;
  const path = T.findPath(current.plan, current.walk.at, to);
  current.walk.path = path;
  current = { ...current, target: path.length ? (path[path.length - 1] as Cell) : null, exit, route, goal };
  emit();
  if (!T.walking(current.walk)) return arrived();
  if (path.length) partyTown(placeName(current.place.id));
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(step);
  }
}
/** Walk to a cell of this quarter. */
export const walkTo = (to: Cell): void => go(to, null, []);
export function goToDoor(buildingId: string, goal: Goal | null = null): void {
  const b = current?.plan.buildings.find((item: any) => item.id === buildingId);
  if (b) go(b.door, null, [], goal);
}
/** Walk to a building of any quarter; its card (or the guild's board) opens at the door. */
export function goToPlace(quarter: string, building: string, open: Goal["open"] = "card"): void {
  if (!current || blocked()) return;
  const goal: Goal = { quarter, building, open };
  if (quarter === current.quarter) {
    current = { ...current, card: null, info: false, places: false };
    return goToDoor(building, goal);
  }
  goToQuarter(quarter, goal);
}
/** Walk to the gate on this side and leave by it: to the quarter behind it, or out of the settlement. */
export function goThrough(side: string, route: string[] = [], goal: Goal | null = null): void {
  const gate = current && gateOn(current, side);
  if (gate) go(T.gateCell(gate), side, route, goal);
}
/** Walk to another quarter through the gates between. */
export function goToQuarter(id: string, goal: Goal | null = null): void {
  if (!current) return;
  const route = T.quarterRoute(current.graph, current.quarter, id);
  if (!route || !route.length) return;
  const side = current.plan.gates.find((g: any) => g.quarter === route[0])?.side;
  if (!side) return;
  current = { ...current, card: null, info: false, places: false };
  goThrough(side, route.slice(1), goal);
}
function arrived(): void {
  if (!current) return;
  if (!current.exit) {
    const goal = current.goal;
    current = { ...current, target: null, goal: null, ...(goal ? { card: { building: goal.building }, info: false, places: false } : {}) };
    emit();
    if (goal?.open === "board") openGuild();
    return;
  }
  const gate = gateOn(current, current.exit);
  if (!gate?.quarter) return leaveTown();
  const from = current.quarter;
  const plan = quarterPlan(current, gate.quarter);
  const { route, goal } = current;
  current = { ...current, quarter: gate.quarter, plan, walk: arrive(plan, from), target: null, exit: null, route: [], card: null };
  emit();
  if (route.length) {
    const side = plan.gates.find((g: any) => g.quarter === route[0])?.side;
    if (side) goThrough(side, route.slice(1), goal);
  } else if (goal) goToDoor(goal.building, goal);
}
function step(ts: number): void {
  raf = 0;
  if (!current || !T.walking(current.walk)) return;
  if (blocked()) return halt();
  const dt = Math.min(0.5, Math.max(0, (ts - last) / 1000)); // few frames mean bigger steps, not a slower walk
  last = ts;
  const cells = T.stepWalk(current.walk, dt * T.RULES.cellsPerSecond);
  const charge = T.walkCharge(owed, cells, L.RULES.substep);
  owed = charge.owed;
  if (charge.minutes) passTime(charge.minutes);
  if (!current) return; // the passing minutes can end the visit
  if (!T.walking(current.walk)) return arrived();
  if (blocked()) return halt();
  raf = requestAnimationFrame(step);
}

// ---------- heard at the gate ----------
// Code picks the facts and holds plain words for them (the voice plugin); the model only words them, once a visit a
// game day, and the plain words stay when it fails.
export async function hearRumours(): Promise<void> {
  const g = game();
  if (!current || !g.st) return;
  const place = current.place.id;
  const day = L.clockOf(g.st.clock.t).day;
  if (current.rumourDay === day) return;
  const facts = V.gateFacts(g.st, g.words, place);
  const plain: string[] = V.plainRumours(facts, currentLang());
  L.hearNews(g.st, place, facts.map((f: any) => f.id).filter((id: any) => /^d\d+$/.test(id || ""))); // the field book keeps the news told here
  current = { ...current, rumours: plain, rumourDay: day };
  emit();
  let lines: string[] = [];
  const mine = worldNow();
  try {
    await saveNow(); // the plugin reads the stored world
    const r = await call<{ lines?: string[] }>("POST", `/voice/${SAVE_ID}/rumours`, { place });
    lines = r.lines || [];
  } catch {
    // the plain words stay
  }
  if (lines.length && stillIn(mine) && current && current.place.id === place && current.rumourDay === day) {
    current = { ...current, rumours: lines };
    emit();
  }
}
