// Adapted from MolfarWav/Molfar.Vertep-Social d319e90, src/lib/theme.ts (own storage key).
// Theme: "vertep" (default), "dark" or "light". `?theme=` pins it (previews and browser checks). Otherwise the app
// follows the shell: the engine tells every app frame the shell's theme (`window.molfarShell.theme()` and the
// "molfar:shell-theme" event); a custom shell theme maps to Dark or Light by its scheme. A choice made in Settings
// wins over the shell; "auto" goes back to following it. The last applied theme is cached under KEY so a
// reload does not flash; the choice has its own key, so a cached shell theme is never mistaken for a choice.
import { useSyncExternalStore } from "react";

export type Theme = "vertep" | "dark" | "light";
export const THEMES: Theme[] = ["vertep", "dark", "light"];
export type ThemeChoice = Theme | "auto";
const KEY = "freemarch:theme";
const CHOICE = "freemarch:theme-choice";

const isTheme = (v: unknown): v is Theme => typeof v === "string" && (THEMES as string[]).includes(v);

export interface ShellTheme {
  id: string;
  scheme: "dark" | "light";
}

declare global {
  interface Window {
    molfarShell?: { theme?: () => ShellTheme | null; locale?: () => Promise<unknown> };
  }
}

export function themeFromShell(t: Partial<ShellTheme> | null | undefined): Theme | null {
  if (!t || typeof t !== "object") return null;
  if (isTheme(t.id)) return t.id;
  return t.scheme === "light" ? "light" : t.scheme === "dark" ? "dark" : null;
}

let shellNow: Theme | null = null;
const listeners = new Set<() => void>();

function readChoice(): ThemeChoice {
  try {
    const c = localStorage.getItem(CHOICE);
    return isTheme(c) ? c : "auto";
  } catch {
    return "auto";
  }
}
let choice: ThemeChoice = readChoice();

export function themePinned(): Theme | null {
  try {
    const q = new URLSearchParams(location.search).get("theme");
    return isTheme(q) ? q : null;
  } catch {
    return null;
  }
}

export function initialTheme(): Theme {
  const q = themePinned();
  if (q) return q;
  if (choice !== "auto") return choice;
  try {
    const s = localStorage.getItem(KEY);
    if (isTheme(s)) return s;
  } catch {
    // storage can be blocked
  }
  return "vertep";
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // not worth failing for
  }
}

export function followShell(apply: (t: Theme) => void = applyTheme): () => void {
  if (themePinned()) return () => undefined;
  shellNow = themeFromShell(window.molfarShell?.theme?.());
  if (shellNow && choice === "auto") apply(shellNow);
  const on = (e: Event) => {
    const t = themeFromShell((e as CustomEvent<ShellTheme>).detail);
    if (!t) return;
    shellNow = t;
    if (choice === "auto") apply(t);
  };
  window.addEventListener("molfar:shell-theme", on);
  return () => window.removeEventListener("molfar:shell-theme", on);
}

/** Settings: a theme of the player's own, or "auto" to follow the shell again. A pinned `?theme=` ignores it. */
export function setThemeChoice(c: ThemeChoice): void {
  choice = c;
  try {
    if (c === "auto") localStorage.removeItem(CHOICE);
    else localStorage.setItem(CHOICE, c);
  } catch {
    // the choice then lasts for this page only
  }
  if (!themePinned()) applyTheme(c === "auto" ? shellNow ?? "vertep" : c);
  listeners.forEach((l) => l());
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
export function useThemeChoice(): ThemeChoice {
  return useSyncExternalStore(subscribe, () => choice, () => "auto");
}
