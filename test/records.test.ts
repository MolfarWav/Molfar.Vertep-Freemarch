// The first piece of the people's records: land counts the talks (`seen`), voice states the relation from
// code, memory caps notes per keeper, and a forgotten passer-by takes their talk files along.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as M from "../plugins/memory/plugin.js";
import * as V from "../plugins/voice/plugin.js";

function fakeHost() {
  const files = new Map<string, string>();
  files.set("talk-presets.json", JSON.stringify({ active: "classic" })); // these tests read the Classic layout
  return {
    files,
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
    },
    llm: { results: {} as any, request(key: string, req: any) { this.pending = { key, req }; }, pending: null as any },
  };
}
function town() {
  const w = L.newWorld({ seed: "records-1", lang: "en" });
  const st = w.state;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  return { st, grid: w.grid, place };
}

describe("the voice's copies of land's standing and bond mix", () => {
  test("agree with land for many bonds", () => {
    let x = 7;
    const r = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648) * 200 - 100;
    for (let i = 0; i < 3000; i++) {
      const bond = { trust: r(), comfort: r(), attraction: r(), respect: r(), affection: r() };
      const cls = i % 5 ? "neutral" : "hostile";
      expect(V.tierOf(bond)).toBe(L.standingOf(bond).tier);
      expect(V.mixOf(bond, cls)).toBe(L.bondOf(bond, cls));
    }
    for (let t = -5; t <= 5; t++) expect(V.relationFact({ clock: { t: 0 } }, { bond: { trust: t * 20, respect: t * 20, affection: t * 20 } })).toContain(L.tierName(t, "en"));
  });
});

describe("talks counted", () => {
  test("greet counts each talk and keeps the one before; a snapshot keeps the count", () => {
    const { st, grid, place } = town();
    const p = L.personById(st, L.meetFolk(st, place.id, "market:1", "smith").id);
    L.greet(st, p.id);
    expect(p.seen).toEqual({ first: st.clock.t, last: st.clock.t, n: 1 });
    const t0 = st.clock.t;
    st.clock.t += 3 * 1440;
    L.greet(st, p.id);
    expect(p.seen).toEqual({ first: t0, prev: t0, last: st.clock.t, n: 2 });
    const merged = L.mergeSnapshot(JSON.parse(JSON.stringify(st)), JSON.parse(JSON.stringify(st)), grid);
    expect(L.personById(merged, p.id).seen).toEqual(p.seen);
  });
});

describe("the relation line", () => {
  const person = (seen?: any, bond: any = {}) => ({ id: "n9", bond, seen, soul: { class: "neutral" } });
  test("a first talk says so, counted or not yet saved", () => {
    expect(V.relationFact({ clock: { t: 5000 } }, person())).toContain("never spoken");
    expect(V.relationFact({ clock: { t: 5000 } }, person({ first: 5000, last: 5000, n: 1 }))).toContain("never spoken");
  });
  test("an earlier talk is counted with its day, whether or not the page saved this one's opening", () => {
    const now = 10 * 1440 + 600;
    const saved = V.relationFact({ clock: { t: now } }, person({ first: 1440, prev: 7 * 1440, last: now - 5, n: 4 }));
    expect(saved).toContain("3 times before");
    expect(saved).toContain("first on day 2");
    expect(saved).toContain("3 days ago");
    const lagging = V.relationFact({ clock: { t: now } }, person({ first: 1440, last: 9 * 1440 + 600, n: 1 }));
    expect(lagging).toContain("once before");
    expect(lagging).toContain("yesterday");
  });
  test("the bond's mix is named, plain strangers are not", () => {
    expect(V.relationFact({ clock: { t: 0 } }, person(undefined, { trust: 40, comfort: 40, affection: 40 }))).toContain("friendship");
    expect(V.relationFact({ clock: { t: 0 } }, person())).not.toContain("what you feel");
  });
  test("the talk prompt carries it", () => {
    const host = fakeHost();
    const r = L.handleRoute({ method: "POST", path: "/land/saves", body: { seed: "records-2" }, query: {} }, host);
    const st = r.json.state;
    const master = st.people.find((x: any) => x.role === "guildmaster");
    master.seen = { first: 0, last: 0, n: 1 };
    st.clock.t = 2 * 1440;
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    host.llm.results = {};
    V.handleRoute({ method: "POST", path: "/voice/w1/talk", body: { person: master.id, text: "Hello again" }, query: {} }, host);
    const prompt = host.llm.pending.req.messages[1].content;
    expect(prompt).toContain("You have talked with the player once before");
    expect(prompt).toContain("How you stand with them:");
  });
});

