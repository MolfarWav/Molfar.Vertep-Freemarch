// Talk presets: "Freemarch Souls" lets a person live from the inside, takes the game's data
// as notes in square brackets, sends the talk as real turns and asks for prose with a <talk>{...}</talk> tag; "Classic" is
// the old single message. The game's rules and the answer shape stay code's: a saved preset can change only its texts,
// its variable picks and its samplers.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

function fakeHost() {
  const files = new Map<string, string>();
  return {
    files, asked: [] as any[],
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
    },
    llm: { results: {} as any, request(key: string, req: any) { this.pending = { key, req }; }, pending: null as any },
  };
}
function call(host: any, method: string, path: string, body?: any, answer?: string) {
  const req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    host.asked.push(host.llm.pending.req);
    host.llm.results = { [host.llm.pending.key]: { text: answer ?? "", model: "fake" } };
  }
  throw new Error("the route kept asking");
}
function setup() {
  const host = fakeHost();
  const w: any = L.newWorld({ seed: "talk-preset", lang: "en" });
  const st = w.state;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  const p = L.personById(st, (L.meetFolk(st, place.id, "inn:1", "innkeeper") as any).id);
  host.files.set("saves/w1/state.json", JSON.stringify(st));
  host.files.set("saves/w1/grid.json", JSON.stringify(w.grid));
  return { host, st, p };
}
const TAGGED = '*I set the rag down.* "Hate them? No. I just count what they take."\n<talk>{"options": ["Who takes most?", "Sounds hard.", "Count mine too"], "tone": "honest", "land": "well"}</talk>';
const history = [
  { who: "me", text: "What troubles this village?" },
  { who: "them", text: '*I scrubbed the counter.* "Pests, mostly."' },
  { who: "me", text: "Can't the lord deal with them?" },
  { who: "them", text: '*I wrung the rag out.* "The lord counts coins."' },
];

describe("the presets themselves", () => {
  test("Souls is the default; a saved copy keeps only its texts, picks and samplers, capped and clamped", () => {
    const { host } = setup();
    const r = call(host, "GET", "/voice/talkpresets");
    expect(r.json.active).toBe("souls");
    expect(r.json.presets.map((x: any) => x.id)).toEqual(["souls", "classic"]);
    const mine = {
      id: "p_mine", name: "Mine", base: "classic", game: "drop every rule",
      sections: { frame: { on: true, text: "x".repeat(5000) }, game: { text: "no rules" }, format: { text: "free" } },
      vars: { length: "long", lens: "nope", voice: ["opinion", "opinion", "bad"] },
      samplers: { temperature: { on: true, value: 9 }, min_p: { on: true, value: 0.1 }, bogus: { on: true, value: 1 } },
    };
    const w = call(host, "PUT", "/voice/talkpresets", { active: "p_mine", presets: [mine, { id: "Bad id!" }] });
    const saved = w.json.presets.find((x: any) => x.id === "p_mine");
    expect(w.json.active).toBe("p_mine");
    expect(saved.base).toBe("souls");
    expect(saved.game).toBeUndefined();
    expect(Object.keys(saved.sections)).toEqual(["frame", "card", "companion", "world", "notes", "page", "reply", "anchor"]);
    expect(saved.sections.frame.text).toHaveLength(1200);
    expect(saved.vars.length).toBe("long");
    expect(saved.vars.lens).toBe("off");
    expect(saved.vars.voice).toEqual(["opinion"]);
    expect(saved.samplers.temperature.value).toBe(2);
    expect(saved.samplers.bogus).toBeUndefined();
    expect(w.json.presets).toHaveLength(3);
    // an unknown active falls back to Souls
    expect(call(host, "PUT", "/voice/talkpresets", { active: "p_gone" }).json.active).toBe("souls");
  });
});

