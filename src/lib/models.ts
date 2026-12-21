// Which model does which kind of call (models are picked and reassigned per kind of action). The
// choices live in the voice plugin (`GET` / `PUT /voice/models`, app-wide); the list of models is the engine's
// (`GET /v1/models`, the models the user switched on). `listModels` is adapted from MolfarWav/Molfar.Vertep-Social
// d319e90, src/lib/api.ts.
import { MOCK, call } from "@/lib/api";

export interface ModelChoice {
  ref: string;
  label: string;
  provider?: string;
}
/** The engine's models that read pictures: chat models marked `images`. */
export async function listVisionModels(): Promise<ModelChoice[]> {
  if (MOCK) return MOCK_MODELS.filter((_, i) => i % 4 === 0);
  try {
    const res = await fetch("/v1/models");
    if (!res.ok) return [];
    const json = (await res.json()) as { models?: { provider: string; modelId: string; label?: string; connectionName?: string; images?: boolean }[] };
    return (json.models ?? []).filter((m) => m.images).map((m) => ({ ref: `${m.provider}/${m.modelId}`, label: m.label || m.modelId, provider: m.connectionName || m.provider }));
  } catch {
    return [];
  }
}
/** The engine's image models (`GET /v1/images/models`), the user's own list (engine Settings > Images) first. Adapted
 *  from MolfarWav/Molfar.Vertep-Roleplay 1f91f1fc, src/lib/engine.ts `fetchImageModels`. */
export async function listImageModels(): Promise<ModelChoice[]> {
  if (MOCK) return [{ ref: "mock/painter", label: "Painter (preview)", provider: "mock" }, { ref: "mock/sketch", label: "Sketch (preview)", provider: "mock" }];
  try {
    const res = await fetch("/v1/images/models");
    if (!res.ok) return [];
    const json = (await res.json()) as { models?: { provider: string; id: string; label?: string; connectionName?: string | null }[]; favorites?: { ref: string }[] };
    const all: ModelChoice[] = (json.models ?? []).map((m) => ({ ref: `${m.provider}/${m.id}`, label: m.label || m.id, provider: m.connectionName || m.provider }));
    const fav = (json.favorites ?? []).map((f) => f.ref);
    return [...fav.map((r) => all.find((m) => m.ref === r)).filter((m): m is ModelChoice => !!m), ...all.filter((m) => !fav.includes(m.ref))];
  } catch {
    return [];
  }
}
/** How the calls are made: the thinking asked of the model, how many times the usual room an answer gets, and how many
 *  times the usual size a prompt may be. */
export interface ModelTune {
  think: "off" | "low" | "medium";
  room: 1 | 2 | 4;
  context: 1 | 2 | 4;
  /** How much the memory keeps: its caps times 1, 2 or 4; 0 keeps everything. */
  keep: 0 | 1 | 2 | 4;
}
export interface ModelSettings {
  kinds: Record<string, string>;
  list: string[];
  tune?: ModelTune;
}

/** The models the user has switched on. An engine that does not answer gives an empty list. */
export async function listModels(): Promise<ModelChoice[]> {
  // the design preview has no engine: a long made-up list, so the picker's search and long tail can be looked at
  if (MOCK) return MOCK_MODELS;
  try {
    const res = await fetch("/v1/models");
    if (!res.ok) return [];
    const json = (await res.json()) as { models?: { provider: string; modelId: string; label?: string; connectionName?: string }[]; favorites?: string[] };
    const all = (json.models ?? []).map((m) => ({ ref: `${m.provider}/${m.modelId}`, label: m.label || m.modelId, provider: m.connectionName || m.provider }));
    // the engine's quick-switch favourites first, as every engine picker shows them
    const fav = new Set(json.favorites ?? []);
    return [...all.filter((m) => fav.has(m.ref)), ...all.filter((m) => !fav.has(m.ref))];
  } catch {
    return [];
  }
}
// rows drawn at once; the rest is counted and found by searching
export const SHOWN_MAX = 80;

export type ModelRow = { ref: string; label: string; group: string };

