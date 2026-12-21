// The page's side of companions: each button runs one rules step of the land plugin and hands the result
// to the store, which words it and saves.
import * as L from "@/shared/land.js";
import { applyStep, game } from "@/game/store";

const ERR = "mate.err";
export const haggleMate = (id: string): boolean => applyStep(L.haggleMate(game().st, id), ERR);
export const takeMate = (id: string): boolean => applyStep(L.takeMate(game().st, id), ERR);
export const hireMate = (id: string): boolean => applyStep(L.hireMate(game().st, id), ERR);
export const askJoin = (id: string): boolean => applyStep(L.askJoin(game().st, id), ERR);
export const partWays = (who: string): boolean => applyStep(L.partWays(game().st, who), ERR);
export const keepFirst = (who: string | null): boolean => applyStep(L.keepFirst(game().st, who), ERR);
