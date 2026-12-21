// The prompts of a band encounter and of a talk with a side's voice carry what code knows of the past
// (how often the party met the band, the last deed) and the stance word, so the model invents no earlier meeting.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import { play } from "../scripts/headless";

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
const json = (o: any) => ({ text: "```json\n" + JSON.stringify(o) + "\n```", model: "fake" });
const world = () => {
  const host = fakeHost();
  const r = call(host, "POST", "/land/saves", { seed: "meet", lang: "en" });
  return { host, state: r.json.state as any };
};
const save = (host: any, st: any) => host.files.set("saves/w1/state.json", JSON.stringify(st));
const promptOf = (host: any) => host.asked.at(-1).messages[1].content as string;

describe("meetFact", () => {
  const base = (met: number, extra: any = {}) => ({ band: { met }, clock: { t: 10 * 1440 }, log: [], pause: { kind: "band", t: 1 }, ...extra });
  test("the first band encounter says nobody has met", () => {
    expect(V.meetFact(base(1))).toContain("never met this band before");
    expect(V.meetFact(base(0))).toContain("never met this band before");
  });
  test("a later one counts the meetings before it, and the open encounter is not one of them", () => {
    expect(V.meetFact(base(2))).toContain("met this band once before");
    expect(V.meetFact(base(4))).toContain("met this band 3 times before");
  });
  test("outside an encounter every counted meeting is a past one", () => {
    expect(V.meetFact(base(1, { pause: null }))).toContain("met this band once before");
  });
  test("the last deed with the band is told, with how long ago", () => {
    const log = [{ t: 2 * 1440, k: "fight", a: "band", b: "full" }, { t: 6 * 1440, k: "paid", a: "band" }, { t: 9 * 1440, k: "fight", a: "beasts", b: "full" }];
    expect(V.meetFact(base(3, { log }))).toContain("the party paid them a toll, 4 days ago");
    expect(V.meetFact(base(3, { log: log.slice(0, 1) }))).toContain("the party beat them in a fight, 8 days ago");
    expect(V.meetFact(base(3, { log: [{ t: 10 * 1440, k: "fled", a: "band" }] }))).toContain("the party ran from them, earlier today");
    expect(V.meetFact(base(3, { log: [{ t: 1440, k: "fight", a: "band", b: "miss" }] }))).toContain("lost a fight to them");
  });
  test("a count with no deed in the log says only the count", () => {
    expect(V.meetFact(base(3))).toBe("The party has met this band 2 times before. Mention it only if it fits.");
  });
});

describe("stanceFact", () => {
  test("a person who speaks for no side gets nothing", () => {
    expect(V.stanceFact({ standing: { f: { band: -90 } } }, null, "x")).toBe("");
  });
  test("the word is the one land gives the same number", () => {
    for (let n = -100; n <= 100; n++) expect(V.stanceFact({ standing: { f: { band: n } } }, "band", "The band's")).toContain(`stance toward the party: ${L.standingWord(n, "en")};`);
  });
  test("a world with no standing is neutral", () => {
    expect(V.stanceFact({}, "band", "The band's")).toContain("neutral");
  });
});

describe("the prompts", () => {
  test("a band encounter in a new world: never met, neutral", () => {
    const { host, state } = world();
    state.pause = { kind: "band", t: 1 };
    state.band.met = 1;
    save(host, state);
    call(host, "POST", "/voice/w1/encounter", {}, () => json({}));
    const p = promptOf(host);
    expect(p).toContain("never met this band before");
    expect(p).toContain("The band's stance toward the party: neutral");
  });
  test("later: the count, the last deed and the stance word", () => {
    const { host, state } = world();
    state.pause = { kind: "band", t: 1 };
    state.band.met = 3;
    state.standing = { v: 1, f: { band: -70 }, g: {} };
    state.log.push({ t: state.clock.t, k: "fight", a: "band", b: "full" });
    save(host, state);
    call(host, "POST", "/voice/w1/encounter", {}, () => json({}));
    const p = promptOf(host);
    expect(p).toContain("met this band 2 times before; the last time the party beat them in a fight");
    expect(p).toContain("The band's stance toward the party: hostile");
  });
  test("the talk with the band's leader carries both; a townsman's carries neither", () => {
    const { host, state } = world();
    state.pause = { kind: "band", t: 1 };
    state.band.met = 1;
    save(host, state);
    call(host, "POST", "/voice/w1/talk", { person: state.band.leader, text: "Hello", history: [] }, () => json({}));
    const leader = promptOf(host);
    expect(leader).toContain("never met this band before");
    expect(leader).toContain("Their band's stance toward the party: neutral");
    const folk = state.people.find((p: any) => p.id !== state.band.leader && p.role !== "lord" && p.role !== "guildmaster");
    call(host, "POST", "/voice/w1/talk", { person: folk.id, text: "Hello", history: [] }, () => json({}));
    const other = promptOf(host);
    expect(other).not.toContain("stance toward the party");
    expect(other).not.toContain("this band");
  });
  test("the guild master and a lord speak for their side", () => {
    const { host, state } = world();
    state.standing = { v: 1, f: { guild: 40 }, g: {} };
    const master = state.people.find((p: any) => p.role === "guildmaster");
    const lord = state.people.find((p: any) => p.role === "lord");
    state.standing.f[lord.id] = -30;
    save(host, state);
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Hello", history: [] }, () => json({}));
    expect(promptOf(host)).toContain("The guild's stance toward the party: friendly");
    call(host, "POST", "/voice/w1/talk", { person: lord.id, text: "Hello", history: [] }, () => json({}));
    expect(promptOf(host)).toContain("Their house's stance toward the party: unfriendly");
  });
});

describe("the count in the world", () => {
  test("a played world counts its band encounters, and no more", () => {
    const { st } = play("meet-bot", 40, "en", false);
    const opened = st.log.filter((e: any) => e.k === "band").length;
    // a month of camps fills the hundred lines of the log; then it forgot the oldest, and the count may be higher
    if (st.log.length < L.RULES.logMax) expect(st.band.met ?? 0).toBe(opened); // a band never met leaves the count unset
    else expect(st.band.met ?? 0).toBeGreaterThanOrEqual(opened);
  });
  test("a page's count only grows and stays bounded", () => {
    const { state, grid } = L.newWorld({ seed: "meet-snap", lang: "en" });
    state.band.met = 5;
    const raw = JSON.parse(JSON.stringify(state));
    raw.band.met = 2;
    expect(L.mergeSnapshot(state, raw, grid).band.met).toBe(5);
    raw.band.met = 8;
    expect(L.mergeSnapshot(state, raw, grid).band.met).toBe(8);
    raw.band.met = 1e12;
    expect(L.mergeSnapshot(state, raw, grid).band.met).toBe(1e6);
    delete raw.band.met;
    expect(L.mergeSnapshot(state, raw, grid).band.met).toBe(5);
  });
});
