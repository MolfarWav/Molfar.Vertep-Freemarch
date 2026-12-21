import { describe, expect, test } from "bun:test";
import * as B from "../plugins/build/plugin.js";
import * as R from "../plugins/realm/plugin.js";

// A stand-in for the engine's host: files in memory, model calls answered between passes.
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
// Runs a route the way the engine does: again from scratch after each model call, with the stash.
function call(host: any, method: string, path: string, body?: any, answer?: (req: any) => any) {
  let req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const before = host.files.size;
    const out = B.handleRoute(req, host) ?? R.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    expect(host.files.size).toBe(before); // pass A writes nothing
    const p = host.llm.pending;
    host.asked.push(p.req);
    host.llm.results = { [p.key]: answer ? answer(p.req) : { text: "", model: "error", error: "no model" } };
    req = { ...req, stash: out.stash };
  }
  throw new Error("too many passes");
}
const ANSWERS: Record<string, any> = {
  premise: { world: "Пограниччя", premise: "Край між Вільним містом і старою шляхтою.", kind: "наймана рота", period: "week", titles: ["Капітан", "Кондотьєр", "Владарка міста", "Княгиня", "Королева"], res: { wealth: "Скриня", supply: "Харчі", force: "Клинки", sway: "Слава" }, ruler: { name: "Орина Вересай", origin: "Донька страченого сотника.", nemesis: "Воєвода Крижевський.", secret: "Грамота роти підроблена.", skills: { force: 1, wealth: 1, sway: 3, intrigue: 1, lore: 0 } } },
  fronts: { fronts: [{ name: "Ладомир", goal: "Тримати шлях", wants: "Варту на мості", threat: false, stance: 3, power: 1 }, { name: "Крижевські", goal: "Повернути міст", wants: "Щоб ви пішли", threat: false, stance: -4, power: 2 }, { name: "Степові ватаги", goal: "Зимовий набіг", threat: true, power: 9 }] },
  court: { people: [{ name: "Давид Лях", role: "хорунжий", domain: "force", seat: "Хорунжий", skill: 3, loyalty: -1, drive: 3, note: "Хоче власну роту." }, { name: "Тиміш Грек", role: "скарбник", domain: "wealth", seat: "Скарбник", skill: 2, loyalty: 3, drive: 1 }, { name: "Мокрина Сова", role: "вивідниця", domain: "intrigue", seat: "Вивідниця", skill: 3, loyalty: 5, drive: 2 }] },
  seeds: { seeds: [{ kind: "offer", text: "Ладомир пропонує стерегти міст." }, { kind: "nonsense", text: "x" }, { kind: "secret", text: "Хтось бачив грамоту." }] },
  book: { overview: "Край лежить між рікою і степом. Тут пам'ятають три війни. Сіль дорожча за срібло.", entries: [{ title: "Кам'яний міст", keys: ["міст"], text: "Єдина переправа на три дні шляху." }] },
};
const stepOf = (req: any) => B.STEPS.find((s) => req.messages[1].content.includes({ premise: "Write the premise", fronts: "powers of this world", court: "four people", seeds: "story seeds", book: "Write the lore" }[s] as string)) as string;
const good = (req: any) => ({ text: `Here you go:\n\`\`\`json\n${JSON.stringify(ANSWERS[stepOf(req)])}\n\`\`\``, model: "fake" });

