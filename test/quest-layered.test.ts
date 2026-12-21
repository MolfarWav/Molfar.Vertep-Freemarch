// Quests designed by a model in layers: code checks the design against closed lists, sets every number from
// the size's limits, links the layers (a conditional layer only on the routes that set its flag) and proves every route
// with the same check as any quest. Voice asks for the design with the giver's persona first and narrates one step at
// a time from what code decided.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as Q from "../plugins/quest/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const opt = (label: string, approach: string, stake: string, more: any = {}) => ({ label, approach, stake, gives: null, risks: null, needs: null, ...more });
const design = (): any => ({
  title: "Ковальський молот",
  premise: "Хтось украв молот Гната.",
  layers: [
    { scene: "Гнат показує порожнє місце на ковадлі.", options: [opt("Оглянути кузню", "scouting", "time", { gives: "clue", risks: "noticed" }), opt("Розпитати підмайстра", "oratory", "giver_trust", { gives: "truth" }), opt("Відмовитися", "none", "time", { refuse: true })] },
    { scene: "Сліди ведуть до млина.", only_if: "clue", options: [opt("Піти слідом", "survival", "wound", { gives: "inside" }), opt("Чекати на мірошника", "none", "time", { gives: "wary" })] },
    { scene: "Без слідів лишаються чутки.", otherwise: true, options: [opt("Слухати в корчмі", "none", "coins", { gives: "lead" }), opt("Обійти двори", "none", "time", { gives: "heard" })] },
    { scene: "Мірошник нервує.", options: [opt("Натиснути", "intimidation", "standing", { gives: "deal", risks: "suspected" }), opt("Підкупити", "none", "coins", { gives: "deal" }), opt("Прокрастися в комору", "stealth", "item_gained", { needs: "lead" })] },
  ],
  final: { scene: "Молот у мішку з борошном.", options: [{ label: "Вирвати мішок", approach: "evasion", kind: "risk" }, { label: "Домовитися частково", kind: "safe" }, { label: "Продати молот собі", kind: "dark" }] },
  endings: { win: "Молот повернувся до Гната.", part: "Молот є, але щербатий.", fail: "Молот зник." },
});
// a checked quest carries its language; the check takes the quest as code built it
const recheck = (q: any, m: any, e: any) => {
  const { lang, ...rest } = q;
  return Q.checkQuest(rest, m, e);
};
const entry = (n = 1, more: any = {}) => ({ seed: `s${n}`, id: `q${n}`, lang: "uk", purse: 200, reserve: 20, hp: 20, hpMax: 20, M: 100, xpRef: 40, giver: "p1", bag: 2, skills: { scouting: 2 }, ...more });
// a design of `n` plain layers
const plainDesign = (n: number) => ({ ...design(), layers: Array.from({ length: n }, (_, i) => ({ scene: `Шар ${i + 1}.`, options: [opt("Піти", "none", "time"), opt("Шукати", "scouting", "wound", { gives: "clue" })] })) });

