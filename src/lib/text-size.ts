// The size of the game's text (Settings > Look and language): one number, `--ts`, that every size of the type scale in
// src/styles.css is multiplied by. Kept in this browser, like the theme.
import { useSyncExternalStore } from "react";

export const TEXT_SIZES = ["usual", "large", "huge"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
const SCALE: Record<TextSize, number> = { usual: 1, large: 1.13, huge: 1.25 };
const KEY = "freemarch:text-size";
const listeners = new Set<() => void>();

const isSize = (v: unknown): v is TextSize => (TEXT_SIZES as readonly unknown[]).includes(v);
function read(): TextSize {
  try {
    const v = localStorage.getItem(KEY);
    return isSize(v) ? v : "usual";
  } catch {
    return "usual"; // storage can be blocked
  }
}
let size = read();

export function applyTextSize(): void {
  document.documentElement.style.setProperty("--ts", String(SCALE[size]));
}
export function setTextSize(next: TextSize): void {
  size = next;
  applyTextSize();
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // the choice holds for this visit only
  }
  for (const run of listeners) run();
}
export const useTextSize = (): TextSize => useSyncExternalStore((run) => (listeners.add(run), () => void listeners.delete(run)), () => size, () => size);