describe("the sandbox can run the build plugin", () => {
  test("no imports, no Unicode property escapes", async () => {
    const src = await Bun.file(new URL("../plugins/build/plugin.js", import.meta.url)).text();
    expect(src).not.toMatch(/^\s*import\s/m);
    expect(src).not.toMatch(/\\p\{/);
  });
});

describe("building a world", () => {
  test("a direction is required; a questionnaire becomes one", () => {
    const h = fakeHost();
    expect(call(h, "POST", "/build/drafts", { direction: "x" }).status).toBe(400);
    const d = call(h, "POST", "/build/drafts", { answers: { genre: "пограниччя XVII століття", who: "капітанка найманців", magic: "немає" }, tone: "merciless", lang: "Ukrainian" });
    expect(d.status).toBe(201);
    expect(d.json.direction).toContain("Who the player is: капітанка найманців.");
    expect(d.json.tone).toBe("merciless");
    expect(d.json.next).toBe("premise");
  });
  test("five steps, one model call each, each seeing what came before; the answer may be wrapped in prose", () => {
    const h = fakeHost();
    const id = call(h, "POST", "/build/drafts", { direction: "Капітанка найманої роти на пограниччі, без магії.", lang: "Ukrainian" }).json.id;
    let v: any;
    for (const s of B.STEPS) {
      v = call(h, "POST", `/build/drafts/${id}/step`, {}, good);
      expect(v.status).toBe(200);
      expect(v.json.steps.find((x: any) => x.id === s).state).toBe("done");
    }
    expect(h.asked.length).toBe(5);
    expect(h.asked[0].messages[0].content).toContain("in Ukrainian");
    expect(h.asked[2].messages[1].content).toContain("Крижевські");
    expect(v.json.next).toBeNull();
    expect(v.json.spec.fronts[2].power).toBe(3); // 9 clamped
    expect(v.json.spec.seeds.map((x: any) => x.kind)).toEqual(["offer", "secret"]);
    expect(v.json.spec.offices.map((o: any) => [o.domain, o.holder])).toEqual([["force", "p1"], ["wealth", "p2"], ["intrigue", "p3"]]);
    const book = JSON.parse(h.files.get(`drafts/${id}.json`) as string).book;
    expect(book.entries[0]).toMatchObject({ uid: 1, status: "constant", enabled: true });
    expect(book.entries.map((e: any) => e.title)).toEqual(["Пограниччя", "Ладомир", "Крижевські", "Степові ватаги", "Давид Лях", "Тиміш Грек", "Мокрина Сова", "Кам'яний міст"]);
    expect(v.json.doc.chunks).toBeGreaterThan(8);
  });
  test("a model that fails changes nothing; the step can then be filled plainly, and the next can use a model again", () => {
    const h = fakeHost();
    const id = call(h, "POST", "/build/drafts", { direction: "A mercenary captain on a border, no magic." }).json.id;
    const fail = call(h, "POST", `/build/drafts/${id}/step`, {});
    expect(fail.status).toBe(502);
    expect(fail.json.failed).toMatchObject({ step: "premise", reason: "model" });
    expect(fail.json.next).toBe("premise");
    const junk = call(h, "POST", `/build/drafts/${id}/step`, {}, () => ({ text: "Sure! Here is a world: it is big.", model: "fake" }));
    expect(junk.json.failed.reason).toBe("not-json");
    const thin = call(h, "POST", `/build/drafts/${id}/step`, {}, () => ({ text: '{"world": "X"}', model: "fake" }));
    expect(thin.json.failed.reason).toBe("unusable");
    const plain = call(h, "POST", `/build/drafts/${id}/step`, { plain: true });
    expect(plain.json.steps[0].state).toBe("plain");
    expect(plain.json.spec.premise).toBe("A mercenary captain on a border, no magic.");
    expect(plain.json.failed).toBeNull();
    expect(call(h, "POST", `/build/drafts/${id}/step`, {}, good).json.steps[1].state).toBe("done");
  });
  test("with no model at all a whole world can still be made and played", () => {
    const h = fakeHost();
    const id = call(h, "POST", "/build/drafts", { direction: "A ship's captain in a drowned world." }).json.id;
    for (const _ of B.STEPS) call(h, "POST", `/build/drafts/${id}/step`, { plain: true });
    const save = call(h, "POST", "/realm/saves", { draft: id });
    expect(save.status).toBe(201);
    expect(save.json.world.premise).toBe("A ship's captain in a drowned world.");
    expect(call(h, "POST", `/realm/saves/${save.json.id}/dawn`).json.matters.length).toBeGreaterThan(1);
  });
  test("trimming removes, and refuses to leave a world nobody can talk to", () => {
    const h = fakeHost();
    const id = call(h, "POST", "/build/drafts", { direction: "Капітанка найманої роти на пограниччі." }).json.id;
    for (const _ of B.STEPS) call(h, "POST", `/build/drafts/${id}/step`, {}, good);
    expect(call(h, "POST", `/build/drafts/${id}/trim`, { drop: { fronts: [0, 1] } }).status).toBe(409);
    const v = call(h, "POST", `/build/drafts/${id}/trim`, { drop: { fronts: [1], people: [0] } });
    expect(v.json.spec.fronts.map((f: any) => f.name)).toEqual(["Ладомир", "Степові ватаги"]);
    expect(v.json.spec.offices.map((o: any) => [o.domain, o.holder])).toEqual([["wealth", "p1"], ["intrigue", "p2"]]);
    expect(v.json.book.entries).toBe(6);
  });
});

describe("a reign through its routes", () => {
  function started() {
    const h = fakeHost();
    const id = call(h, "POST", "/build/drafts", { direction: "Капітанка найманої роти на пограниччі.", lang: "Ukrainian" }).json.id;
    for (const _ of B.STEPS) call(h, "POST", `/build/drafts/${id}/step`, {}, good);
    return { h, draft: id, save: call(h, "POST", "/realm/saves", { draft: id }) };
  }
  test("a draft becomes a reign: the world's words are kept, its numbers are the game's", () => {
    const { h, draft, save } = started();
    const v = save.json;
    expect(v.id).toBe("r1");
    expect([v.world.name, v.ruler.name, v.titles[4], v.res.sway.name, v.ruler.secret]).toEqual(["Пограниччя", "Орина Вересай", "Королева", "Слава", "Грамота роти підроблена."]);
    expect(v.fronts.map((f: any) => [f.stance, f.power])).toEqual([[3, 1], [-4, 2], [null, 3]]);
    expect(v.people[0]).toMatchObject({ name: "Давид Лях", role: "хорунжий", loyalty: -1, drive: 3 });
    expect(v.res.wealth.val).toBe(60);
    expect(h.files.has(`drafts/${draft}.json`)).toBe(false);
    expect(JSON.parse(h.files.get("saves/r1/book.json") as string).id).toBe("freemarch-r1");
    expect(JSON.parse(h.files.get("saves/r1/world.json") as string).chunks[0].text).toContain("Пограниччя");
    expect(call(h, "GET", "/realm/saves").json.saves[0]).toMatchObject({ id: "r1", name: "Пограниччя", ruler: "Орина Вересай", title: "Капітан", turn: 0 });
  });
  test("an unfinished draft cannot start a reign", () => {
    const h = fakeHost();
    const id = call(h, "POST", "/build/drafts", { direction: "A ship's captain in a drowned world." }).json.id;
    call(h, "POST", `/build/drafts/${id}/step`, { plain: true });
    expect(call(h, "POST", "/realm/saves", { draft: id }).status).toBe(409);
  });
  test("dawn opens a turn once; the view carries odds and what can be paid; dusk closes it and keeps a record", () => {
    const { h } = started();
    const a = call(h, "POST", "/realm/saves/r1/dawn").json;
    const b = call(h, "POST", "/realm/saves/r1/dawn").json;
    expect(b.turn).toBe(1);
    expect(b.matters).toEqual(a.matters);
    const checked = a.matters.flatMap((m: any) => m.options).find((o: any) => o.check);
    const odds = Object.values(checked.odds)[0] as any;
    expect(odds.miss + odds.nobut + odds.yesbut + odds.full).toBeCloseTo(1, 9);
    const orders = Object.fromEntries(a.matters.map((m: any) => [m.id, { opt: m.options.find((o: any) => o.canPay).id, mode: "nonsense" }]));
    const d = call(h, "POST", "/realm/saves/r1/dusk", { orders }).json;
    expect(d.phase).toBe("dawn");
    expect(d.record.results.length).toBe(a.matters.length);
    expect(d.record.matters.length).toBe(a.matters.length);
    expect(JSON.parse(h.files.get("saves/r1/turns/1-1.json") as string).turn).toBe(1);
    expect(call(h, "POST", "/realm/saves/r1/dusk", { orders }).status).toBe(409);
  });
  test("after a fall nothing moves until someone loyal goes on", () => {
    const { h } = started();
    call(h, "POST", "/realm/saves/r1/dawn");
    const st = JSON.parse(h.files.get("saves/r1/realm.json") as string);
    st.res.sway.val = 0;
    h.files.set("saves/r1/realm.json", JSON.stringify(st));
    const d = call(h, "POST", "/realm/saves/r1/dusk", {}).json;
    expect(d.fallen.how).toBe("deposed");
    expect(d.heirs.length).toBeGreaterThan(0);
    expect(call(h, "POST", "/realm/saves/r1/dawn").status).toBe(409);
    expect(call(h, "POST", "/realm/saves/r1/succeed", { person: "nobody" }).status).toBe(400);
    const next = call(h, "POST", "/realm/saves/r1/succeed", { person: d.heirs[0] }).json;
    expect([next.fallen, next.reign]).toEqual([null, 2]);
    expect(call(h, "POST", "/realm/saves/r1/dawn").status).toBe(200);
  });
  test("ids from outside cannot reach other files", () => {
    const { h } = started();
    for (const bad of ["../x", "R1", "a/b", ""]) expect([400, 404]).toContain(call(h, "GET", `/realm/saves/${encodeURIComponent(bad)}`)?.status ?? 404);
    expect(call(h, "POST", "/realm/saves", { draft: "../../saves/r1/realm" }).status).toBe(400);
    expect(B.handleRoute({ method: "GET", path: "/realm/saves" }, h)).toBeNull();
    expect(R.handleRoute({ method: "GET", path: "/build/drafts/d1" }, h)).toBeNull();
  });
  test("deleting a reign removes its files and its row", () => {
    const { h } = started();
    expect(call(h, "DELETE", "/realm/saves/r1").status).toBe(200);
    expect([...h.files.keys()].some((k) => k.startsWith("saves/r1/"))).toBe(false);
    expect(call(h, "GET", "/realm/saves").json.saves).toEqual([]);
  });
});
