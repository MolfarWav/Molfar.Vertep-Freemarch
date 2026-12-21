// The quest call of voice: the prompt from a code-built manifest within a fixed budget, the raw answer
// handed back for the quest plugin's strict check, and the plain fallbacks.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as Q from "../plugins/quest/plugin.js";
import * as V from "../plugins/voice/plugin.js";

// A stand-in for the engine's host, as in test/land-routes.test.ts: files in memory, model calls answered between passes.
function fakeHost() {
  const files = new Map<string, string>();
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

describe("the quest prompt", () => {
  test("every frame and size fits the budget and names every slot and the decision range", () => {
    for (const lang of ["en", "uk"]) {
      const { state, grid } = world(lang);
      for (const frame of Object.keys(Q.FRAMES)) {
        for (const size of Q.FRAMES[frame].sizes) {
          const m = Q.makeManifest(frame, size, entry(lang))!;
          const p = V.questAsk(state, grid, {}, m, state.places[0].id);
          expect(p.length).toBeLessThanOrEqual(V.BUDGET.quest);
          for (const id of Object.keys(m.actions)) expect(p).toContain(`- ${id}: [`);
          for (const id of Object.keys(m.endings)) expect(p).toContain(`- ${id}:`);
          expect(p).toContain(`makes ${m.decisions[0]} to ${m.decisions[1]} choices`);
          expect(p).toContain(m.premise);
        }
      }
    }
  });
  test("the prompt carries no amounts: costs and results are words", () => {
    const { state, grid } = world();
    const m = Q.makeManifest("toll", "adventure", { ...entry(), M: 37, purse: 37 })!;
    const p = V.questAsk(state, grid, {}, m, "");
    expect(p).not.toMatch(/\b(37|4|13)\s*(coins?|монет)/);
    expect(p).toContain("pay_full: [once] Pay the full toll. Costs coins.");
    expect(p).toContain("stand_firm: [dice] Hold your ground. Results: miss: a wound, marks sour;");
    expect(p).toContain("pay_less: [once] Pay the lowered toll. Costs coins. Usable only if the party has one of: soft, trust; has none of: sour.");
  });
});

describe("the quest route", () => {
  test("a model's answer comes back raw and passes the quest plugin's check", () => {
    const { host } = world("uk");
    const m = Q.makeManifest("ford", "trifle", entry("uk"))!;
    const answer = "```json\n" + JSON.stringify(Q.plainQuest(m, "uk")) + "\n```";
    const r = call(host, "POST", "/voice/w1/quest", { manifest: m }, () => ({ text: answer, model: "fake" }));
    expect(r.status).toBe(200);
    expect(host.asked).toHaveLength(1);
    expect(host.asked[0].presetParams.max_tokens).toBe(V.OUT.quest);
    expect(host.asked[0].messages[1].content).toContain("Language of every name and text value: Ukrainian.");
    const checked = Q.acceptQuest(r.json.raw, m, entry("uk"));
    expect(checked.errors).toEqual([]);
    expect(checked.ok).toBe(true);
  });
  test("an answer the provider already decoded comes back as an object", () => {
    const { host } = world();
    const m = Q.makeManifest("toll", "trifle", entry())!;
    const q = Q.plainQuest(m, "en");
    const r = call(host, "POST", "/voice/w1/quest", { manifest: m }, () => ({ json: q, text: "", model: "fake" }));
    expect(r.json.raw).toEqual(q);
    expect(Q.acceptQuest(r.json.raw, m, entry()).ok).toBe(true);
  });
  test("the route writes nothing, even after an answer", () => {
    const { host } = world();
    const before = JSON.stringify([...host.files.entries()]);
    const m = Q.makeManifest("toll", "trifle", entry())!;
    call(host, "POST", "/voice/w1/quest", { manifest: m }, () => ({ text: "{}", model: "fake" }));
    expect(JSON.stringify([...host.files.entries()])).toBe(before);
  });
  test("plain answers: asked for, no model, an empty answer, an oversized manifest", () => {
    const { host } = world();
    const m = Q.makeManifest("toll", "trifle", entry())!;
    expect(call(host, "POST", "/voice/w1/quest", { manifest: m, plain: true }).json).toEqual({ plain: true });
    expect(call(host, "POST", "/voice/w1/quest", { manifest: m }).json).toMatchObject({ plain: true, failed: "no model" });
    expect(call(host, "POST", "/voice/w1/quest", { manifest: m }, () => ({ text: "  ", model: "fake" })).json.plain).toBe(true);
    const big: any = { ...m, actions: {} };
    for (let i = 0; i < 30; i++) big.actions[`a${i}`] = { mode: "roll", label: { en: "x".repeat(79) }, cost: { coins: 1, minutes: 5 }, needs: { any: ["aa", "bb"], not: ["cc"] }, out: { miss: { coins: -1, hp: -1, set: ["dd"] }, full: { coins: 1, xp: 2 } } };
    host.asked.length = 0;
    const r = call(host, "POST", "/voice/w1/quest", { manifest: big }, () => { throw new Error("must not ask"); });
    expect(r.json.plain).toBe(true);
    expect(r.json.failed).toContain(`over ${V.BUDGET.quest}`);
    expect(host.asked).toHaveLength(0);
  });
  test("a request without a manifest is refused", () => {
    const { host } = world();
    expect(call(host, "POST", "/voice/w1/quest", {}).status).toBe(400);
    expect(call(host, "POST", "/voice/w1/quest", { manifest: { actions: {} } }).status).toBe(400);
  });
});

describe("the words call (variant A)", () => {
  test("with a brief the model words the code graph: every scene's facts, choice and ending are in the prompt, no prose", () => {
    for (const lang of ["en", "uk"]) {
      const { state, grid } = world(lang);
      for (const frame of Object.keys(Q.FRAMES)) {
        // the largest size the frame has: a townsman's help is only ever a trifle
        const m = Q.makeManifest(frame, Q.FRAMES[frame].sizes.at(-1)!, entry(lang))!;
        const brief = Q.wordsBrief(m);
        const p = V.questWordsAsk(state, grid, {}, m, brief, state.places[0].id);
        expect(p.length).toBeLessThanOrEqual(V.BUDGET.questWords);
        for (const s of brief.scenes) {
          expect(s.facts.length).toBeGreaterThan(20);
          expect(p).toContain(`scene ${s.id}: ${s.facts}`);
          for (const c of s.choices) expect(p).toContain(`  - ${c.action} [`);
        }
        for (const e of brief.endings) expect(p).toContain(`ending ${e.id} (gives: `);
        // the plain quest's prose is not shown in either language, so there is nothing to copy
        for (const lg of ["en", "uk"]) for (const s of Q.plainQuest(m, lg).scenes) expect(p).not.toContain(s.text);
      }
    }
  });
  test("the route asks with the words prompt and the answer words the graph", () => {
    const { host } = world("uk");
    const m = Q.makeManifest("toll", "trifle", entry("uk"))!;
    const skeleton = Q.plainQuest(m, "uk");
    const r = call(host, "POST", "/voice/w1/quest", { manifest: m, brief: Q.wordsBrief(m) }, () => ({ text: JSON.stringify({ scenes: { chain: { text: "Новий ланцюг." } }, endings: {} }), model: "fake" }));
    expect(host.asked[0].messages[1].content).toContain("Write the words of a short text quest");
    expect(host.asked[0].presetParams.max_tokens).toBe(V.OUT.questWords);
    const w = Q.applyWords(skeleton, r.json.raw)!;
    expect(w.worded).toBe(1);
    expect(Q.checkQuest(w.quest, m, entry("uk")).ok).toBe(true);
  });
});
