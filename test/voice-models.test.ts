// Which model does which kind of call: a choice per kind, kept for the whole app, sent with every
// request of that kind; no choice leaves the engine's default. Helpers as in test/voice-quest.test.ts.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as Q from "../plugins/quest/plugin.js";
import * as V from "../plugins/voice/plugin.js";

// A stand-in for the engine's host, as in test/land-routes.test.ts: files in memory, model calls answered between passes.
function fakeHost() {
  const files = new Map<string, string>();
  files.set("talk-presets.json", JSON.stringify({ active: "classic" })); // these tests read the Classic layout
  return {
    files,
    asked: [] as any[],
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
    },
    llm: { results: {} as any, request(key: string, req: any) { this.pending = { key, req }; }, pending: null as any },
  };
}
function call(host: any, method: string, path: string, body?: any, answer?: (req: any) => any) {
  const req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const before = JSON.stringify([...host.files.entries()]);
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    expect(JSON.stringify([...host.files.entries()])).toBe(before);
    const p = host.llm.pending;
    host.asked.push(p.req);
    host.llm.results = { [p.key]: answer ? answer(p.req) : { text: "", model: "error", error: "no model" } };
  }
  throw new Error("the route kept asking");
}
const world = (lang = "en") => {
  const host = fakeHost();
  const r = call(host, "POST", "/land/saves", { seed: "quest-voice", lang });
  expect(r.status).toBe(201);
  return { host, state: r.json.state, grid: r.json.grid };
};
const entry = (lang = "en") => ({ seed: "s", id: "q1", lang, purse: 20, reserve: 0, hp: 6, hpMax: 6, M: 20, xpRef: 30 });

describe("a model per kind of call", () => {
  test("the choices are cleaned, kept app-wide and read back", () => {
    const { host } = world();
    expect(call(host, "GET", "/voice/models").json).toEqual({ kinds: {}, tune: { think: "off", room: 1, context: 1, keep: 0 }, list: V.MODEL_KINDS });
    const r = call(host, "PUT", "/voice/models", { kinds: { talk: " nanogpt/fast ", questWords: "nanogpt/gemma", world: "default", card: "has space", bogus: "x/y", party: 5 } });
    expect(r.json.kinds).toEqual({ talk: "nanogpt/fast", questWords: "nanogpt/gemma" });
    expect(JSON.parse(host.files.get("models.json")!).kinds).toEqual({ talk: "nanogpt/fast", questWords: "nanogpt/gemma" });
    expect(call(host, "GET", "/voice/models").json.kinds).toEqual({ talk: "nanogpt/fast", questWords: "nanogpt/gemma" });
    expect(call(host, "POST", "/voice/models", {}).status).toBe(405);
    // a new world does not touch the choice
    call(host, "POST", "/land/saves", { seed: "again", replace: true });
    expect(call(host, "GET", "/voice/models").json.kinds.talk).toBe("nanogpt/fast");
  });
  test("thinking is off unless asked for, the room multiplies the limit, and a save of one keeps the other", () => {
    const { host } = world();
    const sent = () => {
      call(host, "POST", "/voice/w1/rumours", { place: JSON.parse(host.files.get("saves/w1/state.json")!).places[0].id });
      return host.asked.at(-1);
    };
    call(host, "PUT", "/voice/models", { kinds: { talk: "p/talk-model" } });
    expect(sent()).toMatchObject({ reasoning: "off", presetParams: { max_tokens: V.OUT.rumours } });
    expect(call(host, "PUT", "/voice/models", { tune: { think: "medium", room: 4 } }).json.kinds).toEqual({ talk: "p/talk-model" });
    expect(sent()).toMatchObject({ reasoning: "medium", presetParams: { max_tokens: V.OUT.rumours * 4 } });
    expect(call(host, "PUT", "/voice/models", { kinds: {} }).json.tune).toEqual({ think: "medium", room: 4, context: 1, keep: 0 });
    expect(call(host, "PUT", "/voice/models", { tune: { think: "a lot", room: 7 } }).json.tune).toEqual({ think: "off", room: 1, context: 1, keep: 0 });
  });
  test("the context setting scales the size a prompt may have, for one route call only", () => {
    const { host } = world();
    const m: any = { ...Q.makeManifest("toll", "trifle", entry())!, actions: {} };
    for (let i = 0; i < 30; i++) m.actions[`a${i}`] = { mode: "roll", label: { en: "x".repeat(79) }, cost: { coins: 1, minutes: 5 }, needs: { any: ["aa", "bb"], not: ["cc"] }, out: { miss: { coins: -1, hp: -1, set: ["dd"] }, full: { coins: 1, xp: 2 } } };
    // x1: over the budget, no call
    expect(call(host, "POST", "/voice/w1/quest", { manifest: m }, () => { throw new Error("must not ask"); }).json.failed).toContain(`over ${V.BUDGET.quest}`);
    // x4: the same prompt fits and is asked
    expect(call(host, "PUT", "/voice/models", { tune: { context: 4 } }).json.tune.context).toBe(4);
    host.asked.length = 0;
    call(host, "POST", "/voice/w1/quest", { manifest: m }, () => ({ text: "{}", model: "fake" }));
    expect(host.asked).toHaveLength(1);
    expect(host.asked[0].messages[1].content.length).toBeGreaterThan(V.BUDGET.quest);
    expect(host.asked[0].messages[1].content.length).toBeLessThanOrEqual(V.BUDGET.quest * 4);
    // a prompt built directly afterwards is back at the plain budget
    expect(V.BUDGET.quest).toBe(6000);
    expect(V.cleanTune({ context: 3 }).context).toBe(1);
  });
  test("each kind of call sends its own model; a kind with no choice sends none", () => {
    const { host, state } = world();
    call(host, "PUT", "/voice/models", { kinds: { card: "p/card-model", encounter: "p/scene-model", questWords: "p/words-model", quest: "p/graph-model" } });
    const person = state.people[0].id;
    call(host, "POST", "/voice/w1/card", { person });
    call(host, "POST", "/voice/w1/talk", { person, text: "Hello" });
    const m = Q.makeManifest("toll", "trifle", entry())!;
    call(host, "POST", "/voice/w1/quest", { manifest: m, brief: Q.wordsBrief(m) });
    call(host, "POST", "/voice/w1/quest", { manifest: m });
    expect(host.asked.map((q: any) => q.model)).toEqual(["p/card-model", undefined, "p/words-model", "p/graph-model"]);
    // reassigned at any time: the next call uses the new one
    call(host, "PUT", "/voice/models", { kinds: { talk: "p/talk-model" } });
    call(host, "POST", "/voice/w1/talk", { person, text: "Again" });
    expect(host.asked.at(-1).model).toBe("p/talk-model");
  });
  test("every route's kind has a name in the list", () => {
    for (const k of ["shape", "world", "card", "talk", "encounter", "quest", "questWords", "mate", "party", "banter", "vision", "image"]) expect(V.MODEL_KINDS).toContain(k);
  });
  test("picture kinds are kept like the others: a model that reads pictures and one that draws them", () => {
    const { host } = world();
    const r = call(host, "PUT", "/voice/models", { kinds: { vision: "openrouter/gpt-vision", image: "comfy/illustrious" } });
    expect(r.json.kinds).toEqual({ vision: "openrouter/gpt-vision", image: "comfy/illustrious" });
  });
});
