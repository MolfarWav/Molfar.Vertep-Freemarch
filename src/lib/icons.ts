// Copied from MolfarWav/Molfar.Vertep-Roleplay 167575b7, src/lib/place-icons.ts (hash, variant, index loader, hook).
// The engine ships painted place icons at `/v1/place-icons/<kind>-<n>.webp` and lists them at `/v1/place-icons`
// (an engine route, not another app's data: a frame may read it). No set (an older engine, or no engine in a
// preview): our atlas, then the emoji (see PlaceIcon below).
import { createElement, useEffect, useState } from "react";
import atlas from "@/ui/art/place-icons.json";
import atlasUrl from "@/ui/art/place-icons.webp";

export type PlaceIconIndex = Record<string, number>;

export function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
export const variantOf = (id: string, count: number): number => (count > 0 ? (hashId(id) % count) + 1 : 0);
export function placeIconPath(kindId: string, placeId: string, index: PlaceIconIndex | null | undefined): string | null {
  const count = index?.[kindId];
  if (!count) return null;
  return `/v1/place-icons/${kindId}-${variantOf(placeId, count)}.webp`;
}
export function cleanIconIndex(raw: unknown): PlaceIconIndex {
  const out: PlaceIconIndex = {};
  const icons = raw && typeof raw === "object" ? (raw as { icons?: unknown }).icons : null;
  if (!icons || typeof icons !== "object") return out;
  for (const [kind, n] of Object.entries(icons as Record<string, unknown>)) {
    if (/^[a-z]+(?:-[a-z]+)*$/.test(kind) && typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 99) out[kind] = n;
  }
  return out;
}
let loading: Promise<PlaceIconIndex> | null = null;
export function loadPlaceIconIndex(): Promise<PlaceIconIndex> {
  loading ??= fetch("/v1/place-icons")
    .then((r) => (r.ok ? r.json() : null))
    .then(cleanIconIndex)
    .catch(() => ({}) as PlaceIconIndex);
  return loading;
}
export function usePlaceIconIndex(): PlaceIconIndex | null {
  const [index, setIndex] = useState<PlaceIconIndex | null>(null);
  useEffect(() => {
    let live = true;
    void loadPlaceIconIndex().then((i) => {
      if (live) setIndex(i);
    });
    return () => {
      live = false;
    };
  }, []);
  return index;
}
// the engine's icon kind for each of our place kinds, and the emoji that stands in without a set
export const ICON_KIND: Record<string, string> = { town: "town", village: "village", castle: "castle", fortress: "fortress", ruins: "ruins", dungeon: "dungeon", camp: "camp" };
export const EMOJI: Record<string, string> = { town: "🏘️", village: "🏡", castle: "🏰", fortress: "🛡️", ruins: "🏚️", dungeon: "🕳️", camp: "⛺" };


// Shared by map pins and place cards. The engine's icons come first (they read better on the
// map); our M5 atlas stands in where the engine has none (a preview, an older engine) or its image fails, then
// the emoji. Nothing is drawn while the engine's list is loading, so a pin does not flash the atlas first.
// The same id always selects the same variant.
let atlasLoad: Promise<boolean> | null = null;
let atlasOk = false; // set once the atlas has loaded, so a pin or card mounted later paints it on its first frame
let atlasKept: HTMLImageElement | null = null; // held, so the browser does not ask the server again after the map remounts
function loadAtlas(): Promise<boolean> {
  return atlasLoad ??= new Promise((resolve) => {
    const image = (atlasKept = new Image());
    image.onload = () => { atlasOk = true; resolve(true); };
    image.onerror = () => resolve(false);
    image.src = atlasUrl;
  });
}
export function PlaceIcon({ kind, id, className = "" }: { kind: string; id: string; className?: string }) {
  const [ready, setReady] = useState(atlasOk);
  const [failed, setFailed] = useState(false);
  const index = usePlaceIconIndex();
  useEffect(() => { let live = true; void loadAtlas().then(ok => { if (live) setReady(ok); }); return () => { live = false; }; }, []);
  useEffect(() => { setFailed(false); }, [kind, id]);
  if (index === null) return createElement("span", { className: `${className} km-place-art`, "aria-hidden": true });
  const icon = placeIconPath(ICON_KIND[kind], id, index);
  if (icon && !failed) return createElement("img", { className, src: icon, alt: "", draggable: false, onError: () => setFailed(true) });
  const cells = (atlas.icons as Record<string, number[][]>)[kind];
  if (ready && cells?.length) {
    const [x, y] = cells[hashId(id) % cells.length];
    return createElement("span", { className: `${className} km-place-art`, "aria-hidden": true,
      style: { backgroundImage: `url(${atlasUrl})`, backgroundSize: `${atlas.columns * 100}% ${atlas.rows * 100}%`,
        backgroundPosition: `${x * 100 / (atlas.columns - 1)}% ${y * 100 / (atlas.rows - 1)}%` } });
  }
  return createElement("span", { className: `${className} km-emoji`, "aria-hidden": true }, EMOJI[kind] || "📍");
}
