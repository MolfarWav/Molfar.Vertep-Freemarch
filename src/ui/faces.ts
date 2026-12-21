// A companion keeps the painted face they had when they were hired: it is bound to the person the
// first time it is shown, and it stands wherever their picture does until the player gives one of their own, or picks
// another painted one.
import { useEffect } from "react";
import * as L from "@/shared/land.js";
import { setFaces } from "@/game/pictures";
import { markDirty, personName, useGame } from "@/game/store";
import { ageOf, faceKey, sexOf } from "@/lib/portrait";
import { figurePeople } from "@/ui/town/packs";
import { SETS, bindLookFor, portraitArt, setFor, usePortraitStyle } from "@/ui/talk/art";

// The people of a person's face: that of the figurine they stand as; without one their place's (a townsman's home's),
// else human (met on the road).
export const peopleOf = (st: any, p: any): string => {
  const place = p.place ? L.placeById(st, p.place) : p.folk?.home ? L.placeById(st, p.folk.home) : null;
  const race = L.raceOf(place?.race);
  return p.folk?.fig ? figurePeople(race, p.folk.fig) : race;
};
// a fighter in the party has no place: their face is of the guild town's people, as it was in the guild's list
const matePeople = (st: any, p: any): string => peopleOf(st, p.place || p.folk ? p : { ...p, place: st.guild.place });

/** The painted faces a companion could wear: of their people, sex and age, and worn by nobody else in the party. */
export function faceChoices(st: any, personId: string, style: string): { key: string; art: string; on: boolean }[] {
  const found = L.personById(st, personId);
  if (!found) return [];
  const p: any = { ...found, name: personName(personId) };
  const people = matePeople(st, found);
  const sex = sexOf(p);
  const age: number = p.look?.age ?? ageOf(p);
  const taken = new Set((L.companionsOf(st) as { id: string }[]).filter((m) => m.id !== personId).map((m) => L.personById(st, m.id)?.look?.face));
  const out = new Map<string, { key: string; art: string; on: boolean }>();
  for (const s of SETS) {
    const key = faceKey(s);
    if (s.people !== people || s.sex !== sex || age < (s.ageFrom ?? 18) || age > (s.ageTo ?? 50) || taken.has(key)) continue;
    if (out.has(key) && (s.style || "base") !== style) continue;
    const art = portraitArt(s, "warm");
    if (art) out.set(key, { key, art, on: p.look?.face === key });
  }
  return [...out.values()];
}

/** Mounted once, with the HUD: binds the faces of those who walk with the hero and hands them to the pictures. */
export function useMateFaces(): void {
  const g = useGame();
  const style = usePortraitStyle();
  const mates = g.st ? (L.companionsOf(g.st) as { who: string; id: string }[]) : [];
  const ids = mates.map((m) => `${m.who}:${m.id}:${L.personById(g.st, m.id)?.look?.face || ""}`).join();
  useEffect(() => {
    const st = g.st;
    if (!st) return;
    const faces: Record<string, string> = {};
    const owners: Record<string, string> = {};
    let bound = false;
    for (const m of L.companionsOf(st) as { who: string; id: string }[]) {
      const p = L.personById(st, m.id);
      if (!p) continue;
      owners[m.who] = m.id;
      const people = matePeople(st, p);
      bound = bindLookFor(st, { ...p, name: personName(p.id) }, people) || bound;
      const face = portraitArt(setFor(L.personById(st, m.id), people), "warm");
      if (face) faces[m.who] = face;
    }
    setFaces(faces, owners);
    if (bound) markDirty();
  }, [ids, style]); // eslint-disable-line react-hooks/exhaustive-deps
}
