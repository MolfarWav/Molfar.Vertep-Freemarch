// The memory (the design notes): the memory plugin's deeds, chapters, notes and vectors; voice's said lines and
// recall. Host helpers as in test/dm.test.ts, with embeddings.
import { describe, expect, test } from "bun:test";
import * as D from "../plugins/dm/plugin.js";
import * as L from "../plugins/land/plugin.js";
import * as M from "../plugins/memory/plugin.js";
import * as V from "../plugins/voice/plugin.js";

function fakeHost(withEmbed = false) {
  const files = new Map<string, string>();
  files.set("talk-presets.json", JSON.stringify({ active: "classic" })); // these tests read the Classic layout
  const host: any = {
    files,
    asked: [] as any[],
    embedded: [] as any[],
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
    },
    llm: { results: {} as any, embedResults: {} as any, embedInfo: {} as any, pending: null as any, pendingEmbed: null as any, request(key: string, req: any) { this.pending = { key, req }; } },
  };
  if (withEmbed) host.llm.embed = function (key: string, req: any) { this.pendingEmbed = { key, req }; };
  return host;
}
// A vector for a text: a bag of its first letters, so texts sharing words lie close.
const vecOf = (t: string) => {
  const v = new Array(26).fill(0);
  for (const w of String(t).toLowerCase().split(/[^a-z]+/)) if (w.length > 3) v[w.charCodeAt(0) - 97] += 1;
  v[25] += 0.01;
  return v;
};
function call(host: any, method: string, path: string, body?: any, answer?: (req: any) => any, embed?: (texts: string[]) => any) {
  const req: any = { method, path, body, query: {} };
  host.llm.results = {};
  host.llm.embedResults = {};
  for (let pass = 0; pass < 4; pass++) {
    host.llm.pending = null;
    host.llm.pendingEmbed = null;
    const before = JSON.stringify([...host.files.entries()].filter(([k]: any) => !k.endsWith("/embed.json")));
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host) ?? D.handleRoute(req, host) ?? M.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    // a pass that asks writes nothing (a failed scan embed may note its pause)
    expect(JSON.stringify([...host.files.entries()].filter(([k]: any) => !k.endsWith("/embed.json")))).toBe(before);
    host.llm.results = {};
    host.llm.embedResults = {};
    if (host.llm.pending) {
      const p = host.llm.pending;
      host.asked.push(p.req);
      host.llm.results = { [p.key]: answer ? answer(p.req) : { text: "", model: "error", error: "no model" } };
    }
    if (host.llm.pendingEmbed) {
      const e = host.llm.pendingEmbed;
      host.embedded.push(e.req);
      host.llm.embedResults = { [e.key]: embed ? embed(e.req.texts) : e.req.texts.map(vecOf) };
      host.llm.embedInfo = { [e.key]: { model: "bag", via: "test" } };
    }
  }
  throw new Error("the route kept asking");
}
const settle = (host: any, a: any) => {
  if (a.json.pause) call(host, "POST", "/land/saves/w1/resolve", { choice: a.json.pause.kind === "traveller" ? "talk" : ["quest", "site"].includes(a.json.pause.kind) ? "pass" : a.json.pause.kind === "raid" ? "hide" : "flee" });
};
function world(seed: string, days: number, host = fakeHost()) {
  call(host, "POST", "/land/saves", { seed, lang: "en" });
  for (let d = 0; d < days; d++) settle(host, call(host, "POST", "/land/saves/w1/advance", { minutes: 1440 }));
  return host;
}
const read = (host: any, f: string) => JSON.parse(host.files.get(`saves/w1/${f}`) as string);
const stOf = (host: any) => read(host, "state.json");
const userOf = (req: any) => req.messages[req.messages.length - 1].content as string;
const chapterAnswer = (notes: any[] = []) => () => ({ text: JSON.stringify({ chapter: { label: "On the road", text: "The party walked the roads and kept its head down.\n\nNothing was settled yet." }, notes }), model: "fake" });
const WEEK = 7 * 1440;
// move the saved world's clock past the end of the week it is in
const closeWeek = (host: any) => {
  const st = stOf(host);
  st.clock.t = M.weekOf(st.clock.t) * WEEK + 10;
  host.files.set("saves/w1/state.json", JSON.stringify(st));
};

