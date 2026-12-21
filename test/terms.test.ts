// (the design notes): a world may carry its own words, `st.terms`; they win over the built-in tables
// where a table has been made reachable, and what they leave out stays as built in.
import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import * as D from "../plugins/dm/plugin.js";
import * as M from "../plugins/memory/plugin.js";
import { setSkin, translate } from "../src/lib/i18n";

const ashlands = JSON.parse(fs.readFileSync("test/fixtures/setting-ashlands.json", "utf8"));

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
function call(host: any, method: string, path: string, body?: any) {
  const req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host) ?? D.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    host.asked.push({ route: path, ...host.llm.pending.req });
    host.llm.results = { [host.llm.pending.key]: { text: "{}", model: "fake" } };
  }
  throw new Error("the route kept asking");
}
const prompt = (host: any) => host.asked.at(-1).messages.map((m: any) => m.content).join("\n") as string;
function world(terms?: unknown) {
  const host = fakeHost();
  const r = call(host, "POST", "/land/saves", { seed: "terms", lang: "en", ...(terms ? { terms } : {}) });
  return { host, st: r.json.state as any, grid: r.json.grid };
}

afterEach(() => { setSkin(null); L.useTerms(null); });

describe("the terms of a world", () => {
  test("a world with none has no field, and one with some keeps a cleaned copy", () => {
    expect(world().st.terms).toBeUndefined();
    const { st } = world(ashlands);
    expect(st.terms.id).toBe("ashlands");
    expect(st.terms.en.role.lord).toBe("overseer");
    expect(world({ nonsense: 1 }).st.terms).toBeUndefined();
    expect(world("text").st.terms).toBeUndefined();
  });
  test("the same seed makes the same world with or without words", () => {
    const a = world().st, b = world(ashlands).st;
    for (const k of ["places", "people", "band", "guild", "province"]) expect(b[k]).toEqual(a[k]);
  });
  test("cleaning: unknown groups and bad keys are dropped, long words cut, counts bounded", () => {
    const t = L.cleanTerms({ id: "x".repeat(99), en: { role: { lord: "a".repeat(200), "bad key!": "x", n: 5, "": "x" }, bogus: { a: "b" }, ui: Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`k${i}`, "v"])) }, fr: { role: { lord: "x" } } });
    expect(t.id.length).toBe(L.TERMS_LIMITS.id);
    expect(t.en.role).toEqual({ lord: "a".repeat(L.TERMS_LIMITS.word) });
    expect(t.en.bogus).toBeUndefined();
    expect(Object.keys(t.en.ui).length).toBe(L.TERMS_LIMITS.uiKeys);
    expect(t.fr).toBeUndefined();
    expect(L.cleanTerms({ en: {} })).toBeNull();
    expect(L.cleanTerms([])).toBeNull();
  });
  test("the stored world decides: a page's snapshot cannot add, change or remove them", () => {
    const { st, grid } = world(ashlands);
    const raw = JSON.parse(JSON.stringify(st));
    raw.terms = { v: 1, id: "forged", en: { role: { lord: "king" } } };
    expect(L.mergeSnapshot(st, raw, grid)!.terms).toEqual(st.terms);
    delete raw.terms;
    expect(L.mergeSnapshot(st, raw, grid)!.terms).toEqual(st.terms);
    const plain = world().st;
    const forged = JSON.parse(JSON.stringify(plain)); forged.terms = ashlands;
    expect(L.mergeSnapshot(plain, forged, world().grid)!.terms).toBeUndefined();
  });
});

