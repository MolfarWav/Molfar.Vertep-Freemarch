// The pictures the player gave the hero and the companions: an avatar under `who`, a miniature under `mini:who`.
// The battle plugin keeps them; the HUD, the battle card and the Hero screen read the one copy held here.
// A companion's are stored under their person id, so they follow them through a parting and a new hire.
import { useSyncExternalStore } from "react";
import { call } from "@/lib/api";
import type { Pictures } from "@/ui/battle/art";

type Kept = { portraits?: Pictures; minis?: Pictures };
// Avatars under `who`, miniatures under `mini:who`: one map for the drawing code.
const merged = (r: Kept): Pictures => ({ ...r.portraits, ...Object.fromEntries(Object.entries(r.minis || {}).map(([who, v]) => [`mini:${who}`, v])) });

let kept: Pictures = {}; // what the player gave
let faces: Pictures = {}; // the painted face of each companion, standing in until the player gives one
let owners: Record<string, string> = {}; // `who` of each companion -> their person id
let held: Pictures = {};
const subs = new Set<() => void>();
const merge = (): Pictures => {
  const mine: Pictures = Object.fromEntries(Object.entries(kept).filter(([, v]) => v));
  for (const [who, id] of Object.entries(owners)) {
    if (kept[id]) mine[who] = kept[id];
    if (kept[`mini:${id}`]) mine[`mini:${who}`] = kept[`mini:${id}`];
  }
  held = { ...faces, ...mine };
  subs.forEach((s) => s());
  return held;
};
const hold = (p: Pictures): Pictures => {
  kept = p;
  return merge();
};
/** The companions' painted faces and person ids (src/ui/faces.ts): a picture of the player's own lies over the face. */
export function setFaces(next: Pictures, ids: Record<string, string>): void {
  if (JSON.stringify([next, ids]) === JSON.stringify([faces, owners])) return;
  faces = next;
  owners = ids;
  merge();
}
/** Whether this picture is the player's own, so it can be taken off again. */
export const hasOwnPicture = (who: string): boolean => !!(kept[who] || kept[owners[who]]);

export function usePictures(): Pictures {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => held,
    () => held, // the view tests render on the server side of React
  );
}
export const loadPictures = (save: string): Promise<Pictures> => call<Kept>("GET", `/battle/${save}/portraits`).then((r) => hold(merged(r)));
export async function putPicture(save: string, who: string, change: { data?: string | null; mini?: string | null }): Promise<Pictures> {
  const put = (to: string, what: typeof change) => call<Kept>("PUT", `/battle/${save}/portraits`, { who: to, ...what }).then((r) => hold(merged(r)));
  const id = owners[who];
  if (!id) return put(who, change);
  // an upload from before stood under `who`: it gives way to the one kept with the person
  if (change.data !== undefined && kept[who] !== undefined) await put(who, { data: null });
  if (change.mini !== undefined && kept[`mini:${who}`] !== undefined) await put(who, { mini: null });
  return put(id, change);
}

// A picture from a file, handed to `use` once it is read.
function pickFile(use: (img: HTMLImageElement) => void, bad: () => void): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*";
  input.onchange = () => {
    const file = input.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      use(img);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      bad();
    };
    img.src = url;
  };
  input.click();
}
/** An avatar: cropped to the standee's shape and made small. */
export const pickAvatarFile = (use: (data: string) => void, bad: () => void): void => pickFile((img) => {
  const cv = document.createElement("canvas");
  cv.width = 168;
  cv.height = 246;
  const k = Math.max(cv.width / img.width, cv.height / img.height);
  const w = img.width * k;
  const h = img.height * k;
  cv.getContext("2d")!.drawImage(img, (cv.width - w) / 2, (cv.height - h) * 0.2, w, h); // faces sit high
  use(cv.toDataURL("image/jpeg", 0.85));
}, bad);
/** A miniature of the player's own: fitted whole, standing on the bottom edge, a magenta ground keyed out. */
export const pickMiniFile = (use: (data: string) => void, bad: () => void): void => pickFile((img) => {
  const cv = document.createElement("canvas");
  cv.width = 132;
  cv.height = 171;
  const k = Math.min(cv.width / img.width, cv.height / img.height);
  const w = img.width * k;
  const h = img.height * k;
  const g = cv.getContext("2d")!;
  g.drawImage(img, (cv.width - w) / 2, cv.height - h, w, h);
  const px = g.getImageData(0, 0, cv.width, cv.height);
  for (let i = 0; i < px.data.length; i += 4) {
    const [r, gr, b] = [px.data[i], px.data[i + 1], px.data[i + 2]];
    if (r > 60 && b > 60 && gr < Math.min(r, b) * 0.55) px.data[i + 3] = 0;
  }
  g.putImageData(px, 0, 0);
  use(cv.toDataURL("image/webp", 0.9));
}, bad);
