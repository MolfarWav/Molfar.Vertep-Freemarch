// An assembled quest told in steps (variant C): the premise, one call per scene, the endings with the card
// lines. Every prompt fits its budget on the longest inputs, every answer is cut to its bounds, and a failed call
// keeps the code's words.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as Q from "../plugins/quest/plugin.js";
import * as V from "../plugins/voice/plugin.js";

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
function call(host: any, path: string, body: any, answer?: (req: any) => any) {
  const req: any = { method: "POST", path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    const p = host.llm.pending;
    host.asked.push(p.req);
    host.llm.results = { [p.key]: answer ? answer(p.req) : { text: "", model: "error", error: "no model" } };
  }
  throw new Error("the route kept asking");
}
const world = (lang = "uk") => {
  const host = fakeHost();
  const r = call(host, "/land/saves", { seed: "quest-tell", lang });
  return { host, state: r.json.state, grid: r.json.grid };
};
const W = (n: number) => "Ж".repeat(n);
// the longest premise, beats and names the cleaners let through
const longPremise = { title: W(60), asker: { name: W(40), who: W(80) }, trouble: W(240), truth: W(240), people: [1, 2, 3].map(() => ({ name: W(40), who: W(80) })), place: W(80) };
const longMates = [{ who: "c1", name: W(40), type: "arch" }, { who: "c2", name: W(40), type: "mage" }];
const entryOf = (st: any, n: number) => ({ ...L.questEntry(st, `q${n}`), seed: `t${n}` });

describe("the prompts fit their budgets", () => {
  test("premise, every scene and the endings of 300 quests, with the longest premise, beats and names", () => {
    const { state, grid } = world();
    const words = { places: {}, people: {} };
    const most = { premise: 0, scene: 0, endings: 0 };
    for (let n = 0; n < 300; n++) {
      const size = ["trifle", "adventure", "matter"][n % 3];
      const { manifest: m, brief } = Q.assembleQuest(entryOf(state, n), { size });
      const beats = Object.fromEntries(brief.scenes.map((s: any) => [s.id, W(140)]));
      most.premise = Math.max(most.premise, V.questPremiseAsk(state, grid, words, m, brief, state.places[0].id, longMates, null, Array(20).fill(W(60)), true).length);
      for (const s of brief.scenes) most.scene = Math.max(most.scene, V.questSceneAsk(state, grid, words, m, brief, s.id, longPremise, beats, longMates)!.length);
      most.endings = Math.max(most.endings, V.questEndingsAsk(state, grid, words, m, brief, longPremise, beats).length);
    }
    expect(most.premise).toBeLessThanOrEqual(V.BUDGET.questPremise);
    expect(most.scene).toBeLessThanOrEqual(V.BUDGET.questScene);
    expect(most.endings).toBeLessThanOrEqual(V.BUDGET.questEnd);
  });
  test("in Ukrainian a scene lists verbs for its dice skills and still fits its budget", () => {
    const { state, grid } = world();
    (state as any).lang = "uk";
    const words = { places: {}, people: {} };
    let most = 0, listed = 0;
    for (let n = 0; n < 300; n++) {
      const { manifest: m, brief } = Q.assembleQuest(entryOf(state, n), { size: ["trifle", "adventure", "matter"][n % 3] });
      const beats = Object.fromEntries(brief.scenes.map((s: any) => [s.id, W(140)]));
      for (const s of brief.scenes) {
        const p = V.questSceneAsk(state, grid, words, m, brief, s.id, longPremise, beats, longMates)!;
        most = Math.max(most, p.length);
        const skills = s.choices.map((c: any) => m.actions[c.action]).filter((a: any) => a && a.mode === "roll").map((a: any) => a.skill);
        for (const k of skills) if (V.UK_SKILL_VERBS[k]) { expect(p).toContain(`- ${k}: ${V.UK_SKILL_VERBS[k]}`); listed++; }
        if (!skills.length) expect(p).not.toContain("Words for the dice labels");
      }
    }
    expect(listed).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(V.BUDGET.questScene);
    (state as any).lang = "en";
    const { manifest: m, brief } = Q.assembleQuest(entryOf(state, 1), { size: "matter" });
    for (const s of brief.scenes) expect(V.questSceneAsk(state, grid, words, m, brief, s.id, longPremise, {}, [])!).not.toContain("Words for the dice labels");
  });
  test("a scene names its own choices, the earlier beats only, and warns when several ways lead in", () => {
    const { state, grid } = world();
    let warned = false;
    for (let n = 0; n < 40; n++) {
      const { manifest: m, brief } = Q.assembleQuest(entryOf(state, n), { size: "matter" });
      const beats = Object.fromEntries(brief.scenes.map((s: any) => [s.id, `beat of ${s.id}`]));
      for (const [i, s] of brief.scenes.entries()) {
        const p = V.questSceneAsk(state, grid, {}, m, brief, s.id, longPremise, beats, [])!;
        for (const c of s.choices) expect(p).toContain(`"${c.action}": ""`);
        // a later scene's beat never shows in an earlier one
        for (const later of brief.scenes.slice(i)) expect(p).not.toContain(`beat of ${later.id}`);
        if (p.includes("earlier scenes or results")) warned = true;
      }
    }
    expect(warned).toBe(true);
  });
  test("a quest with no companions tells of a lone traveller, never of an archer and a mage", () => {
    const { state, grid } = world();
    const { manifest: m, brief } = Q.assembleQuest(entryOf(state, 1), { size: "adventure" });
    const lone = [V.questPremiseAsk(state, grid, {}, m, brief, state.places[0].id, [], null, []), V.questSceneAsk(state, grid, {}, m, brief, brief.scenes[0].id, longPremise, {}, [])!];
    for (const p of lone) {
      expect(p).toContain("lone traveller with no companions");
      expect(p).not.toMatch(/archer|\bmage\b/);
    }
    const one = V.questSceneAsk(state, grid, {}, m, brief, brief.scenes[0].id, longPremise, {}, [{ who: "c1", name: "Ivo", type: "arch" }])!;
    expect(one).toContain("a traveller with Ivo (archer)");
    expect(one).not.toContain("mage");
  });
});

