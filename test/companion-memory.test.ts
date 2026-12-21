// The companion's memory and the player's corrections (the design notes): a companion in a talk
// of two remembers the road since joining; what the party chat says of a companion is kept under their person id; the
// memory is corrected through `POST /memory/<id>/edit`; how much is kept is `tune.keep` (everything by default).
import { describe, expect, test } from "bun:test";
import * as D from "../plugins/dm/plugin.js";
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
    llm: { results: {} as any, embedResults: {} as any, embedInfo: {} as any, pending: null as any, request(key: string, req: any) { this.pending = { key, req }; } },
  } as any;
}
function call(host: any, method: string, path: string, body?: any, answer?: (req: any) => any) {
  const req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 4; pass++) {
    host.llm.pending = null;
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host) ?? D.handleRoute(req, host) ?? M.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    host.llm.results = {};
    if (host.llm.pending) host.llm.results = { [host.llm.pending.key]: answer ? answer(host.llm.pending.req) : { text: "", error: "no model" } };
  }
  throw new Error("the route kept asking");
}
function world(days = 2) {
  const host = fakeHost();
  call(host, "POST", "/land/saves", { seed: "mates-memory", lang: "en" });
  for (let d = 0; d < days; d++) {
    const a = call(host, "POST", "/land/saves/w1/advance", { minutes: 1440 });
    if (a?.json?.pause) call(host, "POST", "/land/saves/w1/resolve", { choice: a.json.pause.kind === "traveller" ? "talk" : ["quest", "site"].includes(a.json.pause.kind) ? "pass" : a.json.pause.kind === "raid" ? "hide" : "flee" });
  }
  return host;
}
const read = (host: any, f: string) => JSON.parse(host.files.get(`saves/w1/${f}`) as string);
const write = (host: any, f: string, v: any) => host.files.set(`saves/w1/${f}`, JSON.stringify(v));
const note = (id: string, t: number, about: string, knownBy: string[], text: string, more: any = {}) => ({ id, t, about, text, kind: "event", weight: "everyday", knownBy, ...more });

describe("a companion remembers the road since joining", () => {
  test("party notes, chapters and the week's deeds since joining; not what came before", () => {
    const host = world();
    const st = read(host, "state.json");
    const mate = st.party.mates[0];
    const p = st.fighters.find((x: any) => x.id === mate.id);
    const since = 3000;
    const mem = {
      v: 1, n: 20, logT: -1, logK: 0, chD: 2, saidI: 0, people: {},
      deeds: [{ id: "e1", t: 3100, k: "found", place: null, who: [], loud: false, text: "The party found a ruined mill." }, { id: "e5", t: 3500, k: "fight", place: null, who: [], loud: true, text: "The party beat off wolves at the ford." }],
      chapters: [{ id: "c3", from: 1000, to: 2000, week: 1, day: 1, last: 2, label: "Before", text: "The party set out alone." }, { id: "c4", from: 3000, to: 3400, week: 1, day: 3, last: 3, label: "Together", text: "The party crossed the marsh with its new companion." }],
      notes: [
        note("m6", 3200, "party", ["party"], "The archer promised to show the path through the marsh."),
        note("m7", 1000, "me", ["me", "party"], "The leader owes the miller ten coins."),
        note("m8", 900, mate.id, [mate.id], "The archer once served in the castle guard."),
      ],
    };
    const lines = V.memoryFor(st, {}, mem, null, null, V.readerOf(st, p), "marsh path", 2000).join("\n");
    expect(V.readerOf(st, p)).toEqual({ kind: "mate", p, since: mate.since });
    const asMate = V.memoryFor(st, {}, mem, null, null, { kind: "mate", p, since }, "marsh path", 2000).join("\n");
    expect(asMate).toContain("path through the marsh");
    expect(asMate).toContain("castle guard"); // their own, from before
    expect(asMate).toContain("Together");
    expect(asMate).toContain("wolves at the ford"); // the week not told yet
    expect(asMate).not.toContain("owes the miller"); // before they joined
    expect(asMate).not.toContain("set out alone");
    expect(asMate).not.toContain("ruined mill"); // in a chapter already (e1 <= chD)
    // a person of the world does not know the party's talk
    const asPerson = V.memoryFor(st, {}, mem, null, null, { kind: "person", p }, "marsh path", 2000).join("\n");
    expect(asPerson).not.toContain("path through the marsh");
    expect(lines.length).toBeGreaterThan(0);
  });

  test("a pinned note comes first even when the budget is small", () => {
    const host = world();
    const st = read(host, "state.json");
    const mem = { v: 1, n: 30, chD: 0, deeds: [], chapters: [], people: {}, notes: [
      ...Array.from({ length: 12 }, (_, i) => note(`m${i + 1}`, 100 + i, "party", ["party"], `The party talked about the marsh path again, time ${i}.`, { weight: "key" })),
      note("m20", 50, "me", ["me"], "The leader swore an oath to the old lord.", { pinned: true }),
    ] };
    const out = V.memoryFor(st, {}, mem, null, null, { kind: "party" }, "marsh path", 120);
    expect(out.join("\n")).toContain("oath to the old lord");
  });
});