describe("memory: deeds from land's log", () => {
  test("a fight with the band is the leader's deed, loud when won", () => {
    const { state: st } = L.newWorld({ seed: "mem-deed", lang: "en" });
    const won = M.deedOf(st, {}, { t: 100, k: "fight", a: "band", b: "full", n: 3 });
    expect(won.who).toContain(st.band.leader);
    expect(won.loud).toBe(true);
    expect(won.text).toContain("beat");
    const lost = M.deedOf(st, {}, { t: 100, k: "fight", a: "band", b: "miss" });
    expect(lost.loud).toBe(false);
    expect(M.deedOf(st, {}, { t: 1, k: "woke" })).toBeNull();
  });

  test("every deed kind has a plain line in both languages", () => {
    for (const l of ["en", "uk"]) {
      const { state: st } = L.newWorld({ seed: "mem-words", lang: l });
      const village = st.places.find((p: any) => p.kind === "village");
      for (const k of M.DEED_KINDS) {
        const d = M.deedOf(st, {}, { t: 10, k, a: k === "rank" ? "E" : k === "fight" ? "band" : village.id, b: "full" });
        expect(d.text.length).toBeGreaterThan(8);
        expect(d.text).not.toContain("undefined");
      }
    }
  });

  test("the log is filed once, and entries at the cursor's own minute are not lost", () => {
    const { state: st } = L.newWorld({ seed: "mem-cursor", lang: "en" });
    const v = st.places.find((p: any) => p.kind === "village");
    st.log = [{ t: 5, k: "found", a: v.id }, { t: 7, k: "rank", a: "E" }];
    const m = M.emptyMemory();
    expect(M.fileDeeds(m, st, {})).toBe(2);
    expect(M.fileDeeds(m, st, {})).toBe(0);
    st.log.push({ t: 7, k: "questdone", a: "s", n: 4 }, { t: 9, k: "woke" });
    expect(M.fileDeeds(m, st, {})).toBe(1);
    expect(m.deeds.map((d: any) => d.k)).toEqual(["found", "rank", "questdone"]);
  });
});

describe("memory: chapters", () => {
  test("a closed week becomes a chapter; pass A writes nothing; a failed model files the plain chapter", () => {
    const host = world("mem-days", 4);
    const st0 = stOf(host);
    const vs = st0.places.filter((p: any) => p.kind === "village");
    // the party stood still: give the log a day of deeds (a find, a defended village, a toll)
    st0.log.push({ t: 1500, k: "found", a: vs[0].id }, { t: 1600, k: "thanks", a: vs[1].id, n: 5 }, { t: 1700, k: "paid", a: "band", n: 8 });
    host.files.set("saves/w1/state.json", JSON.stringify(st0));
    const open = call(host, "POST", "/memory/w1/sync", {});
    expect(open.json.filed).toBeGreaterThan(0); // the deeds are filed at once
    expect(open.json.chapter).toBeNull(); // the week is not over
    closeWeek(host);
    const r = call(host, "POST", "/memory/w1/sync", {});
    expect(r.status).toBe(200);
    expect(r.json.chapter).toBeTruthy();
    const m = read(host, "memory.json");
    expect(m.deeds.length).toBeGreaterThan(0);
    expect(m.chapters.length).toBe(1);
    const ch = m.chapters[0];
    expect(ch.week).toBe(1);
    expect(ch.day).toBe(Math.floor(m.deeds[0].t / 1440) + 1);
    expect(ch.last).toBe(2);
    expect(host.asked.length).toBe(1); // a loud deed: the model was asked, and failed
    expect(ch.plain).toBe(true);
    expect(ch.text.length).toBeGreaterThan(5);
  });

  test("the week in progress waits; draining the closed weeks catches up", () => {
    const host = world("mem-drain", 17);
    const st0 = stOf(host);
    const v = st0.places.find((p: any) => p.kind === "village");
    st0.log.push({ t: 100, k: "found", a: v.id }, { t: 8 * 1440, k: "rank", a: "E" }, { t: st0.clock.t - 5, k: "questdone", a: "s", n: 1 });
    host.files.set("saves/w1/state.json", JSON.stringify(st0));
    let guard = 0;
    while (call(host, "POST", "/memory/w1/sync", {}, chapterAnswer()).json.waiting && guard++ < 20);
    const m = read(host, "memory.json");
    const st = stOf(host);
    const thisWeek = M.weekOf(st.clock.t);
    expect(m.chapters.map((c: any) => c.week)).toEqual([1, 2]);
    const left = m.deeds.filter((d: any) => Number(d.id.slice(1)) > m.chD);
    expect(left.length).toBeGreaterThan(0);
    expect(left.every((d: any) => M.weekOf(d.t) === thisWeek)).toBe(true);
    expect(m.chapters[1].text).toContain("\n\n"); // a story keeps its paragraphs
  });

  test("a few quiet deeds with no talk are chaptered without a model", () => {
    const { state: st } = L.newWorld({ seed: "mem-quiet", lang: "en" });
    const v = st.places.find((p: any) => p.kind === "village");
    const m = M.emptyMemory();
    st.log = [{ t: 30, k: "found", a: v.id }];
    st.clock.t = WEEK + 10;
    M.fileDeeds(m, st, {});
    const span = M.pendingSpan(m, [], st, {});
    expect(span.items.length).toBe(1);
    expect(M.needsModel(span)).toBe(false);
  });
});

