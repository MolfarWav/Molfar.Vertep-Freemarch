// Fill empty: the blank card fields of a person, a companion or the hero, proposed by the model as a draft. The voice plugin's `fill` route
// asks, keeps the draft in `fills.json` and writes the card only when the player takes it; this module is the page's side:
// it remembers the drafts it has seen, calls the route and hands the stored card back to the words the page holds.
// Nothing here decides a rule, and no model call sits in the clock: the player presses the button.
// The hero (id "hero") is the player's own: their draft comes from the start screen's `hero` route, stays in the page and is
// written into the profile fields. A companion's temperament read from their story (`askTemper`) is the same kind of draft.
import * as L from "@/shared/land.js";
import * as V from "@/shared/voice.js";
import { call } from "@/lib/api";
import { currentLang, translate } from "@/lib/i18n";
import { heroCard, mateCardOwn } from "@/game/party";
import { titleNamed } from "@/game/hero";
import { SAVE_ID, draftHero, game, markDirty, mateByPerson, notify, placeName, saveNow, setHeroProfile, stillIn, toast, worldNow } from "@/game/store";

export type FillField = "look" | "manner" | "wants" | "fears" | "speech" | "backstory";
export type Temper = Record<string, number>;
export interface FillDraft { fields: Partial<Record<FillField, string>>; at: number }
type Card = NonNullable<ReturnType<typeof game>["words"]["people"][string]["card"]>;

const drafts = new Map<string, FillDraft>();
const asking = new Set<string>();
const tempers = new Map<string, Temper>();
let loaded = false;
// the drafts belong to one world: a switch of worlds drops them, and an answer for the world left is not kept
let seen = -1;
function fresh(): number {
  const now = worldNow();
  if (now !== seen) {
    seen = now;
    drafts.clear();
    asking.clear();
    tempers.clear();
    loaded = false;
  }
  return now;
}

export const FILL_ORDER = Object.keys(V.FILL_FIELDS) as FillField[];
const HERO_ORDER = FILL_ORDER.filter((k): k is keyof typeof V.HERO_FIELDS & FillField => k in V.HERO_FIELDS);
/** The draft waiting for this person, if any. */
export const fillDraft = (id: string): FillDraft | null => (fresh(), drafts.get(id) ?? null);
export const fillAsking = (id: string): boolean => (fresh(), asking.has(id));
/** The card fields that have no words yet (the model's card; the plain card is only a stand-in). */
export function emptyCardFields(id: string): FillField[] {
  if (id === "hero") return HERO_ORDER.filter((k) => !heroCard()[k]?.trim());
  const m = mateByPerson(id);
  return V.emptyFields(m ? mateCardOwn(m.who) : game().words.people[id]?.card) as FillField[];
}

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
  const m = mateByPerson(id);
  if (m) g.words.party = { ...(g.words.party || {}), [m.who]: { name: m.name, type: m.type, card } };
}
function setDraft(id: string, d: FillDraft | null | undefined): void {
  if (d && Object.keys(d.fields).length) drafts.set(id, d);
  else drafts.delete(id);
}

// The hero as the `hero` route takes them: what is written stays, and the road so far as the guild rank, days and titles.
async function heroDraft(): Promise<FillDraft | null> {
  const st = game().st;
  const p = st.party;
  const lang = currentLang();
  const now = { days: L.clockOf(st.clock.t).day, rank: p.rank, titles: L.heroTitles(st).slice(0, 4).map((x: string) => titleNamed(st, x, "en", placeName)) };
  const fields = await draftHero({ name: p.name || "", sex: p.sex || "", calling: p.sheet.calling, profile: heroCard() }, st.lang || lang, "", now);
  return fields ? { fields, at: st.clock.t } : null;
}

/** Ask for a draft. A failed or late model changes nothing; the player is told in a line. */
export async function askFill(id: string, again = false): Promise<void> {
  const mine = fresh();
  if (asking.has(id)) return;
  asking.add(id);
  notify();
  try {
    // the plugin reads the stored world, and a companion may have joined since it was stored
    if (id !== "hero") await saveNow();
    const r: { draft?: FillDraft; nothing?: boolean } = id === "hero"
      ? { draft: (await heroDraft()) ?? undefined }
      : await call("POST", `/voice/${SAVE_ID}/fill`, { person: id, ...(again ? { again: true } : {}) });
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
  if (id === "hero") {
    const have = drafts.get(id)?.fields ?? {};
    const blank = emptyCardFields(id);
    const left = { ...have };
    for (const k of fields ?? HERO_ORDER) {
      if (have[k] && blank.includes(k)) setHeroProfile(k as (typeof HERO_ORDER)[number], have[k]!);
      delete left[k];
    }
    setDraft(id, { fields: left, at: game().st.clock.t });
    notify();
    return;
  }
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
  if (id === "hero") return;
  try {
    await call("POST", `/voice/${SAVE_ID}/fill`, { person: id, step: "discard" });
  } catch {
    // a draft that could not be dropped on the server comes back at the next session and is dropped again
  }
}

// ---------- the temperament read from a companion's story ----------
/** Where each word stands in its list (0 to 4), as the model read it; null when nothing waits. */
export const temperDraft = (id: string): Temper | null => (fresh(), tempers.get(id) ?? null);
export const temperAsking = (id: string): boolean => (fresh(), asking.has(`soul:${id}`));
/** A companion whose card is written and whose temperament was not read yet: land takes one reading a person. */
export const temperOpen = (id: string): boolean => {
  const m = mateByPerson(id);
  return !!m && !!mateCardOwn(m.who) && !L.personById(game().st, id)?.temper;
};
export async function askTemper(id: string): Promise<void> {
  const mine = fresh();
  const key = `soul:${id}`;
  if (asking.has(key)) return;
  asking.add(key);
  notify();
  try {
    await saveNow();
    const r = await call<{ temper?: Temper }>("POST", `/voice/${SAVE_ID}/soul`, { person: id });
    if (!stillIn(mine)) return;
    if (r.temper) tempers.set(id, r.temper);
    else toast(translate("temper.failed"));
  } catch {
    if (stillIn(mine)) toast(translate("temper.failed"));
  } finally {
    if (stillIn(mine)) asking.delete(key);
    notify();
  }
}
export function takeTemper(id: string): void {
  fresh();
  const t = tempers.get(id);
  if (t && L.takeTemper(game().st, id, t).ok) markDirty(true);
  tempers.delete(id);
  notify();
}
export function dropTemper(id: string): void {
  fresh();
  tempers.delete(id);
  notify();
}
