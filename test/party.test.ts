// The party's voice: the voice plugin's routes mate, party and banter, their prompts' budgets, the plain
// lines, who answers first, and the page's rules for when a bark may start (src/lib/barks.ts).
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import { CHATTER, barkDue, barkMs, BARK_SHOW } from "../src/lib/barks";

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
// As in test/land-routes.test.ts: the route runs again after each model call, and pass A writes nothing.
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
const json = (o: any) => ({ text: JSON.stringify(o), model: "fake" });
function world(lang = "en") {
  const host = fakeHost();
  const r = call(host, "POST", "/land/saves", { seed: "party", lang });
  expect(r.status).toBe(201);
  return { host, st: r.json.state, grid: r.json.grid, mates: L.companionsOf(r.json.state) };
}

describe("companions", () => {
  test("cleanMates keeps known ids and types, once each", () => {
    const ms = V.cleanMates([{ who: "c1", name: "Ada", type: "arch" }, { who: "c1", name: "Dup", type: "mage" }, { who: "x", name: "Bad", type: "arch" }, { who: "c2", name: "", type: "mage" }, { who: "c3", name: "N", type: "dragon" }, null]);
    expect(ms).toEqual([{ who: "c1", name: "Ada", type: "arch" }, { who: "c2", name: "c2", type: "mage" }]);
  });
  test("a companion's card is asked once, kept in words, and plain without a model", () => {
    const { host, mates } = world();
    const card = { look: "Lean.", manner: "Dry.", wants: "Coin.", secret: "Owes.", speech: "short" };
    expect(call(host, "POST", "/voice/w1/mate", { mate: mates[0] }, () => json(card)).json.card).toEqual(card);
    expect(call(host, "POST", "/voice/w1/mate", { mate: mates[0] }, () => { throw new Error("must not ask"); }).json.card).toEqual(card);
    expect(call(host, "GET", "/voice/w1/words").json.party.c1).toMatchObject({ name: mates[0].name, type: "arch", card });
    expect(call(host, "POST", "/voice/w1/mate", { mate: mates[1] }).json.plain).toBe(true);
    expect(call(host, "POST", "/voice/w1/mate", { mate: { who: "zz", type: "arch" } }).status).toBe(400);
    for (const lang of ["en", "uk"]) for (const type of ["arch", "mage", "line"]) expect(V.plainMate(type, lang).manner.length).toBeGreaterThan(5);
  });
});

describe("the party chat", () => {
  test("who answers first: a name, then the trade, then who spoke less", () => {
    const ms = [{ who: "c1", name: "Ada Reed", type: "arch" }, { who: "c2", name: "Bran", type: "mage" }];
    expect(V.firstSpeaker("Bran, what about the road?", ms, [])).toBe("c2");
    expect(V.firstSpeaker("Is the road safe?", ms, [])).toBe("c1");
    expect(V.firstSpeaker("Що там у руїнах?", ms, [])).toBe("c2");
    expect(V.firstSpeaker("Як справи?", ms, [{ who: "c1", text: "a" }])).toBe("c2");
    expect(V.firstSpeaker("hi", [], [])).toBeNull();
  });
  test("the first line must be the chosen companion's; one aside from another may follow", () => {
    const { host, mates } = world();
    const r = call(host, "POST", "/voice/w1/party", { text: "Is the road safe?", mates }, (req) => {
      expect(req.messages[1].content).toContain('"who": "c1"');
      return json({ lines: [{ who: "c1", text: "(squints) No. " + "Never. ".repeat(100) }, { who: "c2", text: "I agree." }, { who: "c1", text: "Again me." }, { who: "c9", text: "Who?" }] });
    });
    expect(r.json.lines.map((l: any) => l.who)).toEqual(["c1", "c2"]);
    expect(r.json.lines[0].text.startsWith("No.")).toBe(true);
    expect(r.json.lines[0].text.length).toBeLessThanOrEqual(400);
    expect(JSON.parse(host.files.get("saves/w1/talks/party.json")!).map((h: any) => h.who)).toEqual(["me", "c1", "c2"]);
    const wrong = call(host, "POST", "/voice/w1/party", { text: "Is the road safe?", mates, first: "c1" }, () => json({ lines: [{ who: "c2", text: "Me first." }] }));
    expect(wrong.json.plain).toBe(true);
    expect(call(host, "POST", "/voice/w1/party", { text: "", mates }).status).toBe(400);
    expect(call(host, "POST", "/voice/w1/party", { text: "hi", mates: [] }).status).toBe(400);
    expect(call(host, "POST", "/voice/w1/party", { text: "hi", mates, plain: true }).json).toEqual({ plain: true });
  });
  test("the history and the recent events reach the prompt, which stays in its budget", () => {
    const { host, mates } = world("uk");
    const history = Array.from({ length: 8 }, (_, i) => ({ who: i % 2 ? "c1" : "me", text: "Слово ".repeat(80) }));
    const recent = Array.from({ length: 9 }, () => "Подія ".repeat(60));
    call(host, "POST", "/voice/w1/party", { text: "А далі? ".repeat(60), mates: mates.map((m: any) => ({ ...m, name: "Ім'я ".repeat(20) })), history, recent }, (req) => {
      const p = req.messages[1].content;
      expect(p.length).toBeLessThanOrEqual(V.BUDGET.party + 60);
      expect(p).toContain("Recent talk:");
      expect(p).toContain("Lately:");
      expect(p).toContain("gender is unknown");
      expect(p).toContain('"options": ["", "", ""]}\nLanguage of every name');
      return json({ lines: [] });
    });
  });
});