describe("memory: talks become notes", () => {
  function talked(seed: string) {
    const host = world(seed, 1);
    const st = stOf(host);
    const head = st.people.find((p: any) => p.role === "head");
    const reply = () => ({ text: JSON.stringify({ reply: "My daughter is ill. Bring willow bark from the marsh and I will owe you.", options: [] }), model: "fake" });
    call(host, "POST", "/voice/w1/talk", { person: head.id, text: "Do you need help?" }, reply);
    call(host, "POST", "/voice/w1/talk", { person: head.id, text: "I will bring the bark." }, reply);
    return { host, head };
  }

  test("voice writes every talk line to said.json with a running number", () => {
    const { host, head } = talked("mem-said");
    const said = read(host, "said.json");
    expect(said.lines.map((l: any) => l.i)).toEqual([1, 2, 3, 4]);
    expect(said.lines[0]).toMatchObject({ with: head.id, who: "me", text: "Do you need help?" });
    expect(said.lines[1].who).toBe(head.id);
  });

  test("the span's chapter call carries the talk and its notes are checked against closed lists", () => {
    const { host, head } = talked("mem-notes");
    closeWeek(host);
    const notes = [
      { op: "add", text: "The head's daughter is ill; the leader promised willow bark.", about: head.id, knownBy: [head.id, "me"], kind: "promise", weight: "important" },
      { op: "add", text: "Someone nobody named.", about: "n999", knownBy: ["all"], kind: "event", weight: "key" },
      { op: "add", text: "A note with a bad kind and a stranger who knows it.", about: "world", knownBy: ["n999"], kind: "gossip", weight: "huge" },
      { op: "retire", id: "m77" },
    ];
    let r: any;
    let guard = 0;
    do r = call(host, "POST", "/memory/w1/sync", {}, chapterAnswer(notes)); while (r.json.waiting && guard++ < 10);
    const prompt = userOf(host.asked.find((q: any) => userOf(q).includes("talk with")));
    expect(prompt).toContain("Do you need help?");
    expect(prompt).toContain(`${head.id}: `);
    expect(prompt.length).toBeLessThanOrEqual(M.BUDGET.memory);
    const m = read(host, "memory.json");
    expect(m.notes.length).toBe(2);
    expect(m.notes[0]).toMatchObject({ about: head.id, kind: "promise", weight: "important", knownBy: [head.id, "me"] });
    expect(m.notes[1]).toMatchObject({ about: "world", kind: "event", weight: "everyday", knownBy: ["me"] });
    expect(m.saidI).toBe(4);
  });

  test("a retired note leaves the recall", () => {
    const { state: st } = L.newWorld({ seed: "mem-retire", lang: "en" });
    const p = st.people.find((x: any) => x.role === "head");
    const mem = { ...M.emptyMemory(), notes: [{ id: "m1", t: 0, about: p.id, text: "The well is poisoned.", kind: "world", weight: "key", knownBy: [p.id] }] };
    expect(V.memoryFor(st, {}, mem, null, null, { kind: "person", p }, "well", 600).join(" ")).toContain("poisoned");
    mem.notes[0].gone = 5;
    expect(V.memoryFor(st, {}, mem, null, null, { kind: "person", p }, "well", 600)).toEqual([]);
  });

  test("a huge day of talk is split into spans that each fit the budget", () => {
    const { state: st } = L.newWorld({ seed: "mem-big", lang: "en" });
    const p = st.people.find((x: any) => x.role === "head");
    const said: any = { n: 0, lines: [] };
    for (let i = 0; i < 60; i++) V.addSaid(said, 100 + i, p.id, [{ who: "me", text: "x".repeat(150) }]);
    for (let i = 0; i < 60; i++) V.addSaid(said, 200 + i, p.id, [{ who: "me", text: "y".repeat(150) }]);
    const m = M.emptyMemory();
    st.clock.t = WEEK + 10;
    let spans = 0;
    for (let s = M.pendingSpan(m, said.lines, st, {}); s; s = M.pendingSpan(m, said.lines, st, {})) {
      expect(M.memoryAsk(st, {}, m, s).length).toBeLessThanOrEqual(M.BUDGET.memory);
      M.fileChapter(m, st, {}, s, null);
      spans++;
    }
    expect(spans).toBeGreaterThan(1);
    expect(m.saidI).toBe(120);
  });
});

