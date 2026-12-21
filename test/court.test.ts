import { describe, expect, test } from "bun:test";
import * as C from "../plugins/court/plugin.js";
import * as R from "../plugins/realm/plugin.js";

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
function call(host: any, method: string, path: string, body?: any, answer?: (user: string) => any) {
  let req: any = { method, path, body, query: {} };
  host.llm.results = {};
  for (let pass = 0; pass < 3; pass++) {
    const snap = JSON.stringify([...host.files]);
    const out = R.handleRoute(req, host) ?? C.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    expect(JSON.stringify([...host.files])).toBe(snap); // pass A writes nothing
    const p = host.llm.pending;
    host.asked.push(p.req);
    const a = answer ? answer(p.req.messages[1].content) : null;
    host.llm.results = { [p.key]: a ? { text: JSON.stringify(a), model: "fake" } : { text: "", model: "error", error: "no model" } };
    req = { ...req, stash: out.stash };
  }
  throw new Error("too many passes");
}
const state = (h: any) => JSON.parse(h.files.get("saves/r1/realm.json"));
const put = (h: any, st: any) => h.files.set("saves/r1/realm.json", JSON.stringify(st));
// A reign whose first turn has a courtier who cannot be trusted, so a scene can be played.
function reign() {
  const h = fakeHost();
  call(h, "POST", "/realm/saves", { sample: true });
  const st = state(h);
  st.people[0].loyalty = -3;
  st.world.lang = "Ukrainian";
  put(h, st);
  const v = call(h, "POST", "/realm/saves/r1/dawn").json;
  return { h, v, m: v.matters.find((x: any) => x.kind === "disloyal") };
}
// A model that words every id it was given.
const wordReport = (user: string) => {
  const ids = [...user.matchAll(/- id (m[0-9-]+): .*?Options: (.*)\.$/gm)];
  return { report: "Тиждень минув неспокійно.", matters: Object.fromEntries(ids.map((x) => [x[1], { say: `«Справа ${x[1]}».`, narr: "Він не дивиться в очі.", options: Object.fromEntries(x[2].split("; ").map((o) => [o.split(" = ")[0], `своїми словами: ${o.split(" = ")[0]}`])) }])) };
};

