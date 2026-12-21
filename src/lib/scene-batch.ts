// Which scenes of an assembled quest the page asks the model for next. Pure, so it is tested
// without a page.
// The scenes to ask next, side by side: those of the brief still to tell whose earlier scenes (every scene on a route into
// them) are told, at most SCENES_AT_ONCE. The scene the player stands on goes first, alone when it still waits for an
// earlier one (they are waiting there, as before).
const SCENES_AT_ONCE = 3;
export function nextSceneBatch(brief: any, left: string[], here: string): string[] {
  const into = new Map<string, Set<string>>();
  for (const s of brief.scenes || []) for (const c of s.choices || []) for (const to of Object.values(c.next || {}) as string[]) {
    if (!into.has(to)) into.set(to, new Set());
    into.get(to)!.add(s.id);
  }
  const earlier = (id: string): Set<string> => {
    const seen = new Set<string>(), stack = [...(into.get(id) || [])];
    while (stack.length) {
      const x = stack.pop()!;
      if (seen.has(x) || x === id) continue;
      seen.add(x);
      stack.push(...(into.get(x) || []));
    }
    return seen;
  };
  const ready = left.filter((id) => ![...earlier(id)].some((x) => left.includes(x)));
  if (left.includes(here) && !ready.includes(here)) return [here];
  const order = left.includes(here) ? [here, ...ready.filter((id) => id !== here)] : ready;
  return (order.length ? order : [left[0]]).slice(0, SCENES_AT_ONCE);
}