describe("what is said of a companion is kept", () => {
  test("the chronicle names companions by person id, and c1 from the model becomes that id", () => {
    const host = world();
    const st = read(host, "state.json");
    const mate = st.party.mates[0];
    const span: any = { week: 1, day: 1, items: [{ t: 10, said: { i: 1, t: 10, with: "party", who: mate.who, text: "I will show you the marsh path.", withName: "party", whoName: "x" }, line: "[day 1] x" }] };
    const ask = M.memoryAsk(st, {}, M.emptyMemory(), span);
    expect(ask).toContain(`${mate.id}: `);
    expect(ask).not.toMatch(/\bc1: /);
    const m = M.emptyMemory();
    const answer = M.cleanAnswer({ chapter: { label: "Week", text: "The party walked through the marsh and rested at the ford." }, notes: [
      { op: "add", text: "The archer promised to show the marsh path.", about: mate.who, knownBy: [mate.who, "me"], kind: "promise", weight: "important", pin: true },
      { op: "add", text: "The archer fears deep water.", about: mate.id, knownBy: ["party"], kind: "trait", weight: "everyday" },
    ] }, st, m, span);
    expect(answer!.adds).toHaveLength(2);
    expect(answer!.adds[0]).toMatchObject({ about: mate.id, knownBy: [mate.id, "me"], pinned: true });
    expect(answer!.adds[1].pinned).toBeUndefined();
  });

  test("the model cannot retire a pinned note", () => {
    const host = world();
    const st = read(host, "state.json");
    const m: any = M.emptyMemory();
    m.notes.push(note("m1", 5, "me", ["me"], "An oath to the lord.", { pinned: true }), note("m2", 6, "me", ["me"], "A small debt."));
    const span: any = { week: 1, day: 1, items: [{ t: 10, said: { i: 1, t: 10, with: "party", who: "me", text: "We paid.", withName: "party", whoName: "x" }, line: "x" }] };
    const a = M.cleanAnswer({ chapter: { label: "W", text: "The party paid its debts and moved on." }, notes: [{ op: "retire", id: "m1" }, { op: "retire", id: "m2" }] }, st, m, span);
    expect(a!.retire).toEqual(["m2"]);
  });
});

describe("the player corrects the memory", () => {
  function seeded() {
    const host = world();
    const st = read(host, "state.json");
    const mate = st.party.mates[0];
    const mem: any = M.emptyMemory();
    mem.n = 10;
    mem.notes.push(note("m1", 5, mate.id, [mate.id], "The archer likes rain."), note("m2", 6, "me", ["me"], "A small debt."));
    mem.chapters.push({ id: "c3", from: 0, to: 9, week: 1, day: 1, last: 1, label: "W", text: "Plain week.", plain: true });
    mem.people[mate.id] = { story: "We met at the guild.", since: 1, t: 9, week: 1, arcs: [{ from: 1, to: 2, label: "Old", facts: ["one", "two"], feel: "calm" }] };
    write(host, "memory.json", mem);
    return { host, mate };
  }
  const edit = (host: any, body: any) => call(host, "POST", "/memory/w1/edit", body);

  test("pin, forget, restore and reword a note", () => {
    const { host } = seeded();
    expect(edit(host, { note: "m1", op: "pin" }).status).toBe(200);
    expect(edit(host, { note: "m2", op: "retire" }).status).toBe(200);
    let m = read(host, "memory.json");
    expect(m.notes.find((n: any) => n.id === "m1").pinned).toBe(true);
    expect(m.notes.find((n: any) => n.id === "m2").gone).toBeGreaterThanOrEqual(0);
    edit(host, { note: "m2", op: "restore" });
    edit(host, { note: "m1", op: "text", text: "The archer loves the rain." });
    m = read(host, "memory.json");
    expect(m.notes.find((n: any) => n.id === "m2").gone).toBeUndefined();
    expect(m.notes.find((n: any) => n.id === "m1").text).toBe("The archer loves the rain.");
    expect(edit(host, { note: "m9", op: "pin" }).status).toBe(400);
    expect(edit(host, { note: "m1", op: "dance" }).status).toBe(400);
  });

  test("a fact pinned by hand, the story, the note on the player, an arc and a chapter", () => {
    const { host, mate } = seeded();
    expect(edit(host, { add: { about: mate.id, text: "We are sworn siblings." } }).status).toBe(200);
    expect(edit(host, { add: { about: "nobody", text: "x x x" } }).status).toBe(400);
    edit(host, { person: mate.id, story: "We met at the guild and crossed the marsh.", known: "The leader keeps their word." });
    edit(host, { person: mate.id, arc: { i: 0, facts: ["one fixed", "", "three"] } });
    edit(host, { chapter: "c3", label: "The marsh", text: "The party crossed the marsh." });
    const m = read(host, "memory.json");
    const added = m.notes.find((n: any) => n.by === "player");
    expect(added).toMatchObject({ about: mate.id, pinned: true, knownBy: [mate.id, "me"], weight: "key" });
    expect(m.people[mate.id].story).toContain("crossed the marsh");
    expect(m.people[mate.id].known).toBe("The leader keeps their word.");
    expect(m.people[mate.id].arcs[0].facts).toEqual(["one fixed", "three"]);
    expect(m.chapters[0]).toMatchObject({ label: "The marsh", text: "The party crossed the marsh." });
    expect(m.chapters[0].plain).toBeUndefined();
    edit(host, { person: mate.id, arc: { i: 0, drop: true } });
    edit(host, { chapter: "c3", drop: true });
    const after = read(host, "memory.json");
    expect(after.people[mate.id].arcs).toHaveLength(0);
    expect(after.chapters).toHaveLength(0);
  });

  test("the window on a companion shows retired notes to restore and says it is a companion", () => {
    const { host, mate } = seeded();
    edit(host, { note: "m1", op: "retire" });
    const v = call(host, "POST", "/voice/w1/recap", { person: mate.id, view: true });
    expect(v.json.mate).toBe(true);
    expect(v.json.notes.find((n: any) => n.id === "m1")).toMatchObject({ gone: true });
  });
});

