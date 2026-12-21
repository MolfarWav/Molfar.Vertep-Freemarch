// The live play: the same troubles in every town, no errand from anyone for a day after one closed,
// and an errand trusted to a stranger at the third line. A townsman's trouble is now their own (written by a model, the
// catalogue of sixty standing in), never one they had, fitted to their trade and place; the gap after a job is the
// giver's alone; the talk keeps to local things.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

function town(seed = "own-trouble") {
  const w: any = L.newWorld({ seed, lang: "en" });
  const st = w.state;
  for (const p of st.places) p.found = true;
  st.guild.board = []; st.guild.nextPostDay = 1e6;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  const meet = (key: string, kind = "smith") => {
    const p = L.personById(st, (L.meetFolk(st, place.id, key, kind) as any).id);
    for (const k of ["trust", "respect", "affection"]) p.bond[k] = 20;
    return p;
  };
  return { st, grid: w.grid, place, meet };
}
const own = { title: "The cracked anvil", trouble: "My anvil split down the middle, and orders wait.", truth: "A frost crept into an old flaw in the iron." };

describe("the catalogue of troubles", () => {
  test("sixty, each with an id, both languages and a truth; place kinds and trades from the closed lists", () => {
    expect(L.FOLK_TROUBLES).toHaveLength(60);
    expect(new Set(L.FOLK_TROUBLES.map((x: any) => x.id)).size).toBe(60);
    for (const x of L.FOLK_TROUBLES as any[]) {
      expect(x.id).toMatch(/^[a-z]{2,12}$/);
      for (const f of ["t", "w", "x"]) expect(x[f].every((s: string) => s.trim().length > 1)).toBe(true);
      if (x.in) expect(["town", "village"]).toContain(x.in);
      for (const k of x.k || []) expect(L.FOLK_KINDS[k]).toBeDefined();
    }
  });
  test("a trouble fits the person's trade and place", () => {
    const { st, meet } = town();
    for (let i = 0; i < 20; i++) {
      const p = meet(`market:${i}`, i % 2 ? "child" : "innkeeper");
      const x: any = L.FOLK_TROUBLES.find((y: any) => y.id === p.folk.premise.id);
      if (x.k) expect(x.k).toContain(p.folk.kind);
      if (x.in) expect(x.in).toBe("town");
    }
  });
  test("no two townsmen of the world carry the same one while the catalogue has others", () => {
    const { st, meet } = town();
    for (let i = 0; i < 30; i++) meet(`market:${i}`, ["man", "woman", "smith"][i % 3]);
    const ids = st.folk.map((x: any) => x.folk.premise.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  test("a person never gets a trouble they had, help after help", () => {
    const { st, grid, meet } = town();
    const p = meet("market:1");
    const seen = new Set([p.folk.premise.id]);
    for (let i = 0; i < 12; i++) {
      st.clock.t += L.RULES.folk.helpEvery + 1440;
      st.helpAt = null;
      expect(L.offerHelp(st, p.id).ok).toBe(true);
      L.resolve(st, grid, "accept", { frame: st.pause.frame, size: "trifle" });
      L.settleQuest(st, grid, { coins: 0, hp: 0, xp: 0, minutes: 30, records: ["helped"] }, {});
      expect(seen.has(p.folk.premise.id)).toBe(false);
      seen.add(p.folk.premise.id);
    }
    expect(p.folk.had.map((h: any) => h.id)).toEqual([...seen].slice(0, -1));
  });
});

describe("a townsman's own trouble", () => {
  test("is due while theirs is the catalogue's, takes its place, and is asked for once per trouble", () => {
    const { st, meet } = town();
    const p = meet("market:1");
    expect(L.troubleDue(st, p.id)).toBe(true);
    expect(L.setFolkTrouble(st, p.id, own).ok).toBe(true);
    expect(p.folk.premise).toEqual({ id: L.OWN_TROUBLE, ...own });
    expect(L.troubleDue(st, p.id)).toBe(false);
    const q = meet("market:2");
    expect(L.setFolkTrouble(st, q.id, null).ok).toBe(false);
    expect(L.troubleDue(st, q.id)).toBe(false);
    expect(q.folk.premise.id).not.toBe(L.OWN_TROUBLE);
  });
  test("is refused when it is one they had or a neighbour's, and the catalogue's stays", () => {
    const { st, meet } = town();
    const a = meet("market:1"), b = meet("market:2");
    expect(L.setFolkTrouble(st, a.id, own).ok).toBe(true);
    const was = b.folk.premise.id;
    expect((L.setFolkTrouble(st, b.id, { ...own, title: "the CRACKED anvil " }) as any).error).toBe("taken");
    expect(b.folk.premise.id).toBe(was);
    const c = meet("market:3");
    c.folk.had = [{ id: "own", title: "Old sorrow" }];
    expect((L.setFolkTrouble(st, c.id, { ...own, title: "Old sorrow" }) as any).error).toBe("taken");
  });
  test("goes into the help quest and the talk, survives a save, and joins what they had when it is over", () => {
    const { st, grid, meet } = town();
    const p = meet("market:1");
    L.setFolkTrouble(st, p.id, own);
    const stored = L.mergeSnapshot(JSON.parse(JSON.stringify(st)), JSON.parse(JSON.stringify(st)), grid);
    const q = stored.folk.find((x: any) => x.id === p.id);
    expect(q.folk.premise).toEqual({ id: L.OWN_TROUBLE, ...own });
    expect(L.offerHelp(st, p.id).ok).toBe(true);
    expect(st.pause.premise).toEqual(p.folk.premise);
    L.resolve(st, grid, "accept", { frame: st.pause.frame, size: "trifle" });
    L.settleQuest(st, grid, { coins: 0, hp: 0, xp: 0, minutes: 30, records: ["helped"] }, {});
    expect(p.folk.had).toEqual([{ id: L.OWN_TROUBLE, title: own.title }]);
    expect(p.folk.premise.id).not.toBe(L.OWN_TROUBLE);
    expect(L.troubleDue(st, p.id)).toBe(true);
    const again = L.mergeSnapshot(JSON.parse(JSON.stringify(st)), JSON.parse(JSON.stringify(st)), grid);
    expect(again.folk.find((x: any) => x.id === p.id).folk.had).toEqual(p.folk.had);
  });
});

describe("the gap after a job is the giver's alone", () => {
  test("their neighbours may ask at once; the giver after a day", () => {
    const { st, meet } = town();
    const a = meet("market:1"), b = meet("market:2");
    const place = L.jobPlaces(st, a.id)[0];
    expect(L.takeJob(st, a.id, { title: "x", trouble: "y.", truth: "z.", task: "find", place: place.id }, false, "layered").ok).toBe(true);
    expect(L.dropJob(st).ok).toBe(true);
    expect(L.jobBlock(st, a.id)).toBe("later");
    expect(L.jobBlock(st, b.id)).toBeNull();
    st.clock.t += L.RULES.job.gap;
    expect(L.jobBlock(st, a.id)).toBeNull();
  });
});

describe("the voice: a townsman's trouble and a local talk", () => {
  function fakeHost() {
    const files = new Map<string, string>();
    files.set("talk-presets.json", JSON.stringify({ active: "classic" })); // these tests read the Classic layout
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
  function call(host: any, path: string, body: any, answer: any) {
    const req: any = { method: "POST", path, body, query: {} };
    host.llm.results = {};
    for (let pass = 0; pass < 3; pass++) {
      const out = L.handleRoute(req, host) ?? V.handleRoute(req, host);
      if (!out || !out.__llmPending) return out;
      host.asked.push(host.llm.pending.req);
      host.llm.results = { [host.llm.pending.key]: { text: JSON.stringify(answer), model: "fake" } };
    }
    throw new Error("the route kept asking");
  }
  function setup() {
    const host = fakeHost();
    const { st, grid, meet } = town("own-trouble-voice");
    const a = meet("market:1"), b = meet("market:2");
    a.folk.had = [{ id: "dog", title: "The missing dog" }];
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    host.files.set("saves/w1/grid.json", JSON.stringify(grid));
    return { host, st, a, b };
  }
  test("the trouble prompt is local and names what they had and what neighbours carry; the answer is checked", () => {
    const { host, a, b } = setup();
    const out = call(host, "/voice/w1/trouble", { person: a.id }, { ...own, extra: "x" });
    expect(out.json.trouble).toEqual(own);
    const p = host.asked.at(-1).messages[1].content;
    expect(p).toContain("The missing dog");
    expect(p).toContain(b.folk.premise.title);
    expect(p).toContain("no far places");
    expect(p).toContain("quarries");
    expect(call(host, "/voice/w1/trouble", { person: a.id }, { title: "x" }).json.plain).toBe(true);
    expect(V.cleanTrouble({ title: "", trouble: "a.", truth: "b." })).toBeNull();
  });
  test("a talk keeps to local things, and the giver of a closed errand says there is no new one yet", () => {
    const { host, st, a } = setup();
    st.jobFrom = a.id;
    st.jobAt = st.clock.t;
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    call(host, "/voice/w1/talk", { person: a.id, text: "Any work?" }, { reply: "Not yet.", options: ["a", "b", "c"], tone: "none", land: "flat" });
    const p = host.asked.at(-1).messages[1].content;
    expect(p).toContain("Keep the talk to");
    expect(p).toContain("no new errand for them yet");
  });
  test("the errand comes from the giver's own life, not a far adventure", () => {
    const { host, st, a } = setup();
    const places = L.jobPlaces(st, a.id).map((x: any) => x.id);
    call(host, "/voice/w1/talk", { person: a.id, text: "Any work?", seek: true, job: { places } }, { reply: "Well.", options: ["a", "b", "c"], tone: "none", land: "flat", job: null });
    const p = host.asked.at(-1).messages[1].content;
    expect(p).toContain("your own trade, household or kin");
    expect(p).toContain("no farther");
  });
});