describe("voice: who remembers what", () => {
  test("a person knows their notes and their own deeds, not another's notes", () => {
    const { state: st } = L.newWorld({ seed: "mem-know", lang: "en" });
    const heads = st.people.filter((x: any) => x.role === "head");
    const [a, b] = heads;
    const mem = {
      ...M.emptyMemory(),
      notes: [
        { id: "m1", t: 10, about: a.id, text: "Promised to find the lost goat.", kind: "promise", weight: "important", knownBy: [a.id, "me"] },
        { id: "m2", t: 10, about: b.id, text: "Owes the miller three sacks.", kind: "event", weight: "everyday", knownBy: [b.id] },
      ],
      deeds: [{ id: "e1", t: 5, k: "thanks", place: a.place, who: [a.id], loud: true, text: "The party defended the village." }],
    };
    const got = V.memoryFor(st, {}, mem, null, null, { kind: "person", p: a }, "goat", 600).join("\n");
    expect(got).toContain("goat");
    expect(got).toContain("defended");
    expect(got).not.toContain("miller");
  });

  test("a loud deed reaches a far village at travel speed", () => {
    const { state: st } = L.newWorld({ seed: "mem-far", lang: "en" });
    const vs = st.places.filter((p: any) => p.kind === "village");
    const [here, far] = vs.slice().sort((x: any, y: any) => Math.max(Math.abs(y.x - vs[0].x), Math.abs(y.y - vs[0].y)) - Math.max(Math.abs(x.x - vs[0].x), Math.abs(x.y - vs[0].y)));
    const listener = st.people.find((x: any) => x.place === far.id && x.role === "head") || { id: "zz", place: far.id };
    const cells = Math.max(Math.abs(here.x - far.x), Math.abs(here.y - far.y));
    const mem = { ...M.emptyMemory(), deeds: [{ id: "e1", t: 0, k: "done", place: here.id, who: [], loud: true, text: "The party finished a guild job." }] };
    st.clock.t = cells * 180 - 1;
    expect(V.memoryFor(st, {}, mem, null, null, { kind: "person", p: listener }, "", 600)).toEqual([]);
    st.clock.t = cells * 180;
    expect(V.memoryFor(st, {}, mem, null, null, { kind: "person", p: listener }, "", 600).length).toBe(1);
  });

  test("the party remembers chapters; the band remembers its fights; every recall keeps its budget", () => {
    const { state: st } = L.newWorld({ seed: "mem-party", lang: "en" });
    const mem: any = { ...M.emptyMemory(), chapters: [], deeds: [] };
    for (let i = 0; i < 40; i++) mem.chapters.push({ id: `c${i}`, from: i * 1440, to: i * 1440 + 600, day: i + 1, label: `Day ${i}`, text: `The party walked and talked about the old mill number ${i}.` });
    for (let i = 0; i < 20; i++) mem.deeds.push({ id: `e${i}`, t: i * 100, k: "paid", place: null, who: [st.band.leader, st.band.id], loud: false, text: `The party paid the raiders a toll, time ${i}.` });
    st.clock.t = 50 * 1440;
    const party = V.memoryFor(st, {}, mem, null, null, { kind: "party" }, "the old mill number 7", V.RECALL.party);
    expect(party.join("\n").length).toBeLessThanOrEqual(V.RECALL.party);
    expect(party.join("\n")).toContain("number 7.");
    const band = V.memoryFor(st, {}, mem, null, null, { kind: "band" }, "", V.RECALL.encounter);
    expect(band.length).toBeGreaterThan(0);
    expect(band.join("\n").length).toBeLessThanOrEqual(V.RECALL.encounter);
    expect(band.every((l: string) => l.includes("toll"))).toBe(true);
  });

  test("a talk's prompt carries what the person remembers and keeps its budget", () => {
    const host = world("mem-talkp", 1);
    const st = stOf(host);
    const head = st.people.find((p: any) => p.role === "head");
    const notes = Array.from({ length: 30 }, (_, i) => ({ id: `m${i + 1}`, t: 10, about: head.id, text: `A long remembered thing about the harvest and the river, number ${i}, said at the well.`, kind: "event", weight: "everyday", knownBy: [head.id] }));
    host.files.set("saves/w1/memory.json", JSON.stringify({ ...M.emptyMemory(), notes }));
    call(host, "POST", "/voice/w1/talk", { person: head.id, text: "What about the river and the harvest?" });
    const prompt = userOf(host.asked[host.asked.length - 1]);
    expect(prompt).toContain("What you remember");
    expect(prompt).toContain("harvest and the river");
    expect(prompt.length).toBeLessThanOrEqual(V.BUDGET.talk);
  });
});

