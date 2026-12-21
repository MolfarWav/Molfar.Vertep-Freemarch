// Talk presets: the voice plugin keeps the person's copies and which one talks use
// (`GET` / `PUT /voice/talkpresets`); the stock ones and the section and variable lists live in the plugin's code,
// read here from its shared copy, so the editor and the route can never disagree.
import { call } from "@/lib/api";
import * as V from "@/shared/voice.js";

export interface TalkSampler {
  on: boolean;
  value: number;
}
export interface TalkPreset {
  id: string;
  name: string;
  stock?: boolean;
  base: "souls" | "classic";
  sections?: Record<string, { on: boolean; text: string }>;
  vars?: Record<string, string | string[]>;
  custom?: string;
  samplers?: Record<string, TalkSampler>;
}
export interface TalkPresets {
  active: string;
  presets: TalkPreset[];
}
export interface TalkSection {
  id: string;
  at: "system" | "turns" | "turn" | "after";
  edit?: boolean;
  locked?: boolean;
  cap?: number;
  var?: string;
  when?: string;
}
export interface TalkVar {
  id: string;
  multi?: boolean;
  choices: { id: string; text: string }[];
}
export const TALK_SECTIONS = V.TALK_SECTIONS as TalkSection[];
export const TALK_VARS = V.TALK_VARS as TalkVar[];
export const TALK_SAMPLERS = V.TALK_SAMPLERS as unknown as Record<string, [number, number, number, boolean]>;
export const CUSTOM_CAP = V.CUSTOM_CAP as number;
export const stockTalk = (id: string): TalkPreset => V.stockTalk(id) as TalkPreset;

export const getTalkPresets = (): Promise<TalkPresets> => call<TalkPresets>("GET", "/voice/talkpresets");
/** Saves the person's own presets (the stock ones are never sent) and the active one. */
export const putTalkPresets = (active: string, presets: TalkPreset[]): Promise<TalkPresets> =>
  call<TalkPresets>("PUT", "/voice/talkpresets", { active, presets: presets.filter((p) => !p.stock) });

export interface DryRun {
  messages: { role: string; content: string }[];
  sizes: number[];
  total: number;
}
/** The call a talk with this person would send now, with its sizes; no model is asked. */
export const dryTalk = (save: string, person: string, text: string): Promise<DryRun> => call<DryRun>("POST", `/voice/${save}/talk`, { person, text, dry: true });

/** A fresh id for a copy, in the form the plugin accepts (`p_` and up to 16 letters or digits). */
export function newPresetId(taken: string[]): string {
  for (;;) {
    const id = `p_${Math.random().toString(36).slice(2, 10)}`;
    if (!taken.includes(id)) return id;
  }
}
/** A copy of a preset the person may change; Classic has nothing to change, so its copy starts from Souls. */
export function copyOf(p: TalkPreset, name: string, taken: string[]): TalkPreset {
  const from = p.base === "classic" ? stockTalk("souls") : p;
  return { ...JSON.parse(JSON.stringify(from)), id: newPresetId(taken), name, stock: undefined, base: "souls" };
}
/** A preset read from a file the person picked: only what a copy may carry; the plugin cleans it again on save. */
export function importPreset(raw: unknown, taken: string[]): TalkPreset | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<TalkPreset>;
  const base = stockTalk("souls");
  return {
    id: newPresetId(taken),
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 40) : "Imported",
    base: "souls",
    sections: { ...base.sections, ...(r.sections && typeof r.sections === "object" ? r.sections : {}) },
    vars: { ...base.vars, ...(r.vars && typeof r.vars === "object" ? r.vars : {}) },
    custom: typeof r.custom === "string" ? r.custom.slice(0, CUSTOM_CAP) : "",
    samplers: { ...base.samplers, ...(r.samplers && typeof r.samplers === "object" ? r.samplers : {}) },
  };
}
