// The page's side of the townsfolk: a walking figure becomes a person on the first talk, may be
// helped with their trouble (a text quest) and, in time, asked to come along. The rules are land's.
import * as L from "@/shared/land.js";
import { applyStep, closeTalk, game, markDirty, openPause, openTalk } from "@/game/store";

const ERR = "folk.err";

/** Talk to the figure `key` of this settlement; `kind` is the figurine's trade, `fig` the figurine itself, `figure` its tags. */
export function talkToFolk(placeId: string, key: string, kind: string, fig?: string, figure?: { sexes?: string[]; old?: number }): void {
  const r: any = L.meetFolk(game().st, placeId, key, kind, fig, figure);
  if (!r.ok) return void applyStep(r, ERR);
  markDirty();
  openTalk(r.id);
}
// The trade of the buildings that have a keeper: a person made at the door the first time and the same one
// after. The key carries the building's kind and its number among that kind in the quarter, with a hyphen so that
// `meetFolk` never drops a keeper to make room for a passer-by.
export const KEEPERS: Record<string, string> = {
  smithy: "smith", inn: "innkeeper", tavern: "innkeeper", chapel: "priest", shrine: "priest",
  markethall: "merchant", storehouse: "merchant", tailor: "merchant", butcher: "merchant", tannery: "merchant",
  // the crafts and the offices: a shop where the trade has one (`SHOPS` of land), else a person to talk to
  bakery: "baker", alchemist: "herbalist", potter: "potter", dyer: "dyer", scribe: "scribe",
  temple: "priest", monastery: "priest", townhall: "elder", manor: "noble", barracks: "soldier", keep: "soldier", tower: "guard",
  lighthouse: "guard", stonemason: "porter", boathouse: "porter", workshop: "man", bathhouse: "woman",
  windmill: "farmer", mill: "farmer", greenhouse: "farmer",
};
/** The houses where a household lives: a knock at the door makes the family's speaker the first time and the same one after. */
export const HOMES = new Set(["house", "cottage", "farmhouse"]);
export function knock(placeId: string, quarter: string, plan: { buildings: any[] }, b: any): void {
  const n = Math.max(0, plan.buildings.filter((x) => x.kind === b.kind).indexOf(b));
  // no hyphen in the key: a household is a passer-by of the settlement's forty, and the oldest unhelped one makes room
  const key = `${b.kind}${quarter.replace(/[^a-z0-9]/g, "")}`.slice(0, 22) + `:${n}`;
  talkToFolk(placeId, key, (Number(b.seed) || n) % 2 ? "woman" : "man");
}
export function talkToKeeper(placeId: string, quarter: string, plan: { buildings: any[] }, b: any): void {
  const kind = KEEPERS[b.kind];
  if (!kind) return;
  const n = plan.buildings.filter((x) => x.kind === b.kind).indexOf(b);
  talkToFolk(placeId, `${b.kind}-${quarter}:${Math.max(0, n)}`, kind);
}
export function helpFolk(id: string): void {
  if (!applyStep(L.offerHelp(game().st, id), ERR)) return;
  closeTalk();
  openPause();
}
export const askFolk = (id: string): boolean => applyStep(L.askJoin(game().st, id), ERR);
/** Talk to somebody walking a road: land makes their speaker a person the first time; the talk opens
 *  as an encounter's does, since they stand in no place. */
export function talkOnRoad(travellerId: string): void {
  const { st, grid } = game();
  const r: any = L.meetTraveller(st, grid, travellerId);
  if (!r.ok) return void applyStep(r, "road.err");
  markDirty();
  openTalk(r.id, true);
}
/** Attack a townsman: land calls the settlement's watch, and the encounter opens on their fight. */
export function attackHere(id: string): void {
  const { st, grid } = game();
  if (!applyStep(L.attackFolk(st, grid, id), ERR)) return;
  closeTalk();
  openPause();
}
/** Demand payment of a village (its id) or a merchant (theirs): the roll is shown; a miss brings the watch. */
export function extortHere(id: string): void {
  const { st, grid } = game();
  const r: any = L.extort(st, grid, id);
  if (!applyStep({ ...r, roll: r.result?.roll }, ERR)) return;
  if (!st.pause) return;
  closeTalk();
  openPause();
}
/** Set upon somebody walking a road: land makes the pause of the crime, and the encounter opens on it. */
export function robOnRoad(travellerId: string): void {
  const { st, grid } = game();
  const r: any = L.robTraveller(st, grid, travellerId);
  if (!applyStep(r, "road.err")) return;
  openPause();
}
