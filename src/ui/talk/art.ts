// The painted portraits of the talk window. One backdrop is shared by every portrait (the same
// backdrop for all the looks, and not a plain wall). A person is a set of four looks (`MOODS` in src/lib/portrait.ts),
// painted once and kept in src/ui/art/talk/sets.json with the people, sex, trades and encyclopedia figures it suits.
// `scripts/portrait-cut.py` cuts a generated sheet into a set and writes sets.gen.ts (imports, because the app's builder
// has no glob imports); `bindFace` chooses the set for a person. With no sets the window shows the placeholder (their
// initial on the backdrop colours). Brief and prompts: the art notes.
import { useEffect, useState, useSyncExternalStore } from "react";
import * as L from "@/shared/land.js";
import { markDirty } from "@/game/store";
import { ageOf, bindFace, faceKey, sexOf, portraitKey, type Mood, type PortraitSet } from "@/lib/portrait";
import { BACKDROP, SETS } from "./sets.gen";

export { BACKDROP, SETS };

// The finish of the portraits is the player's choice for now (two finishes under test), kept in the browser.
const KEY = "freemarch.portraits";
export const STYLES: string[] = [...new Set(SETS.map((s) => s.style || "base"))].sort();
const listeners = new Set<() => void>();
const read = (): string => {
  try {
    const v = localStorage.getItem(KEY) || "base";
    return STYLES.includes(v) ? v : "base";
  } catch {
    return "base";
  }
};
let style = read();
export function setPortraitStyle(v: string): void {
  style = STYLES.includes(v) ? v : "base";
  try {
    localStorage.setItem(KEY, style);
  } catch {
    // a closed storage keeps the choice for this visit only
  }
  for (const f of listeners) f();
}
export const usePortraitStyle = (): string =>
  useSyncExternalStore((f) => (listeners.add(f), () => listeners.delete(f)), () => style, () => style); // the view tests render on the server side of React

type Person = { id: string; name?: string; role?: string; sex?: string; folk?: { kind?: string; figure?: string; old?: number }; figure?: string; look?: { face?: string } };
const query = (p: Person, people: string) => ({ people, sex: sexOf(p), key: portraitKey(p), id: p.id, age: ageOf(p), figure: p.figure || p.folk?.figure, style });

/**
 * The set a person's face comes from. Once bound (`look.face`) it is that painted person in the finish chosen;
 * anyone else, or a person whose set is gone from the pool, gets the set `bindFace` would bind, so the age still holds.
 */
export function setFor(p: Person, people: string): PortraitSet | null {
  const face = p.look?.face;
  if (face) {
    const same = SETS.filter((s) => faceKey(s) === face);
    const hit = same.find((s) => (s.style || "base") === style) || same[0];
    if (hit) return hit;
  }
  return bindFace(SETS, query(p, people));
}

/** Bind a face to a person who has none and tell the rules; true when it was bound now. */
export function bindLookFor(st: any, p: Person, people: string): boolean {
  if (p.look?.face) return false;
  const q = query(p, people);
  const used = new Map<string, number>();
  for (const x of [...(st.people || []), ...(st.fighters || []), ...(st.folk || [])]) if (x.look?.face) used.set(x.look.face, (used.get(x.look.face) || 0) + 1);
  const set = bindFace(SETS, { ...q, used });
  if (!set) return false; // no face of their age yet: the plain placeholder, and the next talk looks again
  return !!(L.bindLook(st, p.id, { face: faceKey(set), sex: q.sex, age: q.age }) as any).ok;
}

/** Bind the face of the person in the talk window, once. `peopleOf` says which people's faces suit them, `nameOf` the name
 * on screen (the model may have renamed them, and the face must fit that name). */
export function useBoundFace(st: any, personId: string | undefined, peopleOf: (p: any) => string, nameOf: (id: string) => string): void {
  const [, bump] = useState(0);
  const key = usePortraitStyle();
  const face = (personId && L.personById(st, personId)?.look?.face) || "";
  useEffect(() => {
    const p = personId && st ? L.personById(st, personId) : null;
    if (p && bindLookFor(st, { ...p, name: nameOf(p.id) }, peopleOf(p))) {
      markDirty();
      bump((n) => n + 1);
    }
  }, [personId, face, key]);
}

export function portraitArt(set: PortraitSet | null, mood: Mood): string | null {
  if (!set) return null;
  return set.looks[mood] || Object.values(set.looks)[0] || null;
}