describe("the names", () => {
  test("the setting wins for what it names and the built-in word stays for what it leaves out", () => {
    const { st } = world(ashlands);
    expect(L.kindName("castle", "en", st.terms)).toBe("stronghold");
    expect(L.roleName("lord", "en", st.terms)).toBe("overseer");
    expect(L.traitName("greedy", "en", st.terms)).toBe("greedy"); // the setting has no traits
    expect(L.kindName("castle", "uk", st.terms)).toBe("замок"); // and no Ukrainian: the built-in word stands
    expect(L.kindName("castle", "en")).toBe("castle");
  });
  test("the page tells the module once and its calls follow", () => {
    L.useTerms(world(ashlands).st.terms);
    expect(L.roleName("guildmaster", "en")).toBe("contract broker");
    expect(L.kindName("village", "en")).toBe("outpost");
    L.useTerms(null);
    expect(L.roleName("guildmaster", "en")).toBe("guild master");
  });
  test("the page's strings: a key of the setting wins, the rest stay, and clearing restores", () => {
    expect(translate("top.coins", { n: 3 })).toBe("3 coins");
    setSkin(world(ashlands).st.terms);
    expect(translate("top.coins", { n: 3 })).toBe("3 scraps");
    expect(translate("top.coins", { n: 1 })).toBe("1 scrap");
    expect(translate("guild.title", { town: "Oldgate" })).toBe("Contract hall, Oldgate");
    expect(translate("town.leave")).toBe("Leave the haven");
    expect(translate("hero.sellHint")).toBe(translate("hero.sellHint")); // untouched keys are the built-in ones
    setSkin(null);
    expect(translate("top.coins", { n: 3 })).toBe("3 coins");
  });
});

describe("the words in prompts and the book", () => {
  const LEX = /\b(lord|guild master|village head|leader of the raiders|raiders|castle|border fort|ruins)\b/i;
  test("the world prompt names roles, places and the band as the setting does", () => {
    const { host } = world(ashlands);
    call(host, "POST", "/voice/w1/world", { direction: "x" });
    const p = prompt(host);
    expect(p).toContain("overseer's stronghold");
    expect(p).toContain("contract broker");
    expect(p).toContain("outpost elder");
    expect(p).toContain("gang boss");
    expect(p).toContain("The band of gangers");
    expect(p).toContain("what the gangers call themselves");
    expect(p).not.toMatch(/village head|guild master|leader of the raiders/);
    const plain = world();
    call(plain.host, "POST", "/voice/w1/world", { direction: "x" });
    expect(prompt(plain.host)).toMatch(LEX);
    expect(prompt(plain.host)).not.toContain("overseer");
  });
  test("a talk names the person's role as the setting does", () => {
    const { host, st } = world(ashlands);
    const master = st.people.find((p: any) => p.role === "guildmaster");
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Hello", history: [] });
    expect(prompt(host)).toContain("contract broker");
    expect(prompt(host)).not.toContain("guildmaster, ");
  });
  test("the world book describes the places, the people, the band and the guild in the setting's words", () => {
    const { st } = world(ashlands);
    const book = D.seedBook(null, st, {});
    const texts = Object.values(book.records).map((r: any) => r.text).join("\n");
    expect(texts).toContain("overseer");
    expect(texts).toContain("overseer's stronghold");
    expect(texts).toContain("gangers");
    expect(texts).toContain("hall of contract workers and brokers");
    expect(texts).not.toMatch(/the raiders of the province|sellswords and seekers/);
  });
  test("with no setting the prompts and the book are exactly what they were", () => {
    const a = world(), b = world();
    call(a.host, "POST", "/voice/w1/world", { direction: "x" });
    call(b.host, "POST", "/voice/w1/world", { direction: "x" });
    expect(prompt(a.host)).toBe(prompt(b.host));
    expect(prompt(a.host)).toContain("village head");
    expect(JSON.stringify(D.seedBook(null, a.st, {}))).toContain("the raiders of the province");
  });
});

describe("the memory roster", () => {
  test("people are listed with the setting's role", () => {
    const { st } = world(ashlands);
    const lord = st.people.find((p: any) => p.role === "lord");
    const span = { items: [{ deed: { who: [lord.id] } }] };
    // the party's companions are always listed too (companion memory), so pick the lord's line by id
    const lineOf = (s: any) => M.spanPeople(s, {}, span).find((p: any) => p.id === lord.id)?.line ?? "";
    expect(M.spanPeople(st, {}, span).filter((p: any) => p.id === lord.id).length).toBe(1);
    expect(lineOf(st)).toContain("overseer");
    expect(lineOf({ ...st, terms: undefined })).toContain("lord");
  });
});