describe("a design makes a checked quest", () => {
  test("the sample design is a trifle: a fork on the flag, a refusal, three kinds of final choice", () => {
    const r: any = Q.layeredQuest(design(), entry(), { size: "trifle", key: "k" });
    expect(r.errors).toBeUndefined();
    expect(recheck(r.quest, r.manifest, entry()).ok).toBe(true);
    const n0 = r.quest.scenes.find((s: any) => s.id === "n0");
    const look = n0.choices.find((c: any) => c.label === "Оглянути кузню");
    // the clue comes on a yes-but or a full success: those routes go to the layer that needs it, the others to its otherwise
    expect(look.next).toEqual({ miss: "n1b", nobut: "n1b", yesbut: "n1a", full: "n1a" });
    expect(n0.choices.find((c: any) => c.label === "Відмовитися").next).toEqual({ done: "refused" });
    expect(r.quest.endings.map((x: any) => x.id).sort()).toEqual(["dark", "fail", "part", "refused", "win"]);
    expect(r.quest.endings.find((x: any) => x.id === "win").text).toBe("Молот повернувся до Гната.");
    // the decisive roll reads every flag the quest can set
    const fin = Object.values(r.manifest.actions).find((a: any) => a.kind === "risk0") as any;
    expect(fin.bonus).toMatchObject({ clue: 1, truth: 1, deal: 1, inside: 1, noticed: -1, suspected: -1 });
  });
  test("the same design, entry and key give the same quest", () => {
    expect(JSON.stringify(Q.layeredQuest(design(), entry(), { size: "trifle", key: "k" }))).toBe(JSON.stringify(Q.layeredQuest(design(), entry(), { size: "trifle", key: "k" })));
  });
  test("too many layers are cut, conditional ones first; too few for the size give no quest", () => {
    const many: any = Q.layeredQuest(plainDesign(12), entry(), { size: "trifle" });
    expect(many.errors).toBeUndefined();
    expect(many.quest.scenes.length).toBe(5); // four layers and the final one: the trifle's most
    const few: any = Q.layeredQuest(plainDesign(2), entry(), { size: "adventure" });
    expect(few.errors[0]).toContain("shortest route");
    const fits: any = Q.layeredQuest(plainDesign(6), entry(), { size: "adventure" });
    expect(fits.errors).toBeUndefined();
  });
  test("words outside the lists are dropped or made plain; an unusable design is null", () => {
    const d = design();
    d.layers[0].options[0].stake = "a dragon";
    d.layers[0].options[0].approach = "swordplay";
    d.layers[0].options.push(opt("", "none", "time"));
    d.layers.push({ scene: "Один вихід.", options: [opt("Лише це", "none", "time")] });
    d.final.options = [{ label: "Спробувати", kind: "safe" }, { label: "Відступити", kind: "safe" }];
    const c: any = Q.cleanDesign(d);
    expect(c.layers[0].options[0]).toMatchObject({ stake: "time", approach: null });
    expect(c.layers[0].options.length).toBe(3);
    expect(c.layers.length).toBe(4); // the one-option layer is gone
    expect(c.final.options[0].kind).toBe("risk"); // a final layer always has the decisive roll
    for (const bad of [null, "nope", { layers: [] }, { layers: "x", final: {} }, { ...design(), final: { options: [{ label: "Лише одна", kind: "risk" }] } }]) expect(Q.layeredQuest(bad, entry()).errors).toBeTruthy();
  });
  test("a condition on a flag the layer before cannot set is dropped, and its layer is a main one", () => {
    const d = design();
    d.layers[1].only_if = "ally";
    const c: any = Q.layeredQuest(d, entry(), { size: "adventure", key: "k" });
    if (!c.errors) expect(c.quest.scenes.some((s: any) => /n1[ab]/.test(s.id))).toBe(false);
  });
  test("no amount passes the size's limits, on 300 random designs and entries; every one is a quest or a reason", () => {
    const pickOf = (r: () => number, list: any[]) => list[Math.floor(r() * list.length)];
    let made = 0;
    for (let n = 0; n < 300; n++) {
      const r = Q.rng("fuzz", n);
      const any = () => pickOf(r, [...Q.GIVES, ...Q.RISKS, null]);
      const layers = Array.from({ length: 2 + Math.floor(r() * 10) }, (_, i) => ({
        scene: `Шар ${i}`,
        ...(r() < 0.25 ? { only_if: any() } : {}), ...(r() < 0.2 ? { otherwise: true } : {}),
        options: Array.from({ length: 1 + Math.floor(r() * 3) }, (_, k) => opt(`Дія ${k}`, pickOf(r, [...Q.APPROACHES, "none", "magic"]), pickOf(r, [...Q.STAKES, "soul"]), { gives: pickOf(r, [...Q.GIVES, null]), risks: pickOf(r, [...Q.RISKS, null]), needs: r() < 0.2 ? any() : null, refuse: r() < 0.1 })),
      }));
      const d = { title: "Т", premise: "П", layers, final: { scene: "Ф", options: [{ label: "А", approach: pickOf(r, Q.APPROACHES), kind: pickOf(r, Q.FINAL_KINDS) }, { label: "Б", kind: pickOf(r, Q.FINAL_KINDS) }] }, endings: {} };
      const e = entry(n, { mate: r() < 0.5 ? { who: "c1", hp: 10, hpMax: 10 } : undefined, purse: Math.floor(r() * 300) });
      const size = pickOf(r, Q.SIZES);
      const q: any = Q.layeredQuest(d, e, { size });
      if (q.errors) continue;
      made++;
      expect(recheck(q.quest, q.manifest, e).ok).toBe(true);
    }
    expect(made).toBeGreaterThan(100);
  });
  test("the runner plays it to an ending with the extra results of a gen quest", () => {
    const { manifest: m, quest: q } = Q.layeredQuest(design(), entry(), { size: "trifle", key: "k" }) as any;
    for (let n = 0; n < 30; n++) {
      let run = Q.newRun(q, m, entry(n));
      for (let i = 0; i < 10 && !run.done; i++) {
        const cs = Q.choicesAt(run, q, m).filter((c: any) => !c.locked && !m.actions[c.action].optOut);
        const c = cs[(n + i) % cs.length];
        run = (Q.stepRun(run, q, m, { action: c.action, rev: run.rev }) as any).run;
      }
      expect(run.done).toBeTruthy();
      expect(["win", "part", "fail", "dark"]).toContain(run.done.finish);
      expect(run.done).toHaveProperty("giver");
    }
  });
});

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
function call(host: any, path: string, body: any, answer?: (req: any) => any) {
  const req: any = { method: "POST", path, body, query: {} };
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
const W = (n: number) => "Ж".repeat(n);

describe("voice: the design and the narration", () => {
  const world = () => {
    const host = fakeHost();
    const r = call(host, "/land/saves", { seed: "quest-layered", lang: "uk" });
    return { host, st: r.json.state, grid: r.json.grid };
  };
  test("the prompts fit their budgets with the longest card, note, job and story", () => {
    const { st, grid } = world();
    const giver = st.people.find((p: any) => p.role === "head" || p.role === "lord") || st.people[0];
    const card = { look: W(100), manner: W(100), wants: W(100), speech: W(80), fears: W(80), backstory: W(160) };
    const job = { title: W(60), trouble: W(240), truth: W(240), place: st.places[0].id };
    const mates = [{ who: "c1", name: W(40), type: "arch" }, { who: "c2", name: W(40), type: "mage" }];
    const words = { places: {}, people: {} };
    const ask = V.questDesignAsk(st, grid, words, giver, card, W(400), job, [8, 12], mates);
    expect(ask.length).toBeLessThanOrEqual(V.BUDGET.questDesign);
    // the persona comes first, the game master after
    expect(ask.indexOf("Part one")).toBeLessThan(ask.indexOf("Part two"));
    const story = Array.from({ length: 20 }, () => ({ scene: W(500), chose: W(72), result: "yesbut", changed: ["hurt", "mate", "paid", "lostCoins", "trustDown", "standDown", "itemOut", "time"], flags: ["clue", "noticed"] }));
    const next = V.questLayerAsk(st, grid, words, { title: W(60), premise: W(300) }, W(40), story, { scene: W(500), options: [W(72), W(72), W(72)] }, null, mates);
    const end = V.questLayerAsk(st, grid, words, { title: W(60), premise: W(300) }, W(40), story, null, { id: "dark", text: W(400) }, mates);
    expect(Math.max(next.length, end.length)).toBeLessThanOrEqual(V.BUDGET.questLayer);
    expect(next).toContain("it worked, at a price");
  });
  test("a stranger's design (road or board): the premise stands for the person, no trust stake, within budget", () => {
    const { st, grid } = world();
    const premise = { title: W(60), asker: { name: W(40), who: W(80) }, trouble: W(240), truth: W(240) };
    const mates = [{ who: "c1", name: W(40), type: "arch" }, { who: "c2", name: W(40), type: "mage" }];
    const words = { places: {}, people: {} };
    for (const board of [false, true]) {
      const ask = V.questStrangerDesignAsk(st, grid, words, premise, st.places[0].id, board, [8, 12], mates);
      expect(ask.length).toBeLessThanOrEqual(V.BUDGET.questDesign);
      expect(ask.indexOf("Part one")).toBeLessThan(ask.indexOf("Part two"));
      expect(ask).not.toContain("giver_trust");
      expect(ask.includes("guild board")).toBe(board);
    }
    // a job's design still offers the giver's trust
    const giver = st.people[0];
    expect(V.questDesignAsk(st, grid, words, giver, null, "", { title: "T", trouble: "x", truth: "y", place: st.places[0].id }, [3, 5], [])).toContain("giver_trust");
  });
  test("the route designs a stranger's quest from its premise; code builds it without a giver", () => {
    const { host, st } = world();
    const path = "/voice/w1/quest";
    const premise = { title: "Молот", asker: { name: "Гнат", who: "коваль" }, trouble: "Вкрали молот.", truth: "Мірошник." };
    const r = call(host, path, { step: "design", premise, place: st.places[0].id, board: true, decisions: [3, 5] }, () => ({ text: JSON.stringify(design()) }));
    expect(r.json.design.layers.length).toBe(4);
    const asked = host.asked.at(-1).messages[1].content;
    expect(asked).toContain("Part one, the one who asks: Гнат");
    expect(asked).toContain("guild board");
    expect(call(host, path, { step: "design", premise: { title: "x" } }).status).toBe(400);
    // no giver in the entry: the trust stake has nothing to take, and the quest still builds and runs every route
    const e = entry(7, { giver: undefined });
    const made: any = Q.layeredQuest(r.json.design, e, { size: "trifle" });
    expect(made.errors).toBeUndefined();
    expect(recheck(made.quest, made.manifest, e).ok).toBe(true);
    // the narration names the stranger
    call(host, path, { step: "layer", asker: "Гнат", quest: { title: "Молот", premise: "П" }, story: [], next: { scene: "Далі", options: ["А", "Б"] } }, () => ({ text: JSON.stringify({ text: "Гнат чекає." }) }));
    expect(host.asked.at(-1).messages[1].content).toContain("The one who asked: Гнат.");
  });
  test("the route asks for a design with the questDesign model and returns it; narration returns one text", () => {
    const { host, st } = world();
    const giver = st.people.find((p: any) => p.role === "head") || st.people[0];
    const path = "/voice/w1/quest";
    const r = call(host, path, { step: "design", giver: giver.id, job: { title: "Молот", trouble: "Вкрали молот.", truth: "Мірошник.", place: st.places[0].id }, decisions: [3, 5] }, () => ({ text: JSON.stringify(design()) }));
    expect(r.json.design.layers.length).toBe(4);
    expect(host.asked.at(-1).messages[1].content).toContain("Part two, the game master");
    expect(Q.layeredQuest(r.json.design, entry(), { size: "trifle" }).errors).toBeUndefined();
    const told = call(host, path, { step: "layer", quest: { title: "Молот", premise: "П" }, story: [{ scene: "С", chose: "Д", result: "miss", changed: ["hurt"] }], next: { scene: "Далі", options: ["А", "Б"] } }, () => ({ text: JSON.stringify({ text: "Не вдалося. Ви йдете до млина." }) }));
    expect(told.json.text).toBe("Не вдалося. Ви йдете до млина.");
    expect(host.asked.at(-1).messages[1].content).toContain("it failed badly");
    // a failed call or a broken answer is plain: the page keeps the design's own words
    expect(call(host, path, { step: "layer", quest: {}, next: { scene: "Далі", options: [] } }).json.plain).toBe(true);
    expect(call(host, path, { step: "design", giver: giver.id, job: { title: "М", trouble: "Т", truth: "П", place: st.places[0].id } }, () => ({ text: "{\"layers\": 3}" })).json.plain).toBe(true);
    expect(call(host, path, { step: "design", job: {} }).status).toBe(400);
  });
});

describe("land keeps a layered job's design", () => {
  test("the mode and the design survive a save; the job's quest pause carries the design", () => {
    const host = fakeHost();
    const r = call(host, "/land/saves", { seed: "quest-layered-land", lang: "uk" });
    const st = r.json.state;
    st.job = { id: "j1", giver: st.people[0].id, place: st.places.find((x: any) => x.kind === "village").id, task: "fetch", size: "adventure", title: "Т", trouble: "Б", truth: "П", reward: 10, t: 0, due: 1440, mode: "layered" };
    expect((L.setJobDesign(st, "j1", design()) as any).ok).toBe(true);
    expect((L.setJobDesign(st, "j2", design()) as any).ok).toBe(false);
    expect(st.job.design.layers.length).toBe(4);
    expect((L.setJobDesign(st, "j1", { x: "y".repeat(30000) }) as any).error).toBe("bad_design");
  });
});
