// The dice the player is shown. The rules have already rolled by the time a roll gets here: this only keeps the queue
// of rolls waiting to be seen and the player's choice not to see them. The picture of it is `src/ui/dice/`.
import { useSyncExternalStore } from "react";

export interface Roll {
  what: "flee" | "fight" | "press" | "share" | "join" | "quest" | "try" | "haggle" | "talk";
  dice: [number, number] | number[];
  mod: number;
  total: number;
  /** What the sum had to reach; a roll read in bands has `band` instead. */
  need?: number;
  band?: string;
  /** Given by the queue, so that each roll is thrown anew. */
  id?: number;
}

const KEY = "freemarch.dice";
const listeners = new Set<() => void>();
let queue: Roll[] = [];
let on = read();
let seq = 0;

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}
function changed(): void {
  for (const f of listeners) f();
}
function subscribe(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

export function showDice(...rolls: (Roll | undefined)[]): void {
  const real = rolls.filter((r): r is Roll => !!r);
  if (!on || !real.length) return;
  queue = [...queue, ...real.map((r) => ({ ...r, id: ++seq }))];
  changed();
}
export function doneDice(): void {
  queue = queue.slice(1);
  changed();
}
export function setDice(value: boolean): void {
  on = value;
  if (!on) queue = [];
  try {
    localStorage.setItem(KEY, value ? "on" : "off");
  } catch {
    // a closed storage keeps the choice for this visit only
  }
  changed();
}
export const useRoll = (): Roll | null => useSyncExternalStore(subscribe, () => queue[0] || null);
export const useDiceOn = (): boolean => useSyncExternalStore(subscribe, () => on);