/** The rows a search keeps, grouped by connection in list order, at most `max` of them, and how many matched. */
export function filterModels(models: ModelChoice[], query: string, max = SHOWN_MAX): { rows: ModelRow[]; matched: number } {
  const q = query.trim().toLowerCase();
  const all = models.map((m) => ({ ref: m.ref, label: m.label, group: m.provider || m.ref.split("/")[0] || "" }));
  const words = q.split(/\s+/).filter(Boolean);
  const hit = (r: ModelRow) => {
    const hay = `${r.label} ${r.ref} ${r.group}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const kept = words.length ? all.filter(hit) : all;
  // group in the order each connection first appears, so favourites (listed first) keep their place
  const order: string[] = [];
  const by = new Map<string, ModelRow[]>();
  for (const r of kept) {
    if (!by.has(r.group)) {
      by.set(r.group, []);
      order.push(r.group);
    }
    by.get(r.group)!.push(r);
  }
  return { rows: order.flatMap((g) => by.get(g)!).slice(0, max), matched: kept.length };
}

const MOCK_MODELS: ModelChoice[] = [
  { ref: "mock/fast", label: "Fast (preview)", provider: "mock" },
  { ref: "mock/careful", label: "Careful (preview)", provider: "mock" },
  ...Array.from({ length: 320 }, (_, i) => {
    const fam = ["llama", "qwen", "gemma", "mistral", "deepseek", "glm", "phi", "kimi"][i % 8];
    const host = ["router", "local", "cloud"][i % 3];
    return { ref: `${host}/${fam}-${(i * 7) % 90}b-v${i}`, label: `${fam}-${(i * 7) % 90}b-v${i}`, provider: host };
  }),
];
export const getModels = (): Promise<ModelSettings> => call<ModelSettings>("GET", "/voice/models");
export const putModels = (kinds: Record<string, string>): Promise<ModelSettings> => call<ModelSettings>("PUT", "/voice/models", { kinds });
export const putTune = (tune: ModelTune): Promise<ModelSettings> => call<ModelSettings>("PUT", "/voice/models", { tune });

// ---- categories: a grouping for the screen only. What is stored stays one ref per kind
// (`kinds[kind]`, none = the engine's default); a category is never saved. Its value is read back from its kinds: the
// ref most of them share (the "base"), and a kind that differs from it has its own model.
export interface ModelGroup {
  id: string;
  kinds: string[];
  /** One picker for the whole group: false when its kinds draw from different model lists (pictures). */
  shared: boolean;
}
const GROUPS: { id: string; kinds: string[]; shared: boolean }[] = [
  { id: "world", kinds: ["shape", "world", "card", "mate", "chronicle"], shared: true },
  { id: "play", kinds: ["talk", "party", "banter", "rumours", "encounter", "memory"], shared: true },
  { id: "quests", kinds: ["quest", "questWords", "questDesign"], shared: true },
  { id: "pictures", kinds: ["vision", "image"], shared: false },
];
/** The kinds the server lists, in the screen's groups; a kind no group knows lands in "other", so none is lost. */
export function groupKinds(list: string[]): ModelGroup[] {
  const known = new Set(GROUPS.flatMap((g) => g.kinds));
  const out = GROUPS.map((g) => ({ ...g, kinds: g.kinds.filter((k) => list.includes(k)) }));
  out.push({ id: "other", kinds: list.filter((k) => !known.has(k)), shared: true });
  return out.filter((g) => g.kinds.length);
}
/** The ref most kinds of the group share ("" = default), or null when no single ref leads (a tie). */
export function groupBase(kinds: Record<string, string>, members: string[]): string | null {
  const n = new Map<string, number>();
  for (const k of members) n.set(kinds[k] || "", (n.get(kinds[k] || "") || 0) + 1);
  const top = Math.max(0, ...n.values());
  const lead = [...n].filter(([, c]) => c === top);
  return lead.length === 1 ? lead[0][0] : null;
}
/** The kinds of the group whose model differs from the base; none when there is no base. */
export function ownKinds(kinds: Record<string, string>, members: string[]): string[] {
  const base = groupBase(kinds, members);
  return base === null ? [] : members.filter((k) => (kinds[k] || "") !== base);
}
/** `ref` for each of `members` (one save for the whole group); "" drops the choice, back to the default. */
export function withModel(kinds: Record<string, string>, members: string[], ref: string): Record<string, string> {
  const next = { ...kinds };
  for (const k of members) {
    if (ref) next[k] = ref;
    else delete next[k];
  }
  return next;
}