describe("the sandbox can run the court plugin", () => {
  test("no imports, no Unicode property escapes", async () => {
    const src = await Bun.file(new URL("../plugins/court/plugin.js", import.meta.url)).text();
    expect(src).not.toMatch(/^\s*import\s/m);
    expect(src).not.toMatch(/\\p\{/);
  });
});

describe("the report of a turn", () => {
  test("words every matter and option, names who brings each, and is written once", () => {
    const { h, v, m } = reign();
    const rep = call(h, "POST", "/court/r1/report", {}, wordReport).json;
    expect(rep.plain).toBe(false);
    expect(rep.report).toBe("Тиждень минув неспокійно.");
    for (const x of v.matters) for (const o of x.options) expect(rep.matters[x.id].options[o.id]).toBe(`своїми словами: ${o.id}`);
    expect(rep.bringers[m.id].kind).toBe("person");
    expect(rep.bringers[m.id].id).not.toBe(m.target); // not the one the matter is about
    const sys = h.asked[0].messages[0].content;
    expect(sys).toContain("in Ukrainian");
    expect(sys).toContain("never add an outcome");
    const n = h.asked.length;
    expect(call(h, "POST", "/court/r1/report", {}, wordReport).json).toEqual(rep);
    expect(h.asked.length).toBe(n);
  });
  test("with no model the turn still reads: plain words from the facts", () => {
    const { h, v, m } = reign();
    const rep = call(h, "POST", "/court/r1/report", {}).json;
    expect(rep.plain).toBe(true);
    expect(rep.failed).toBe("no model");
    expect(rep.matters[m.id].say).toContain("can no longer be trusted");
    expect(rep.matters[m.id].options.talk).toBe("Talk to them yourself");
    expect(Object.keys(rep.matters).length).toBe(v.matters.length);
    expect(call(h, "POST", "/court/r1/report", { again: true }, wordReport).json.plain).toBe(false);
  });
  test("an answer that words only some ids keeps plain words for the rest", () => {
    const { h, m } = reign();
    const rep = call(h, "POST", "/court/r1/report", {}, () => ({ report: "Коротко.", matters: { [m.id]: { say: "«Він бере чуже срібло».", options: { talk: "Викликати на розмову" } } } })).json;
    expect(rep.matters[m.id].options).toMatchObject({ talk: "Викликати на розмову", gift: "Win them with a gift" });
  });
});

describe("a scene", () => {
  test("opens with a stake in words and three approaches, each its own skill", () => {
    const { h, m } = reign();
    const sc = call(h, "POST", "/court/r1/scene", { matter: m.id, opt: "talk" }, () => ({ place: "Намет хорунжого, ніч", narr: "Він не встає.", say: "«Пізно ходиш».", approaches: { sway: "Спитати як товариш", intrigue: "Мовчати й чекати", force: "Схопити за барки" } })).json;
    expect(sc.approaches).toEqual([{ domain: "sway", label: "Спитати як товариш" }, { domain: "intrigue", label: "Мовчати й чекати" }, { domain: "force", label: "Схопити за барки" }]);
    expect(sc.with).toEqual({ kind: "person", id: m.target });
    expect(sc.stake.full).toContain("loyalty of");
    expect(sc.lines.map((l: any) => l.by)).toEqual(["n", "them"]);
    expect(h.asked[0].messages[1].content).toContain("Do not decide how it ends");
    expect(call(h, "POST", "/court/r1/scene", { matter: m.id, opt: "gift" }).status).toBe(400); // not a scene option
  });
  test("talk colours the scene but settles nothing, and has an end", () => {
    const { h, m } = reign();
    call(h, "POST", "/court/r1/scene", { matter: m.id, opt: "talk" }, () => ({ narr: "Він не встає.", say: "«Пізно ходиш»." }));
    const before = JSON.stringify(state(h));
    let sc: any;
    for (let i = 0; i < 4; i++) sc = call(h, "POST", `/court/r1/scene/${m.id}/talk`, { text: "Скажи сам." }, () => ({ say: "«Нема чого казати»." }));
    expect(sc.status).toBe(200);
    expect(sc.json.lines.filter((l: any) => l.by === "me").length).toBe(4);
    expect(JSON.stringify(state(h))).toBe(before);
    expect(h.asked[1].messages[1].content).toContain("NOT settled yet");
    expect(call(h, "POST", `/court/r1/scene/${m.id}/talk`, { text: "Ще раз." }).status).toBe(409);
  });
  test("the rules roll, then the ending is worded to the roll; closing before the roll is refused", () => {
    const { h, m } = reign();
    call(h, "POST", "/court/r1/scene", { matter: m.id, opt: "talk" }, () => ({ narr: "Він не встає." }));
    expect(call(h, "POST", `/court/r1/scene/${m.id}/close`, {}).status).toBe(409);
    expect(call(h, "POST", "/realm/saves/r1/act", { matter: m.id, opt: "talk", mode: "office" }).status).toBe(400);
    const act = call(h, "POST", "/realm/saves/r1/act", { matter: m.id, opt: "talk", mode: "scene", domain: "intrigue" }).json;
    expect(act.result.check).toBe("intrigue");
    expect(act.result.mod).toBe(R.modFor(state(h), "intrigue", "scene") - 1); // not the option's own skill: one harder
    expect(act.matters.some((x: any) => x.id === m.id)).toBe(false);
    expect(call(h, "POST", "/realm/saves/r1/act", { matter: m.id, opt: "talk", mode: "scene" }).status).toBe(404); // no second roll
    const sc = call(h, "POST", `/court/r1/scene/${m.id}/close`, {}, () => ({ me: "Кладу гаманець на стіл.", say: "«Воєвода платить».", after: "Він іде." })).json;
    expect(sc.state).toBe("closed");
    expect(sc.result.band).toBe(act.result.band);
    expect(sc.result.dice).toEqual(act.result.dice);
    const ask = h.asked[h.asked.length - 1].messages[1].content;
    expect(ask).toContain("The dice are cast. The result is");
    expect(ask).toContain("shows exactly this result");
    expect(call(h, "POST", `/court/r1/scene/${m.id}/talk`, { text: "А ще?" }).status).toBe(409);
  });
  test("a scene with no model at all still opens and closes in plain words", () => {
    const { h, m } = reign();
    const open = call(h, "POST", "/court/r1/scene", { matter: m.id, opt: "talk" }).json;
    expect(open.plain).toBe(true);
    expect(open.approaches[0].label).toBe("Speak to them openly");
    call(h, "POST", "/realm/saves/r1/act", { matter: m.id, opt: "talk", mode: "scene" });
    const end = call(h, "POST", `/court/r1/scene/${m.id}/close`, {}).json;
    expect(end.lines[end.lines.length - 1].text).toMatch(/^It ends in /);
  });
  test("a deed in person uses up one of the turn's two", () => {
    const h = fakeHost();
    call(h, "POST", "/realm/saves", { sample: true });
    const v = call(h, "POST", "/realm/saves/r1/dawn").json;
    const st = state(h);
    const deed = (id: string) => ({ id, kind: "claim", target: null, target2: null, source: "deck", options: [{ id: "seize", cost: {}, check: "force", hard: 0, modes: ["office", "deed"], win: [], part: [], lose: [] }], fallback: [] });
    st.matters = [deed("a"), deed("b"), deed("c")];
    put(h, st);
    expect(v.deedsLeft).toBe(2);
    expect(call(h, "POST", "/realm/saves/r1/act", { matter: "a", opt: "seize", mode: "deed" }).json.deedsLeft).toBe(1);
    expect(call(h, "POST", "/realm/saves/r1/act", { matter: "b", opt: "seize", mode: "deed" }).json.deedsLeft).toBe(0);
    expect(call(h, "POST", "/realm/saves/r1/act", { matter: "c", opt: "seize", mode: "deed" }).status).toBe(409);
  });
});

describe("the chronicle of a turn", () => {
  function played(answer?: (u: string) => any) {
    const { h, v, m } = reign();
    call(h, "POST", "/court/r1/report", {}, wordReport);
    call(h, "POST", "/court/r1/scene", { matter: m.id, opt: "talk" });
    call(h, "POST", "/realm/saves/r1/act", { matter: m.id, opt: "talk", mode: "scene" });
    call(h, "POST", `/court/r1/scene/${m.id}/close`, {});
    expect(call(h, "POST", "/court/r1/chronicle", {}).status).toBe(409); // not over yet
    const orders = Object.fromEntries(v.matters.filter((x: any) => x.id !== m.id).map((x: any) => [x.id, { opt: x.options.find((o: any) => o.canPay).id, mode: "office" }]));
    const d = call(h, "POST", "/realm/saves/r1/dusk", { orders }).json;
    h.asked.length = 0;
    return { h, v, m, d, chron: call(h, "POST", "/court/r1/chronicle", {}, answer) };
  }
  test("the record keeps the scene's matter with the rest; the model is given outcomes and what changed, in the player's own labels", () => {
    const { h, v, m, d, chron } = played((u) => ({ title: "Тиждень чужого срібла", chronicle: "Так минув тиждень.", outcomes: Object.fromEntries([...u.matchAll(/- id (m[0-9-]+):/g)].map((x) => [x[1], `Розв'язка ${x[1]}.`])), rumours: ["«Капітанша знає».", "«Сіль дорожчає».", "«Буде сніг»."], diary: "Знову закрив книгу з діркою." }));
    expect(d.record.results.length).toBe(v.matters.length);
    expect(d.record.results[0]).toMatchObject({ matter: m.id, mode: "scene" });
    expect(d.record.matters.map((x: any) => x.id).sort()).toEqual(v.matters.map((x: any) => x.id).sort());
    const ask = h.asked[0].messages[1].content;
    expect(ask).toContain("and nothing else happened");
    expect(ask).toContain("своїми словами: talk (face to face)");
    expect(ask).toMatch(/Outcome: (a full success|a success, but at a cost|nothing gained, nothing lost|a failure)\./);
    const c = chron.json;
    expect([c.plain, c.title, c.rumours.length, c.diary]).toEqual([false, "Тиждень чужого срібла", 3, "Знову закрив книгу з діркою."]);
    expect(Object.keys(c.outcomes).sort()).toEqual(v.matters.map((x: any) => x.id).sort());
    expect(state(h).people.some((p: any) => p.id === c.diarist)).toBe(true);
    expect(call(h, "GET", "/court/r1/prose").json.chronicle.title).toBe("Тиждень чужого срібла");
  });
  test("with no model the chronicle is the facts themselves", () => {
    const { v, chron } = played();
    const c = chron.json;
    expect(c.plain).toBe(true);
    expect(Object.keys(c.outcomes).length).toBe(v.matters.length);
    for (const line of Object.values(c.outcomes) as string[]) expect(line).toContain("The ruler's answer:");
  });
  test("a turn that ends the reign asks for an epitaph and names the fall", () => {
    const { h, v } = reign();
    const st = state(h);
    st.res.sway.val = 0;
    st.people[0].loyalty = 5; // nobody turns on the ruler first: the fall is the lost standing
    put(h, st);
    call(h, "POST", "/realm/saves/r1/dusk", { orders: {} });
    const c = call(h, "POST", "/court/r1/chronicle", {}, () => ({ title: "Кінець", chronicle: "Її вигнали.", outcomes: {}, rumours: [], epitaph: "Вона платила зі свого, і цього не вистачило." }));
    expect(h.asked[h.asked.length - 1].messages[1].content).toContain("THE REIGN ENDED THIS TURN: The ruler lost all standing");
    expect(c.json.epitaph).toBe("Вона платила зі свого, і цього не вистачило.");
    expect(Object.keys(c.json.outcomes).length).toBe(v.matters.length); // plain words where the model gave none
  });
});

describe("facts in words", () => {
  test("effects use the world's own names", () => {
    const st: any = R.newGame("w");
    st.res.wealth.name = "Скриня";
    expect(C.effectWords(st, ["res", "wealth", -40])).toBe("Скриня -40");
    expect(C.effectWords(st, ["loy", st.people[0].id, 2])).toBe(`loyalty of ${st.people[0].name} +2`);
    expect(C.effectWords(st, ["clock", st.fronts[1].id, -2])).toBe(`${st.fronts[1].name}: its plan set back`);
    expect(C.effectWords(st, ["loy", "gone", 2])).toBe("");
  });
  test("a scene offers the option's own skill first and never repeats one", () => {
    expect(C.approachesOf({ check: "intrigue" })).toEqual(["intrigue", "sway", "force"]);
    expect(C.approachesOf({ check: "sway" })).toEqual(["sway", "intrigue", "force"]);
  });
});