describe("how much is kept", () => {
  test("tune.keep: everything by default, times 1, 2 or 4 when set", () => {
    expect(V.cleanTune({}).keep).toBe(0);
    expect(V.cleanTune({ keep: 2 }).keep).toBe(2);
    expect(V.cleanTune({ keep: 3 }).keep).toBe(0);
    // a direct call (no route) keeps the usual caps
    expect(M.capOf(24)).toBe(24);
  });

  test("a pinned note is never capped", () => {
    const m: any = M.emptyMemory();
    m.notes.push(note("m0", 0, "f1", ["f1"], "Sworn siblings.", { pinned: true }));
    for (let i = 1; i <= M.MAX.person + 5; i++) m.notes.push(note(`m${i}`, i, "f1", ["f1"], `Note ${i}`));
    M.capNotes(m);
    expect(m.notes.find((n: any) => n.id === "m0")).toBeTruthy();
    expect(m.notes.filter((n: any) => !n.pinned)).toHaveLength(M.MAX.person);
  });

  test("a week's notes are not cut by default, and are cut at the chosen size", () => {
    const run = (keep?: number) => {
      const host = world(1);
      if (keep !== undefined) host.files.set("models.json", JSON.stringify({ tune: { keep } }));
      const st = read(host, "state.json");
      const head = st.people.find((p: any) => p.role === "head");
      const mem: any = M.emptyMemory();
      for (let i = 1; i <= M.MAX.person; i++) mem.notes.push(note(`m${i}`, i, head.id, [head.id], `Old note ${i}`));
      mem.n = M.MAX.person;
      write(host, "memory.json", mem);
      call(host, "POST", "/voice/w1/talk", { person: head.id, text: "Any news?" }, () => ({ text: JSON.stringify({ reply: "The river rose.", options: [] }), model: "f" }));
      const s2 = read(host, "state.json");
      s2.clock.t = M.weekOf(s2.clock.t) * 7 * 1440 + 10;
      write(host, "state.json", s2);
      const adds = Array.from({ length: 6 }, (_, i) => ({ op: "add", text: `The head said a new thing number ${i}.`, about: head.id, knownBy: [head.id], kind: "event", weight: "everyday" }));
      call(host, "POST", "/memory/w1/sync", {}, () => ({ text: JSON.stringify({ chapter: { label: "W", text: "The party talked with the head about the river." }, notes: adds }), model: "f" }));
      return read(host, "memory.json").notes.filter((n: any) => M.keeperOf(n) === head.id && !n.gone).length;
    };
    expect(run()).toBe(M.MAX.person + 6);
    expect(run(1)).toBe(M.MAX.person);
    expect(run(2)).toBe(M.MAX.person + 6);
  });
});
