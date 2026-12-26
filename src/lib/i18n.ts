// Two languages, English (source) and Ukrainian. Adapted from MolfarWav/Molfar.Vertep-Social d319e90,
// src/i18n/index.ts: `?lang=` pins it, else the engine's app language (`molfarShell.locale()`), else the
// browser's. A language chosen in Settings comes after `?lang=` and before the engine's; "auto" drops it.
// A missing Ukrainian key falls back to English, a missing English key to the key itself.
import { useSyncExternalStore } from "react";
import { fill } from "@/lib/plural";
import { strings } from "@/lib/strings";

export type Lang = "en" | "uk";
export type LangChoice = Lang | "auto";
const CHOICE = "freemarch:lang-choice";
const isLang = (v: unknown): v is Lang => v === "en" || v === "uk";
const fromCode = (c: unknown): Lang | null => (typeof c === "string" && c.trim() ? (c.trim().toLowerCase().startsWith("uk") ? "uk" : "en") : null);
export const langPinned = (): Lang | null => {
  try {
    const q = new URLSearchParams(location.search).get("lang");
    return isLang(q) ? q : null;
  } catch {
    return null;
  }
};
const readChoice = (): Lang | null => {
  try {
    const c = localStorage.getItem(CHOICE);
    return isLang(c) ? c : null;
  } catch {
    return null;
  }
};
let appLang: Lang | null = null;
let userLang: Lang | null = readChoice();
let lang: Lang = langPinned() ?? userLang ?? "en";
const listeners = new Set<() => void>();
function update(): void {
  lang = langPinned() ?? userLang ?? appLang ?? "en";
  try {
    document.documentElement.lang = lang;
  } catch {
    // no document
  }
  listeners.forEach((l) => l());
}
export function followShellLanguage(): void {
  const fallback = () => {
    if (!appLang) {
      appLang = fromCode(navigator.language);
      update();
    }
  };
  const locale = window.molfarShell?.locale;
  if (!locale) return fallback();
  locale().then((c) => {
    appLang = fromCode(c);
    update();
  }, fallback);
}
// A world may carry its own words for whole strings (`st.terms[lang].ui`): they win over the built-in ones, key by key.
let skin: Partial<Record<Lang, Record<string, string>>> | null = null;
export function setSkin(terms: { en?: { ui?: Record<string, string> }; uk?: { ui?: Record<string, string> } } | null | undefined): void {
  skin = terms ? { en: terms.en?.ui, uk: terms.uk?.ui } : null;
  listeners.forEach((l) => l());
}
export function translate(key: string, vars?: Record<string, string | number>): string {
  const s = skin?.[lang]?.[key] ?? strings[lang][key] ?? strings.en[key] ?? key;
  return vars ? fill(s, vars) : s;
}
/** The words of a refusal: `kind` is the family ("guild.err"), `code` what the rules answered. A code nobody has worded gets
 *  a plain line, never its raw key. */
export function refusal(kind: string, code: unknown): string {
  const key = `${kind}.${String(code)}`;
  const s = translate(key);
  return s === key ? translate("err.other") : s;
}
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
export function useT(): typeof translate {
  useSyncExternalStore(subscribe, () => lang, () => lang); // the view tests render on the server side of React
  return translate;
}
export const currentLang = (): Lang => lang;

/** Settings: the player's language, or "auto" to follow the engine's app language again. */
export function setLangChoice(c: LangChoice): void {
  userLang = c === "auto" ? null : c;
  try {
    if (c === "auto") localStorage.removeItem(CHOICE);
    else localStorage.setItem(CHOICE, c);
  } catch {
    // the choice then lasts for this page only
  }
  update();
}
export function useLangChoice(): LangChoice {
  return useSyncExternalStore(subscribe, () => userLang ?? "auto", () => "auto");
}