describe("notes are capped per keeper", () => {
  const note = (i: number, knownBy: string[], weight = "everyday") => ({ id: `m${i}`, t: i, about: "me", text: `note ${i}`, kind: "event", weight, knownBy });
  test("one person's many notes never push out another's", () => {
    const m = M.emptyMemory();
    m.notes.push(note(0, ["n1", "me"], "key"), note(1, ["n1", "me"]));
    for (let i = 2; i < 300; i++) m.notes.push(note(i, ["n2", "me"]));
    M.capNotes(m);
    expect(m.notes.filter((n: any) => n.knownBy[0] === "n1")).toHaveLength(2);
    expect(m.notes.filter((n: any) => n.knownBy[0] === "n2")).toHaveLength(M.MAX.person);
    expect(m.notes.at(-1).id).toBe("m299");
  });
  test("a keeper's everyday notes go before their important ones; shared notes have their own cap", () => {
    const m = M.emptyMemory();
    m.notes.push(note(0, ["n1"], "key"));
    for (let i = 1; i <= M.MAX.person; i++) m.notes.push(note(i, ["n1"]));
    for (let i = 100; i < 200; i++) m.notes.push(note(i, ["all"]));
    M.capNotes(m);
    expect(m.notes.some((n: any) => n.id === "m0")).toBe(true);
    expect(m.notes.some((n: any) => n.id === "m1")).toBe(false);
    expect(m.notes.filter((n: any) => M.keeperOf(n) === "shared")).toHaveLength(M.MAX.shared);
    expect(M.keeperOf(note(1, ["n1", "n2"]))).toBe("shared");
    expect(M.keeperOf(note(1, ["n1", "party", "me"]))).toBe("n1");
  });
});

describe("a forgotten passer-by", () => {
  test("takes their talk and its recaps along when the page's list forgets them", () => {
    const host = fakeHost();
    const r = L.handleRoute({ method: "POST", path: "/land/saves", body: { seed: "records-3" }, query: {} }, host);
    const st = r.json.state;
    const place = L.placeById(st, st.guild.place);
    st.party.at = [place.x, place.y];
    const a = L.meetFolk(st, place.id, "market:1", "smith").id;
    const b = L.meetFolk(st, place.id, "market:2", "smith").id;
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    host.files.set(`saves/w1/talks/${a}.json`, "[]");
    host.files.set(`saves/w1/talks/${b}.json`, "[]");
    host.files.set("saves/w1/talks/recaps.json", JSON.stringify({ [a]: { known: "x" }, [b]: { known: "y" } }));
    const next = JSON.parse(JSON.stringify(st));
    next.folk = next.folk.filter((p: any) => p.id !== a);
    expect(L.handleRoute({ method: "PUT", path: "/land/saves/w1/state", body: { state: next }, query: {} }, host).status).toBe(200);
    expect(host.files.has(`saves/w1/talks/${a}.json`)).toBe(false);
    expect(host.files.has(`saves/w1/talks/${b}.json`)).toBe(true);
    expect(Object.keys(JSON.parse(host.files.get("saves/w1/talks/recaps.json") as string))).toEqual([b]);
  });
});

