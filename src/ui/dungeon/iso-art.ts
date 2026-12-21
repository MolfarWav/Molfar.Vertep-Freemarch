// The isometric dungeon's pictures (the atlas of the sheets DI1 to DI5, cut by scripts/dungeon-iso-atlas.py): wall faces,
// door panels, containers, floor features and furnishings, four runs of each so no two rooms look cut from one stencil.
import url from "@/ui/art/dungeon-iso.webp";
import meta from "@/ui/art/dungeon-iso.json";
import { dimmed } from "./paint";

export interface Pic { name: string; run: number; x: number; y: number; w: number; h: number }
const M = meta as unknown as Record<string, any>;
export const WALL_H: number = M.wallHeight;

const lists = new Map<string, Pic[]>();
/** The pictures of a group, optionally of one name. */
export function pics(group: string, name?: string): Pic[] {
  const key = `${group}:${name ?? ""}`;
  let l = lists.get(key);
  if (!l) lists.set(key, (l = ((M[group] || []) as Pic[]).filter((p) => !name || p.name === name)));
  return l;
}
/** One of the pictures by a steady number from 0 to 1. */
export const pick = (list: Pic[], k: number): Pic | undefined => list[Math.min(list.length - 1, Math.floor(k * list.length))];

let img: HTMLImageElement | null = null;
let state: "idle" | "loading" | "ready" | "failed" = "idle";
const waiting = new Set<() => void>();
/** Starts loading the page once; `onReady` runs when it is there. Returns whether it is ready now. */
export function isoReady(onReady?: () => void): boolean {
  if (state === "ready") return true;
  if (onReady) waiting.add(onReady);
  if (state === "idle") {
    state = "loading";
    const im = new Image();
    im.crossOrigin = "anonymous"; // as the top-down atlas in paint.ts: the dim copy is exported
    im.onload = () => { img = im; state = "ready"; waiting.forEach((fn) => fn()); waiting.clear(); };
    im.onerror = () => { state = "failed"; console.warn("freemarch: the isometric dungeon atlas did not load"); };
    im.src = url;
  }
  return false;
}
export const isoFailed = (): boolean => state === "failed";
/** The page of the atlas; `dim` is its darkened copy, for what the party remembers but does not see. */
export const page = (dim = false): CanvasImageSource | null => (img && dim ? dimmed(img) : img);
