// Every talk ends, and the person takes their leave in it (code's fallback when the model does
// not); and a reply does not end on a question unless the person truly needs an answer (the errand they offer).
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import { MAX_EXCHANGES } from "@/game/store";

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
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    const p = host.llm.pending;
    host.asked.push(p.req);
    host.llm.results = { [p.key]: answer ? answer(p.req) : { text: "", model: "error", error: "no model" } };
  }
  throw new Error("the route kept asking");
}
function setup() {
  const host = fakeHost();
  const st = call(host, "POST", "/land/saves", { seed: "talk-leave" }).json.state;
  const master = st.people.find((x: any) => x.role === "guildmaster");
  const places = st.places.filter((p: any) => p.kind === "village").slice(0, 3);
  for (const p of places) p.found = true;
  host.files.set("saves/w1/state.json", JSON.stringify(st));
  return { host, st, master, places };
}
const says = (reply: string, more: any = {}) => () => ({ text: JSON.stringify({ reply, options: ["a", "b", "c"], tone: "none", land: "flat", ...more }), model: "fake" });

describe("a talk's end", () => {
  test("the last line of the day's patience is the word `last`, two before it `low`; a companion's talk counts by its length", () => {
    const { st, master } = setup();
    const max = L.patienceMax(st, master.id)!;
    const words: string[] = [];
    for (let i = 0; i < max; i++) words.push(L.leaveWord(L.spendPatience(st, master.id)));
    expect(words.slice(0, max - 3).every((w) => w === "")).toBe(true);
    expect(words.slice(-3)).toEqual(["low", "low", "last"]);
    expect(L.leaveWord(null)).toBe("");
    // a talk with no patience at all (in an encounter) runs MAX_EXCHANGES lines: the tenth is the last
    const capped = Array.from({ length: MAX_EXCHANGES }, (_, i) => L.leaveWord(MAX_EXCHANGES - i - 1));
    expect(capped.filter((w) => w === "last")).toHaveLength(1);
    expect(capped.at(-1)).toBe("last");
  });
  test("the farewell is code's own, in both languages, by role, and never a question", () => {
    const { st } = setup();
    for (const lang of ["en", "uk"]) {
      for (const role of ["lord", "guildmaster", "head", "bandit", "traveller", "townsfolk", "fighter", "stranger"]) {
        for (let n = 0; n < 3; n++) {
          const line = L.plainFarewell(st, { role }, lang, false, n);
          expect(line.length).toBeGreaterThan(8);
          expect(line).not.toContain("?");
        }
      }
      expect(L.plainFarewell(st, { role: "lord" }, lang, true, 0)).not.toBe(L.plainFarewell(st, { role: "lord" }, lang, false, 0));
    }
  });
  test("on the last line the prompt asks for the leave and a `bye` flag, and the route passes the flag only then", () => {
    const { host, master } = setup();
    const r = call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Well?", patience: "last" }, says("*Stands.* \"That is all for today. Go well.\"", { bye: true }));
    const p = host.asked.at(-1).messages[1].content;
    expect(p).toContain("take your leave");
    expect(p).toContain('"bye": false');
    expect(r.json.bye).toBe(true);
    const mid = call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Well?", patience: "low" }, says("Aye.", { bye: true }));
    expect(host.asked.at(-1).messages[1].content).not.toContain('"bye"');
    expect(mid.json.bye).toBeUndefined();
  });
});

describe("a reply is not an interview", () => {
  const Q = '*He wipes a cup.* "The roads are bad this week. The carters say so. What brings you here?"';
  test("a talk's prompt tells the person to end on a statement; an errand's does not", () => {
    const { host, master, places } = setup();
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Tell me of the town" }, says(Q));
    expect(host.asked.at(-1).messages[1].content).toContain("Do not end your reply with a question");
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Any trouble?", seek: true, job: { places: places.map((p: any) => p.id) } }, says(Q));
    expect(host.asked.at(-1).messages[1].content).not.toContain("Do not end your reply with a question");
  });
  test("the place's talk is carried on by a remark, not a question", () => {
    const { st, master } = setup();
    expect(V.localFact(st, master, { places: {}, people: {} } as any)).not.toMatch(/question/);
  });
  test("a closing question is trimmed from the reply, with the quotes left closed", () => {
    const { host, master } = setup();
    const r = call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Tell me of the town" }, says(Q));
    expect(r.json.reply).toBe('*He wipes a cup.* "The roads are bad this week. The carters say so."');
    expect(V.dropEndQuestion('*Nods.* "Fine. Sit. Where do you come from?"')).toBe('*Nods.* "Fine. Sit."');
    expect(V.dropEndQuestion('"Добре, заходьте. Що привело вас?" *Усміхається.*')).toBe('"Добре, заходьте. Що привело вас?" *Усміхається.*');
    expect(V.dropEndQuestion("Fine. Sit down. Who sent you? Why now?")).toBe("Fine. Sit down.");
  });
  test("a question stays when nothing else is said, or when it is the errand", () => {
    const { host, master, places } = setup();
    expect(V.dropEndQuestion('*Looks up.* "Who are you?"')).toBe('*Looks up.* "Who are you?"');
    expect(V.dropEndQuestion("Who are you?")).toBe("Who are you?");
    const job = { title: "Ore before the frost", trouble: "The passes close soon and the forges need ore.", truth: "The ore lies in the old shaft.", task: "fetch", place: places[0].id };
    const ask = '"My forges are cold. Will you fetch me ore from the highland?"';
    const r = call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Any work?", seek: true, job: { places: places.map((p: any) => p.id) } }, says(ask, { job }));
    expect(r.json.job).toBeTruthy();
    expect(r.json.reply).toBe(ask);
  });
});