// The second piece: the memory plugin keeps each person's story with the party and retells it when a week
// closes; voice gives it to the talk and to the test window.
describe("a person's story with the party", () => {
  const WEEK = 7 * 1440;
  function week(seed: string) {
    const { state: st } = L.newWorld({ seed, lang: "en" });
    const p = st.people.find((x: any) => x.role === "head");
    const said: any = { n: 0, lines: [] };
    V.addSaid(said, 100, p.id, [{ who: "me", text: "I will find your goat" }, { who: p.id, text: "Bless you" }]);
    st.clock.t = WEEK + 10;
    return { st, p, said };
  }
  test("the chapter call asks for the story of each person talked with, with their old one", () => {
    const { st, p, said } = week("story-1");
    const m = M.emptyMemory();
    m.people[p.id] = { story: "I met the party at the well and lent them a rope.", t: 0, week: 0 };
    const span = M.pendingSpan(m, said.lines, st, {});
    const ask = M.memoryAsk(st, {}, m, span);
    expect(ask).toContain(`Stories: for each of ${p.id}`);
    expect(ask).toContain(`${p.id}: I met the party at the well`);
    expect(ask).toContain('"stories"');
    expect(ask.length).toBeLessThanOrEqual(M.BUDGET.memory);
  });
  test("the model's story is kept for those talked with only, and cut to size from its oldest sentences", () => {
    const { st, p, said } = week("story-2");
    const m = M.emptyMemory();
    const span = M.pendingSpan(m, said.lines, st, {});
    const long = `${"I remember an old thing. ".repeat(20)}The party promised to find my goat.`;
    const answer = M.cleanAnswer({ chapter: { label: "Goat", text: "The party met the head and promised to find a goat." }, stories: [{ id: p.id, story: long }, { id: "n999", story: "Someone else entirely, never talked with." }] }, st, m, span);
    expect(Object.keys(answer.stories)).toEqual([p.id]);
    M.fileChapter(m, st, {}, span, answer);
    expect(m.people[p.id].story.length).toBeLessThanOrEqual(M.PERSON_STORY);
    expect(m.people[p.id].story.endsWith("The party promised to find my goat.")).toBe(true);
    expect(m.people[p.id].plain).toBeUndefined();
  });
  test("with no model, the old story takes the week's recaps; a forgotten person's record goes", () => {
    const { st, p, said } = week("story-3");
    const m = M.emptyMemory();
    m.people[p.id] = { story: "I lent the party a rope.", t: 0, week: 0 };
    m.people.n999 = { story: "Gone.", t: 0, week: 0 };
    const span = M.pendingSpan(m, said.lines, st, {});
    M.fileChapter(m, st, {}, span, null, { [p.id]: { past: [{ t: 100, text: "The player promised to find my goat" }, { t: -5000, text: "too old" }] } });
    expect(m.people[p.id].story).toBe("I lent the party a rope. Day 1: The player promised to find my goat.");
    expect(m.people[p.id].plain).toBe(true);
    expect(m.people.n999).toBeUndefined();
  });
  test("the talk prompt and the test window carry it", () => {
    const host = fakeHost();
    const r = L.handleRoute({ method: "POST", path: "/land/saves", body: { seed: "story-4" }, query: {} }, host);
    const st = r.json.state;
    const master = st.people.find((x: any) => x.role === "guildmaster");
    const mem = M.emptyMemory();
    mem.people[master.id] = { story: "I gave the party its first job, and they came back late.", t: 0, week: 1 };
    host.files.set("saves/w1/memory.json", JSON.stringify(mem));
    host.llm.results = {};
    V.handleRoute({ method: "POST", path: "/voice/w1/talk", body: { person: master.id, text: "Hello again" }, query: {} }, host);
    const prompt = host.llm.pending.req.messages[1].content;
    expect(prompt).toContain("Your story with the player so far (earlier weeks): I gave the party its first job");
    expect(prompt.length).toBeLessThanOrEqual(V.BUDGET.talk);
    const view = V.handleRoute({ method: "POST", path: "/voice/w1/recap", body: { person: master.id, view: true }, query: {} }, host);
    expect(view.json.story).toBe("I gave the party its first job, and they came back late.");
  });
});