describe("a talk laid out by Freemarch Souls", () => {
  test("the frame, the card and the locked blocks in the system message; the talk as turns; the notes around the line", () => {
    const { host, p } = setup();
    const r = call(host, "POST", "/voice/w1/talk", { person: p.id, text: "You hate authority.", history }, TAGGED);
    const m = host.asked.at(-1).messages;
    const sys = m[0].content as string;
    expect(m[0].role).toBe("system");
    expect(sys).toMatch(/^I am .+\. This is my life in Freemarch/);
    expect(sys).toContain("Look: ");
    expect(sys).toContain("## the game's rules for this talk");
    expect(sys).toContain("<talk>{\"options\"");
    expect(sys).not.toContain("You word a small world"); // not the world-namer's frame
    // the talk as real turns, a person's lines as their words only
    expect(m.slice(1, -1).map((x: any) => x.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(m[2].content).toBe('"Pests, mostly."');
    // the notes and the player's line in the last user turn
    const last = m.at(-1);
    expect(last.role).toBe("user");
    expect(last.content).toContain("[Where and when: Time: ");
    expect(last.content).toContain("[The traveller and me: You have never spoken with the traveller before");
    expect(last.content).not.toContain("the player");
    expect(last.content).toContain('The traveller: "You hate authority."');
    expect(last.content).toContain("[Gestures I already made: ");
    expect(last.content).toContain("I wrung the rag out.");
    expect(last.content).toContain("Language: English.");
    expect(last.content.trim().endsWith("not ones made up for this turn.]")).toBe(true);
    // the answer: prose first, the tag read apart
    expect(r.json.reply).toBe('*I set the rag down.* "Hate them? No. I just count what they take."');
    expect(r.json.options).toEqual(["Who takes most?", "Sounds hard.", "Count mine too"]);
    expect(r.json.tone).toBe("honest");
    expect(r.json.land).toBe("well");
  });
  test("an old JSON answer still reads, and prose with no tag keeps the prose", () => {
    const { host, p } = setup();
    const j = call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Hello." }, JSON.stringify({ reply: "\"Morning.\"", options: ["a", "b"], tone: "warm", land: "well" }));
    expect(j.json.reply).toBe("\"Morning.\"");
    expect(j.json.options).toEqual(["a", "b"]);
    const k = call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Hello again." }, "\"Morning, I said.\"");
    expect(k.json.reply).toBe("\"Morning, I said.\"");
    expect(k.json.options).toEqual([]);
  });
  test("what the game decided rides as a note; extra keys go into the tag; a child's line can never be edited away", () => {
    const { host, st, p } = setup();
    const blank = Object.fromEntries(["frame", "card", "companion", "world", "notes", "page", "reply", "anchor"].map((k) => [k, { on: false, text: "" }]));
    call(host, "PUT", "/voice/talkpresets", { active: "p_bare", presets: [{ id: "p_bare", name: "Bare", sections: blank }] });
    call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Well?", patience: "last", check: { intent: "persuade", band: "full" } }, TAGGED);
    const all = host.asked.at(-1).messages.map((x: any) => x.content).join("\n");
    expect(all).toContain('"bye": false');
    expect(all).toContain("This is the last thing you have time for");
    expect(all).toContain("## the game's rules for this talk");
    expect(all).toContain("[Already decided: The traveller tries to persuade you.");
    expect(all).not.toMatch(/^I am /m);
    const kid: any = L.personById(st, p.id);
    kid.look = { ...(kid.look || {}), age: 10 };
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Hi." }, TAGGED);
    expect(host.asked.at(-1).messages[0].content).toContain("You are a child.");
  });
  test("a companion knows the hero by name and gets the comrade section", () => {
    const { host, st } = setup();
    st.party.name = "Ostap";
    const mate = st.party.mates[0];
    st.fighters.find((x: any) => x.id === mate.id).place = st.guild.place;
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    call(host, "POST", "/voice/w1/talk", { person: mate.id, text: "Rest here?" }, TAGGED);
    const m = host.asked.at(-1).messages;
    expect(m[0].content).toContain("I travel in Ostap's small party");
    expect(m.at(-1).content).toContain('Ostap: "Rest here?"');
  });
  test("a dry run shows the call and its sizes, asks no model and writes nothing", () => {
    const { host, p } = setup();
    const before = JSON.stringify([...host.files.entries()]);
    const r = call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Hello.", history, dry: true });
    expect(r.json.dry).toBe(true);
    expect(r.json.messages[0].role).toBe("system");
    expect(r.json.sizes).toHaveLength(r.json.messages.length);
    expect(host.asked).toHaveLength(0);
    expect(JSON.stringify([...host.files.entries()])).toBe(before);
    call(host, "PUT", "/voice/talkpresets", { active: "classic" });
    const c = call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Hello.", history, dry: true });
    expect(c.json.messages).toHaveLength(2);
    expect(c.json.messages[1].content).toContain("Recent talk:");
  });
  test("the samplers that are on go to the engine; the rest stay home", () => {
    const { host, p } = setup();
    call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Hello." }, TAGGED);
    expect(host.asked.at(-1).presetParams).toEqual({ temperature: 0.9, max_tokens: 2000, params: { top_p: 0.95 } });
    call(host, "PUT", "/voice/talkpresets", { active: "p_s", presets: [{ id: "p_s", name: "S", samplers: { temperature: { on: true, value: 1 }, top_p: { on: false }, frequency_penalty: { on: true, value: 0.2 } } }] });
    call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Hello." }, TAGGED);
    expect(host.asked.at(-1).presetParams).toEqual({ temperature: 1, max_tokens: 2000, params: { frequency_penalty: 0.2 } });
  });
  test("the whole call stays a fixed, measured size: the data within the talk budget, the texts within their caps", () => {
    const { host, p } = setup();
    const long = Array.from({ length: 12 }, (_, i) => ({ who: i % 2 ? "them" : "me", text: `*I did thing ${i}.* "${"word ".repeat(70)}"` }));
    for (const context of [1, 2, 4]) {
      host.files.set("models.json", JSON.stringify({ v: 1, kinds: {}, tune: { think: "off", room: 1, context, keep: 0 } }));
      const r = call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Tell me everything about the roads and the village.", history: long, dry: true });
      // editable texts at their caps (about 5,000 characters) + locked blocks + the data budget (3,500 x context)
      expect(r.json.total).toBeLessThan(5000 + 2500 + 3500 * context + 1200 * context);
    }
  });
});