describe("the answers are cut to their bounds", () => {
  const { brief } = Q.assembleQuest({ seed: "c", id: "q", lang: "uk", purse: 20, reserve: 0, hp: 6, hpMax: 6, M: 20, xpRef: 30 }, { size: "adventure" });
  test("a premise needs a title, a trouble, a truth and the asker's name", () => {
    const p = V.cleanPremise({ title: "т".repeat(99), asker: { name: "Орися", who: "мельничиха" }, trouble: "Зник брат.", truth: "Брат утік сам.", people: [1, 2, 3, 4, 5].map((i) => ({ name: `Н${i}`, who: "сусід" })), extra: 1 })!;
    expect(p.title).toHaveLength(60);
    expect(p.people).toHaveLength(3);
    expect(p).not.toHaveProperty("extra");
    expect(V.cleanPremise({ title: "т", asker: { name: "О" }, trouble: "т" })).toBeNull();
    expect(V.cleanPremise("nope")).toBeNull();
  });
  test("a scene keeps only its own actions' labels; nothing usable is null", () => {
    const s = brief.scenes[1];
    const labels: any = { stranger: "чуже" };
    for (const c of s.choices) labels[c.action] = "м".repeat(100);
    const out = V.cleanScene({ text: "т".repeat(700), labels, beat: "б".repeat(200) }, brief, s.id)!;
    expect(out.text).toHaveLength(600);
    expect(Object.keys(out.labels).sort()).toEqual(s.choices.map((c: any) => c.action).sort());
    for (const l of Object.values(out.labels) as string[]) expect(l).toHaveLength(72);
    expect(out.beat).toHaveLength(140);
    expect(V.cleanScene({ text: "", labels: {} }, brief, s.id)).toBeNull();
    expect(V.cleanScene({ text: "т" }, brief, "nowhere")).toBeNull();
  });
  test("prose over its bound ends after its last whole sentence", () => {
    const s = `${"а".repeat(200)}. Друге речення ${"б".repeat(100)}`;
    expect(V.sentenceCut(s, 280)).toBe(`${"а".repeat(200)}.`);
    expect(V.sentenceCut("«Так.» Далі", 6)).toBe("«Так.»".slice(0, 6));
    expect(V.sentenceCut("коротко", 280)).toBe("коротко");
    // no sentence end in the first half: a plain cut
    expect(V.sentenceCut("в".repeat(300), 280)).toHaveLength(280);
  });
  test("endings keep only the brief's ids, the lines are cut to 120", () => {
    const out = V.cleanEndings({ endings: { win: "Добре.", made_up: "ні" }, lines: { win: "р".repeat(200) } }, brief)!;
    expect(Object.keys(out.endings)).toEqual(["win"]);
    expect(out.lines.win).toHaveLength(120);
    expect(V.cleanEndings({ endings: {} }, brief)).toBeNull();
  });
});