describe("choices for the next line", () => {
  test("talk and party answers carry the model's options, cleaned; the party can open the talk itself", () => {
    const { host, st, mates } = world();
    const person = st.people.find((p: any) => p.role !== "bandit").id;
    const t = call(host, "POST", "/voice/w1/talk", { person, text: "Hello" }, (req) => {
      expect(req.messages[1].content).toContain('"options"');
      return json({ reply: "Hi.", options: ["- Who are you?", "who are you?", "", "Any work?", "Bye.", "More"] });
    });
    expect(t.json.options).toEqual(["Who are you?", "Any work?", "Bye."]);
    const o = call(host, "POST", "/voice/w1/party", { open: true, mates, first: "c2" }, (req) => {
      expect(req.messages[1].content).toContain("nothing is said yet");
      return json({ lines: [{ who: "c2", text: "Long road." }], options: ["Rest soon.", "x".repeat(200)] });
    });
    expect(o.json.lines).toEqual([{ who: "c2", text: "Long road." }]);
    expect(o.json.options.length).toBe(2);
    expect(o.json.options[1].length).toBeLessThanOrEqual(80);
    expect(JSON.parse(host.files.get("saves/w1/talks/party.json")!).map((h: any) => h.who)).toEqual(["c2"]);
    expect(call(host, "POST", "/voice/w1/party", { open: true, mates }, () => json({ lines: [{ who: "c1", text: "A." }] })).json.options).toEqual([]);
  });
});