// The third piece: the note on the player lives in the person's record, and an old story closes into arcs.
describe("the note on the player lives in the person's record", () => {
  function save(seed: string) {
    const host = fakeHost();
    const r = L.handleRoute({ method: "POST", path: "/land/saves", body: { seed }, query: {} }, host);
    const st = r.json.state;
    const p = st.people.find((x: any) => x.role === "guildmaster");
    return { host, st, p };
  }
  const memOf = (host: any) => JSON.parse(host.files.get("saves/w1/memory.json") as string);
  test("a closing talk writes it into memory.json, and the talk reads it from there", () => {
    const { host, p } = save("known-1");
    const said = (talk: string, text: string, reply: string) => {
      host.llm.results = {};
      V.handleRoute({ method: "POST", path: "/voice/w1/talk", body: { person: p.id, text, talk }, query: {} }, host);
      host.llm.results = { words: { text: JSON.stringify({ reply, options: [] }) } };
      V.handleRoute({ method: "POST", path: "/voice/w1/talk", body: { person: p.id, text, talk }, query: {} }, host);
    };
    said("a", "I will find your goat", "Bless you");
    said("a", "Truly", "Then go");
    host.llm.results = {};
    V.handleRoute({ method: "POST", path: "/voice/w1/recap", body: { person: p.id, talk: "a" }, query: {} }, host);
    host.llm.results = { words: { text: JSON.stringify({ recap: "The player promised my goat.", known: "A traveller who promised to find my goat." }) } };
    V.handleRoute({ method: "POST", path: "/voice/w1/recap", body: { person: p.id, talk: "a" }, query: {} }, host);
    expect(memOf(host).people[p.id].known).toBe("A traveller who promised to find my goat.");
    expect(M.cleanMemory(memOf(host)).v).toBe(1); // a file voice made is one the memory plugin keeps
    expect(JSON.parse(host.files.get("saves/w1/talks/recaps.json") as string)[p.id].known).toBeUndefined();
    host.llm.results = {};
    V.handleRoute({ method: "POST", path: "/voice/w1/talk", body: { person: p.id, text: "Back", talk: "b" }, query: {} }, host);
    expect(host.llm.pending.req.messages[1].content).toContain("What you know of this player: A traveller who promised to find my goat.");
  });
  test("an older save's note in recaps.json is read, then moved at the next talk; the memory plugin keeps it", () => {
    const { host, st, p } = save("known-2");
    host.files.set("saves/w1/talks/recaps.json", JSON.stringify({ [p.id]: { open: "a", known: "Owes me two coins.", past: [] } }));
    host.files.set("saves/w1/memory.json", JSON.stringify({ ...M.emptyMemory(), notes: [{ id: "m1", t: 0, about: "me", text: "kept", kind: "event", weight: "key", knownBy: ["me"] }] }));
    expect(V.handleRoute({ method: "POST", path: "/voice/w1/recap", body: { person: p.id, view: true }, query: {} }, host).json.known).toBe("Owes me two coins.");
    host.llm.results = { words: { text: JSON.stringify({ reply: "Well?", options: [] }) } };
    V.handleRoute({ method: "POST", path: "/voice/w1/talk", body: { person: p.id, text: "Hi", talk: "b" }, query: {} }, host);
    const m = memOf(host);
    expect(m.people[p.id].known).toBe("Owes me two coins.");
    expect(m.notes[0].text).toBe("kept"); // voice wrote one field and kept the rest
    // a week's chapter keeps the note
    const said: any = { n: 0, lines: [] };
    V.addSaid(said, 100, p.id, [{ who: "me", text: "Hi" }, { who: p.id, text: "Well?" }]);
    st.clock.t = 7 * 1440 + 10;
    const span = M.pendingSpan(m, said.lines, st, {});
    M.fileChapter(m, st, {}, span, null, {});
    expect(m.people[p.id].known).toBe("Owes me two coins.");
  });
});

