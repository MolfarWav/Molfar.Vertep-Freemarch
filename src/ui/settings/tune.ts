// How generous the storytelling is: one choice over the two dials that cost (the room for an answer and the context
// window). The first is what the game starts with, so nobody pays more without asking.
import type { ModelTune } from "@/lib/models";

export const RICH = ["lean", "usual", "rich"] as const;
export type Rich = (typeof RICH)[number];
const DIALS: Record<Rich, Pick<ModelTune, "room" | "context">> = {
  lean: { room: 1, context: 1 },
  usual: { room: 2, context: 2 },
  rich: { room: 4, context: 4 },
};

/** The choice the dials stand for, or null when they were set one by one. */
export const richOf = (tune: ModelTune): Rich | null => RICH.find((r) => DIALS[r].room === tune.room && DIALS[r].context === tune.context) ?? null;
export const withRich = (tune: ModelTune, rich: Rich): ModelTune => ({ ...tune, ...DIALS[rich] });
