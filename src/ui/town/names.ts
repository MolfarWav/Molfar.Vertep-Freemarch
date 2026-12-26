// The names of a settlement's buildings, quarters and gates, in the page's language.
import * as T from "@/shared/town.js";
import type { Town } from "@/game/town";
import { currentLang } from "@/lib/i18n";

export const buildingName = (kind: string): string => T.wordOf((T.BUILDINGS as any)[kind]?.[0], currentLang()) || kind;
export const buildingLine = (kind: string): string => T.wordOf((T.BUILDINGS as any)[kind]?.[1], currentLang());
export const quarterName = (t_: Town, id: string): string => T.wordOf((T.QUARTER_NAMES as any)[t_.graph.quarters.find((q: any) => q.id === id)?.type], currentLang());
/** What lies behind a gate: the quarter next door or the road out. */
export const gateName = (t_: Town, gate: any): string => (gate.quarter ? quarterName(t_, gate.quarter) : T.wordOf((T.ROAD_NAMES as any)[gate.side], currentLang()));
