// Fill empty: a person's blank card fields, proposed by the model as a draft. The voice plugin's `fill` route
// asks, keeps the draft in `fills.json` and writes the card only when the player takes it; this module is the page's side:
// it remembers the drafts it has seen, calls the route and hands the stored card back to the words the page holds.
// Nothing here decides a rule, and no model call sits in the clock: the player presses the button.
import * as V from "@/shared/voice.js";
import { call } from "@/lib/api";
import { translate } from "@/lib/i18n";
import { SAVE_ID, game, notify, stillIn, toast, worldNow } from "@/game/store";

export type FillField = "look" | "manner" | "wants" | "fears" | "speech" | "backstory";
export interface FillDraft { fields: Partial<Record<FillField, string>>; at: number }
type Card = NonNullable<ReturnType<typeof game>["words"]["people"][string]["card"]>;

const drafts = new Map<string, FillDraft>();
const asking = new Set<string>();
let loaded = false;
// the drafts belong to one world: a switch of worlds drops them, and an answer for the world left is not kept
let seen = -1;
function fresh(): number {
  const now = worldNow();
  if (now !== seen) {
    seen = now;
    drafts.clear();
    asking.clear();
    loaded = false;
  }
  return now;
}

export const FILL_ORDER = Object.keys(V.FILL_FIELDS) as FillField[];
/** The draft waiting for this person, if any. */
export const fillDraft = (id: string): FillDraft | null => (fresh(), drafts.get(id) ?? null);
export const fillAsking = (id: string): boolean => (fresh(), asking.has(id));
/** The card fields that have no words yet (the model's card; the plain card is only a stand-in). */
export const emptyCardFields = (id: string): FillField[] => V.emptyFields(game().words.people[id]?.card) as FillField[];

/** Read the drafts that earlier sessions left, once. */
export async function loadFills(): Promise<void> {
  const mine = fresh();
  if (loaded) return;
  loaded = true;
  try {
    const r = await call<{ drafts?: Record<string, FillDraft> }>("GET", `/voice/${SAVE_ID}/fills`);
    if (!stillIn(mine)) return;
    for (const [id, d] of Object.entries(r.drafts ?? {})) drafts.set(id, d);
    notify();
  } catch {
    if (stillIn(mine)) loaded = false; // read again at the next look
  }
}

function keepCard(id: string, card: Card): void {
  const g = game();
  g.words.people = { ...g.words.people, [id]: { ...(g.words.people[id] || {}), card } };
}
function setDraft(id: string, d: FillDraft | null | undefined): void {
  if (d && Object.keys(d.fields).length) drafts.set(id, d);
  else drafts.delete(id);
}

/** Ask for a draft. A failed or late model changes nothing; the player is told in a line. */
export async function askFill(id: string, again = false): Promise<void> {
  const mine = fresh();
  if (asking.has(id)) return;
  asking.add(id);
  notify();
  try {
    const r = await call<{ draft?: FillDraft; plain?: boolean; nothing?: boolean }>("POST", `/voice/${SAVE_ID}/fill`, { person: id, ...(again ? { again: true } : {}) });
    if (!stillIn(mine)) return;
    if (r.draft) setDraft(id, r.draft);
    else if (!r.nothing) toast(translate("fill.failed"));
  } catch {
    if (stillIn(mine)) toast(translate("fill.failed"));
  } finally {
    if (stillIn(mine)) asking.delete(id);
    notify();
  }
}

/** Take the draft, or some of its fields, into the card. */
export async function takeFill(id: string, fields?: FillField[]): Promise<void> {
  const mine = fresh();
  try {
    const r = await call<{ card?: Card; draft?: FillDraft | null }>("POST", `/voice/${SAVE_ID}/fill`, { person: id, step: "accept", ...(fields ? { fields } : {}) });
    if (!stillIn(mine)) return; // the card was kept on the plugin's side; the other world's words load with it
    if (r.card) keepCard(id, r.card);
    setDraft(id, r.draft);
  } catch {
    toast(translate("fill.failed"));
  }
  notify();
}

/** Drop the draft; the card stays as it was. */
export async function dropFill(id: string): Promise<void> {
  fresh();
  drafts.delete(id);
  notify();
  try {
    await call("POST", `/voice/${SAVE_ID}/fill`, { person: id, step: "discard" });
  } catch {
    // a draft that could not be dropped on the server comes back at the next session and is dropped again
  }
}