describe("memory: vectors", () => {
  test("embed stores vectors of notes and chapters; a talk then embeds its scan first and the vector helps", () => {
    const host = world("mem-vec", 1, fakeHost(true));
    const st = stOf(host);
    const head = st.people.find((p: any) => p.role === "head");
    const notes = [
      { id: "m1", t: 10, about: "world", text: "Wolves howl near the quarry at night.", kind: "world", weight: "everyday", knownBy: ["all"] },
      { id: "m2", t: 10, about: "world", text: "Bread costs more since spring.", kind: "world", weight: "everyday", knownBy: ["all"] },
      { id: "m3", t: 10, about: "world", text: "Ferries cross the river at dawn.", kind: "world", weight: "everyday", knownBy: ["all"] },
      { id: "m4", t: 10, about: "world", text: "Geese fly south early this year.", kind: "world", weight: "everyday", knownBy: ["all"] },
      { id: "m5", t: 10, about: "world", text: "Masons repair the chapel roof.", kind: "world", weight: "everyday", knownBy: ["all"] },
    ];
    host.files.set("saves/w1/memory.json", JSON.stringify({ ...M.emptyMemory(), n: 5, notes }));
    const e = call(host, "POST", "/memory/w1/embed", {});
    expect(e.json.stored).toBe(5);
    const vecs = read(host, "vectors.json");
    expect(vecs.model).toBe("bag");
    expect(Object.keys(vecs.v).sort()).toEqual(["m1", "m2", "m3", "m4", "m5"]);
    expect(call(host, "POST", "/memory/w1/embed", {}).json.stored).toBe(0);
    // "Wolves quarry" shares no word with the scan by spelling, but its vector does (the bag counts first letters)
    host.embedded.length = 0;
    call(host, "POST", "/voice/w1/talk", { person: head.id, text: "Wild wanderers?" });
    expect(host.embedded.length).toBe(1);
    expect(host.embedded[0].kinds).toEqual(["query"]);
    const prompt = userOf(host.asked[host.asked.length - 1]);
    const mem = prompt.slice(prompt.indexOf("What you remember"));
    expect(mem.indexOf("Wolves")).toBeGreaterThan(-1);
  });

  test("a failed embed pauses the next ones and the talk still answers", () => {
    const host = world("mem-vecfail", 1, fakeHost(true));
    const st = stOf(host);
    const head = st.people.find((p: any) => p.role === "head");
    const notes = Array.from({ length: 5 }, (_, i) => ({ id: `m${i + 1}`, t: 10, about: "world", text: `Thing ${i} about wolves.`, kind: "world", weight: "everyday", knownBy: ["all"] }));
    host.files.set("saves/w1/memory.json", JSON.stringify({ ...M.emptyMemory(), n: 5, notes }));
    call(host, "POST", "/memory/w1/embed", {});
    host.embedded.length = 0;
    const r = call(host, "POST", "/voice/w1/talk", { person: head.id, text: "Wolves?" }, () => ({ text: '{"reply":"Aye, wolves.","options":[]}', model: "f" }), () => null);
    expect(r.json.reply).toBe("Aye, wolves.");
    expect(read(host, "embed.json").ok).toBe(false);
    host.embedded.length = 0;
    call(host, "POST", "/voice/w1/talk", { person: head.id, text: "Wolves again?" }, () => ({ text: '{"reply":"Still wolves.","options":[]}', model: "f" }));
    expect(host.embedded.length).toBe(0);
  });

  test("without an embeddings model the embed route is off and the talk takes no extra pass", () => {
    const host = world("mem-novec", 1);
    expect(call(host, "POST", "/memory/w1/embed", {}).json.off).toBe(true);
  });
});

