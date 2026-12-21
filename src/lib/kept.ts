// Pure helpers of the townsfolk that need neither the store nor the page, so tests can reach them.
/**
 * The people of a quarter already met, by the number of the figure they were: their trade and the figurine they wore at the
 * first talk. The scene draws these figures as they were, whatever the pack holds now.
 */
export function keptFigures(st: any, placeId: string, quarter: string): Record<number, { kind: string; fig?: string }> {
  const out: Record<number, { kind: string; fig?: string }> = {};
  for (const p of st?.folk || []) {
    if (p.folk.home !== placeId || !p.folk.key.startsWith(`${quarter}:`)) continue;
    const n = Number(p.folk.key.slice(quarter.length + 1));
    if (Number.isInteger(n)) out[n] = { kind: p.folk.kind, ...(p.folk.fig ? { fig: p.folk.fig } : {}) };
  }
  return out;
}