describe("an old story closes into an arc", () => {
  const WEEK = 7 * 1440;
  function weekAt(seed: string, w: number) {
    const { state: st } = L.newWorld({ seed, lang: "en" });
    const p = st.people.find((x: any) => x.role === "head");
    const said: any = { n: 0, lines: [] };
    V.addSaid(said, (w - 1) * WEEK + 100, p.id, [{ who: "me", text: "Hello" }, { who: p.id, text: "Hello" }]);
    st.clock.t = w * WEEK + 10;
    return { st, p, said };
  }
  test("the prompt marks a story that has run its weeks, and the model's arc is kept", () => {
    const { st, p, said } = weekAt("arc-1", 6);
    const m: any = { ...M.emptyMemory(), saidI: 0 };
    m.people[p.id] = { story: "I lent the party a rope. They came back with it.", since: 1, week: 4, known: "Honest folk." };
    const span = M.pendingSpan(m, said.lines, st, {});
    expect(span.week).toBe(6);
    expect(M.memoryAsk(st, {}, m, span)).toContain(`${p.id} (close): I lent the party a rope.`);
    const answer = M.cleanAnswer({ chapter: { label: "A greeting", text: "The party greeted the head of the village again." }, stories: [{ id: p.id, story: "I greeted the party again this week.", arc: { label: "The rope", facts: ["I lent the party a rope", "They returned it", ""], feel: "I came to trust them." } }] }, st, m, span);
    M.fileChapter(m, st, {}, span, answer);
    const rec = m.people[p.id];
    expect(rec.story).toBe("I greeted the party again this week.");
    expect(rec.since).toBe(6);
    expect(rec.known).toBe("Honest folk.");
    expect(rec.arcs).toEqual([{ from: 1, to: 4, label: "The rope", facts: ["I lent the party a rope", "They returned it"], feel: "I came to trust them." }]);
  });
  test("with no model, code closes an old story itself; a young one just grows", () => {
    const { st, p, said } = weekAt("arc-2", 6);
    const m: any = M.emptyMemory();
    m.people[p.id] = { story: "I lent the party a rope. They came back with it.", since: 1, week: 4 };
    M.fileChapter(m, st, {}, M.pendingSpan(m, said.lines, st, {}), null, { [p.id]: { past: [{ t: 5 * WEEK + 100, text: "The player said hello" }] } });
    expect(m.people[p.id].arcs).toEqual([{ from: 1, to: 4, label: "", facts: ["I lent the party a rope.", "They came back with it."], feel: "", plain: true }]);
    expect(m.people[p.id].story).toBe("Day 36: The player said hello.");
    const young = weekAt("arc-3", 3);
    const m2: any = M.emptyMemory();
    m2.people[young.p.id] = { story: "I lent the party a rope.", since: 1, week: 2 };
    M.fileChapter(m2, young.st, {}, M.pendingSpan(m2, young.said.lines, young.st, {}), null, {});
    expect(m2.people[young.p.id].arcs).toBeUndefined();
    expect(m2.people[young.p.id].story).toBe("I lent the party a rope.");
  });
  test("past six arcs the oldest merge, two facts of each", () => {
    const arcs = Array.from({ length: 7 }, (_, i) => ({ from: i, to: i, label: `a${i}`, facts: [`f${i}a`, `f${i}b`, `f${i}c`], feel: `e${i}` }));
    M.capArcs(arcs);
    expect(arcs).toHaveLength(M.ARCS_MAX);
    expect(arcs[0]).toEqual({ from: 0, to: 1, label: "a0", facts: ["f0a", "f0b", "f1a", "f1b"], feel: "e1" });
    expect(arcs[1].from).toBe(2);
  });
  test("the talk, the test window and the world book show the arcs", () => {
    const host = fakeHost();
    const r = L.handleRoute({ method: "POST", path: "/land/saves", body: { seed: "arc-4" }, query: {} }, host);
    const st = r.json.state;
    const master = st.people.find((x: any) => x.role === "guildmaster");
    const mem = M.emptyMemory();
    mem.people[master.id] = { story: "This week I gave them a job.", since: 5, week: 5, arcs: [{ from: 1, to: 4, label: "First jobs", facts: ["The party cleared the old mill"], feel: "I was proud of them." }] };
    host.files.set("saves/w1/memory.json", JSON.stringify(mem));
    host.llm.results = {};
    V.handleRoute({ method: "POST", path: "/voice/w1/talk", body: { person: master.id, text: "Hello again" }, query: {} }, host);
    const prompt = host.llm.pending.req.messages[1].content;
    expect(prompt).toContain("Before that, with the player (oldest first):\nweeks 1-4, First jobs: The party cleared the old mill. You felt: I was proud of them.");
    expect(prompt.length).toBeLessThanOrEqual(V.BUDGET.talk);
    expect(V.handleRoute({ method: "POST", path: "/voice/w1/recap", body: { person: master.id, view: true }, query: {} }, host).json.arcs[0].label).toBe("First jobs");
  });
});