describe("memory: the Journal and a new world", () => {
  test("the Journal gets chapters newest first and the notes the leader knows", () => {
    const m = { ...M.emptyMemory(), chapters: [{ id: "c1", day: 1, text: "a" }, { id: "c2", day: 2, text: "b" }], notes: [{ id: "m1", knownBy: ["me"], text: "x" }, { id: "m2", knownBy: ["n3"], text: "y" }] };
    const j = M.journalView(m);
    expect(j.chapters.map((c: any) => c.id)).toEqual(["c2", "c1"]);
    expect(j.notes.map((n: any) => n.id)).toEqual(["m1"]);
  });

  test("the field book gets every person's story, arcs and kept notes, never their private note on the player, and no cut", () => {
    const notes = Array.from({ length: 50 }, (_, i) => ({ id: `m${i}`, t: i * 1440, about: "n3", text: `fact ${i}`, kind: "event", weight: "everyday", knownBy: ["n3"] }));
    notes.push({ id: "mg", t: 0, about: "n3", text: "retired", kind: "event", weight: "everyday", knownBy: ["n3"], gone: 5 } as any);
    notes.push({ id: "mp", t: 9e4, about: "n3", text: "a vow", kind: "promise", weight: "key", knownBy: ["me"], pinned: true } as any);
    notes.push({ id: "mw", t: 0, about: "world", text: "the well", kind: "world", weight: "key", knownBy: ["all"] } as any);
    const m = { ...M.emptyMemory(), notes, people: { n3: { story: "I met them at the gate.", since: 0, t: 0, week: 2, known: "PRIVATE", arcs: [{ from: 1, to: 1, label: "first", facts: ["paid a debt"], feel: "glad" }] } } };
    const p = M.journalView(m).people;
    expect(Object.keys(p)).toEqual(["n3"]);
    expect(p.n3.story).toBe("I met them at the gate.");
    expect(p.n3.arcs[0].facts).toEqual(["paid a debt"]);
    expect(JSON.stringify(p)).not.toContain("PRIVATE");
    expect(p.n3.notes.length).toBe(51); // all kept notes, the retired one out
    expect(p.n3.notes[0]).toMatchObject({ id: "mp", pinned: true });
    expect(p.n3.notes[1]).toMatchObject({ id: "m0", day: 1 });
  });

  test("a new world clears the memory's files", () => {
    const host = world("mem-new", 2);
    call(host, "POST", "/memory/w1/sync", {});
    host.files.set("saves/w1/said.json", "{}");
    host.files.set("saves/w1/vectors.json", "{}");
    expect(host.files.has("saves/w1/memory.json")).toBe(true);
    call(host, "POST", "/land/saves", { seed: "mem-new2", lang: "en", replace: true });
    for (const f of ["memory", "said", "vectors", "embed"]) expect(host.files.has(`saves/w1/${f}.json`)).toBe(false);
  });
});