describe("the route", () => {
  test("three steps through the quest route; the words go over the graph and still pass the check", () => {
    const { host, state } = world();
    const e = entryOf(state, 1);
    const { manifest: m, quest: q, brief } = Q.assembleQuest(e, { size: "adventure" });
    const path = "/voice/w1/quest";
    const premise = call(host, path, { manifest: m, brief, step: "premise", place: state.places[0].id }, () => ({ text: JSON.stringify({ title: "Брат", asker: { name: "Орися", who: "мельничиха" }, trouble: "Брат не повернувся.", truth: "Він утік від боргу.", people: [] }) }));
    expect(premise.json.premise.asker.name).toBe("Орися");
    expect(host.asked.at(-1).messages[1].content).toContain("Invent the premise");
    const beats: Record<string, string> = {};
    const scenes: any = {};
    for (const s of brief.scenes) {
      const r = call(host, path, { manifest: m, brief, step: "scene", scene: s.id, premise: premise.json.premise, beats }, () => ({ text: JSON.stringify({ text: `Сцена ${s.id}.`, labels: Object.fromEntries(s.choices.map((c: any) => [c.action, `Дія ${c.action}`])), beat: `Біт ${s.id}` }) }));
      scenes[s.id] = r.json.scene;
      beats[s.id] = r.json.scene.beat;
    }
    const ends = call(host, path, { manifest: m, brief, step: "endings", premise: premise.json.premise, beats }, () => ({ text: JSON.stringify({ endings: Object.fromEntries(brief.endings.map((x: any) => [x.id, `Кінець ${x.id}.`])), lines: { win: "Кажуть, мандрівники знайшли брата." } }) }));
    expect(ends.json.endings.lines.win).toContain("брата");
    const worded = Q.applyWords(q, { scenes, endings: ends.json.endings.endings })!;
    expect(worded.worded).toBe(worded.total);
    expect(Q.checkQuest(worded.quest, m, e).ok).toBe(true);
  });
  test("a failed or unreadable call is plain; a step without a brief or for a hand quest is refused or falls through", () => {
    const { host, state } = world();
    const { manifest: m, brief } = Q.assembleQuest(entryOf(state, 2), { size: "trifle" });
    const path = "/voice/w1/quest";
    expect(call(host, path, { manifest: m, brief, step: "premise" }).json.plain).toBe(true);
    expect(call(host, path, { manifest: m, brief, step: "scene", scene: "n0" }, () => ({ text: "not json" })).json.plain).toBe(true);
    expect(call(host, path, { manifest: m, step: "premise" }).status).toBe(400);
    expect(call(host, path, { manifest: m, brief, step: "scene", scene: "nowhere" }).status).toBe(404);
    expect(V.plainPremise("uk").title).toContain("Прохання");
  });
});