describe("barks", () => {
  test("banter: known companions only, at most three short lines; bad causes refused", () => {
    const { host, mates } = world();
    const r = call(host, "POST", "/voice/w1/banter", { cause: "walk", mates }, (req) => {
      expect(req.messages[1].content).toContain("overheard in passing");
      expect(req.messages[1].content.length).toBeLessThanOrEqual(V.BUDGET.banter + 60);
      return json({ lines: [{ who: "c2", text: "One." }, { who: "c1", text: "Two ".repeat(80) }, { who: "zz", text: "No." }, { who: "c2", text: "Three." }, { who: "c1", text: "Four." }] });
    });
    expect(r.json.lines.map((l: any) => l.who)).toEqual(["c2", "c1", "c2"]);
    expect(r.json.lines[1].text.length).toBeLessThanOrEqual(120);
    const long = mates.map((m: any) => ({ ...m, name: "Ім'я ".repeat(20) }));
    call(host, "POST", "/voice/w1/banter", { cause: "found", about: "Знайдено ".repeat(40), mates: long, recent: Array.from({ length: 9 }, () => "Подія ".repeat(60)) }, (req) => {
      const p = req.messages[1].content;
      expect(p.length).toBeLessThanOrEqual(V.BUDGET.banter);
      expect(p).toContain('"text": ""}]}\nLanguage of every name');
      return json({ lines: [] });
    });
    expect(call(host, "POST", "/voice/w1/banter", { cause: "dance", mates }).status).toBe(400);
    expect(call(host, "POST", "/voice/w1/banter", { cause: "walk", mates }).json.plain).toBe(true);
    expect(call(host, "POST", "/voice/w1/banter", { cause: "walk", mates }, () => json({ lines: [{ who: "c1", text: "" }] })).json.plain).toBe(true);
  });
  test("every cause has plain lines in both languages, for both trades", () => {
    const ms = [{ who: "c1", name: "A", type: "arch" }, { who: "c2", name: "B", type: "mage" }];
    for (const lang of ["en", "uk"])
      for (const cause of V.BANTER_CAUSES)
        for (let n = 0; n < 6; n++) {
          const [l] = V.plainBanter(cause, ms, lang, n);
          expect(["c1", "c2"]).toContain(l.who);
          expect(l.text.length).toBeGreaterThan(5);
        }
    expect(V.plainBanter("walk", [], "en", 0)).toEqual([]);
    expect(V.plainParty("c2", ms, "uk", 3)[0].who).toBe("c2");
  });
  test("when a bark may start", () => {
    const base = { mode: "often" as const, clock: { lastReal: 0, lastGame: 0 }, nowReal: CHATTER.often.realGapMs, nowGame: CHATTER.often.walkMinutes, walking: true, busy: false, blocked: false, cause: "walk" };
    expect(barkDue(base)).toBe(true);
    expect(barkDue({ ...base, walking: false })).toBe(false);
    expect(barkDue({ ...base, nowGame: CHATTER.often.walkMinutes - 5 })).toBe(false);
    expect(barkDue({ ...base, nowReal: CHATTER.often.realGapMs - 1 })).toBe(false);
    expect(barkDue({ ...base, busy: true })).toBe(false);
    expect(barkDue({ ...base, blocked: true })).toBe(false);
    expect(barkDue({ ...base, mode: "off" })).toBe(false);
    expect(barkDue({ ...base, mode: "rare" })).toBe(false);
    const ev = { ...base, cause: "found", walking: false, nowGame: 0, nowReal: CHATTER.often.eventGapMs };
    expect(barkDue({ ...ev, chance: 0.6, roll: 0.5 })).toBe(true);
    expect(barkDue({ ...ev, chance: 0.6, roll: 0.7 })).toBe(false);
    expect(barkDue({ ...ev, mode: "rare", nowReal: CHATTER.rare.eventGapMs, chance: 1, roll: 0.6 })).toBe(false);
    expect(barkDue({ ...ev, nowReal: CHATTER.often.eventGapMs - 1, roll: 0 })).toBe(false);
    expect(barkMs("x".repeat(1000))).toBe(BARK_SHOW.maxMs);
    expect(barkMs("")).toBe(BARK_SHOW.baseMs);
  });
});

describe("the camp's own causes", () => {
  test("a watch report and the supper's outcome start barks", async () => {
    const { causeOf } = await import("../src/lib/barks");
    expect(causeOf({ k: "watchsaw" })?.cause).toBe("watch");
    expect(causeOf({ k: "supper", a: "hunt", b: "1" })?.cause).toBe("feast");
    expect(causeOf({ k: "supper", a: "hunt", b: "0" })?.cause).toBe("lean");
    expect(causeOf({ k: "supper", a: "skip", b: "0" })?.cause).toBe("lean");
    expect(causeOf({ k: "supper", a: "provisions", b: "1" })).toBeNull();
    expect(causeOf({ k: "woke" })?.cause).toBe("woke");
    expect(causeOf({ k: "nothing" })).toBeNull();
  });
});
