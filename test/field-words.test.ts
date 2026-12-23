// The field book's entries: worded by a model once per level of knowledge, from the facts the page sends and nothing else.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

// The stand-in host and the two-pass runner of test/fill.test.ts: pass A must write nothing.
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
const json = (o: any) => ({ text: "```json\n" + JSON.stringify(o) + "\n```", model: "fake" });
const never = () => { throw new Error("must not ask"); };
const WORDS = "saves/w1/words.json", STATE = "saves/w1/state.json";
function world() {
  const host = fakeHost();
  expect(call(host, "POST", "/land/saves", { seed: "field", lang: "en" }).status).toBe(201);
  host.files.set(WORDS, JSON.stringify({ v: 1, province: { name: "Marchland", blurb: "A border province." }, places: {}, people: {}, band: null }));
  return host;
}
const read = (host: any, f: string) => JSON.parse(host.files.get(f)!);
const FACTS = ["A smith at the lower gate.", "They say he once served the raiders.", "He sold us two knives."];
const body = (more: any = {}) => ({ key: "person:n1", level: 1, name: "Hale Brandt", kind: "smith", facts: FACTS, ...more });
const FIRST = "Hale Brandt keeps the forge at the lower gate. He sold us two knives, and they say he once served the raiders.";
const SECOND = "We know Hale Brandt better now: a smith by the lower gate, fair with knives and quiet about his years before.";
const entry = (host: any, more: any, answer: any) => call(host, "POST", "/voice/w1/entry", body(more), answer);

describe("the field book's entry", () => {
  test("asks once from the given facts, stores the text and answers from the store", () => {
    const host = world();
    const st = read(host, STATE);
    st.field = { ...(st.field || {}), notes: { "person:n1": "SECRET-NOTE he is my brother" } };
    host.files.set(STATE, JSON.stringify(st));
    expect(entry(host, {}, () => json({ text: FIRST }))).toEqual({ status: 200, json: { text: FIRST } });
    const prompt = host.asked[0].messages[1].content as string;
    for (const f of FACTS) expect(prompt).toContain(`- ${f}`);
    expect(prompt).toContain("Hale Brandt, smith");
    expect(prompt).toContain('{"text": ""}');
    // nothing else of the world: not the province, not the player's notes
    expect(prompt).not.toContain("Marchland");
    expect(JSON.stringify(host.asked[0])).not.toContain("SECRET-NOTE");
    for (const p of st.places) expect(prompt).not.toContain(p.name);
    expect(prompt.length).toBeLessThanOrEqual(V.BUDGET.entry + 80); // the language line is added after the budget
    expect(host.asked[0].presetParams.max_tokens).toBe(V.OUT.entry);
    expect(read(host, WORDS).field).toEqual({ "person:n1": { level: 1, text: FIRST } });
    expect(read(host, WORDS).province.name).toBe("Marchland"); // the rest of the file stays
    expect(entry(host, {}, never).json).toEqual({ text: FIRST });
    expect(entry(host, { plain: true }, never).json).toEqual({ text: FIRST });
  });

  test("a higher level is worded anew and replaces the text; a lower one reads it", () => {
    const host = world();
    entry(host, {}, () => json({ text: FIRST }));
    expect(entry(host, { level: 9 }, () => json({ text: SECOND })).json).toEqual({ text: SECOND });
    expect(read(host, WORDS).field["person:n1"]).toEqual({ level: 3, text: SECOND });
    expect(entry(host, { level: 0 }, never).json).toEqual({ text: SECOND });
    // another entry keeps its own text
    entry(host, { key: "group:guild.smiths" }, () => json({ text: FIRST }));
    expect(Object.keys(read(host, WORDS).field).sort()).toEqual(["group:guild.smiths", "person:n1"]);
  });

  test("a failed or bad answer gives the plain text and stores nothing, or keeps what is stored", () => {
    const host = world();
    const before = host.files.get(WORDS);
    expect(entry(host, {}, undefined).json).toEqual({ plain: true, failed: "no model" });
    for (const a of [{ text: "Too short." }, { text: 5 }, { lines: [FIRST] }]) expect(entry(host, {}, () => json(a)).json).toEqual({ plain: true, failed: "the answer could not be read" });
    expect(entry(host, { plain: true }, never).json).toEqual({ plain: true });
    expect(host.files.get(WORDS)).toBe(before);
    entry(host, {}, () => json({ text: FIRST }));
    expect(entry(host, { level: 2 }, undefined).json.plain).toBe(true);
    expect(read(host, WORDS).field["person:n1"]).toEqual({ level: 1, text: FIRST });
  });

  test("a place the party has not found is refused, unless the page named it", () => {
    const host = world();
    const far = read(host, STATE).places.find((p: any) => !p.found);
    expect(far).toBeTruthy();
    const words = read(host, WORDS);
    words.places[far.id] = { name: "Quillmarrow" };
    host.files.set(WORDS, JSON.stringify(words));
    const leak = { text: "We met the smith at the gate, and he came here from Quillmarrow long ago." };
    expect(entry(host, {}, () => json(leak)).json.plain).toBe(true);
    expect(read(host, WORDS).field).toBeUndefined();
    expect(entry(host, { facts: [...FACTS, "They say he came from Quillmarrow."] }, () => json(leak)).json).toEqual({ text: leak.text });
    expect(entry(host, { key: `place:${far.id}`, name: "Quillmarrow", kind: "village" }, () => json(leak)).json).toEqual({ text: leak.text });
  });

  test("a bad key, no name or no facts is refused before any call", () => {
    const host = world();
    for (const key of [undefined, "n1", "person:", "person:N1", "beast:wolf", "place:1a", "person:__proto__", "person:a/b", `person:${"a".repeat(62)}`, ["person:n1"]]) expect(entry(host, { key }, never).status).toBe(400);
    for (const facts of [undefined, [], "text", ["", "  "], [{ a: 1 }, null]]) expect(entry(host, { facts }, never).status).toBe(400);
    expect(entry(host, { name: " " }, never).status).toBe(400);
    expect(call(host, "GET", "/voice/w1/entry").status).toBe(405);
  });

  test("the longest input stays within the budget with its rules whole; a long answer ends at a sentence", () => {
    const facts = V.cleanFacts(Array.from({ length: 20 }, (_, i) => `They say, number ${i}, ${"word ".repeat(80)}`));
    expect(facts.length).toBe(12);
    expect(Math.max(...facts.map((f: string) => f.length))).toBeLessThanOrEqual(200);
    const prompt = V.entryAsk({ name: "N".repeat(80), kind: "k".repeat(80), facts });
    expect(prompt.length).toBeLessThanOrEqual(V.BUDGET.entry);
    expect(prompt.endsWith('JSON: {"text": ""}')).toBe(true);
    const kept = prompt.split("\n").filter((l: string) => l.startsWith("- "));
    expect(kept.length).toBeGreaterThanOrEqual(3);
    expect(kept).toEqual(facts.slice(0, kept.length).map((f: string) => `- ${f}`)); // whole facts, the first ones
    const long = V.cleanEntry({ text: "We saw the mill again today. ".repeat(20) }, FACTS, { places: [] }, {});
    expect(long.length).toBeLessThanOrEqual(400);
    expect(long.endsWith("today.")).toBe(true);
  });
});
