// Quests written in advance: every file of the stock passes its check, the page picks one the world has not
// had yet, and a stranger whose trouble no model told gets one instead of nothing.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import * as L from "../plugins/land/plugin.js";
import * as Q from "../plugins/quest/plugin.js";
import { RULES as PAGE } from "@/shared/land.js";
import { acceptQuest, chooseQuest, inviteOf, openQuest, questKind, questPick, questScene, setQuestMode, skipWords } from "@/game/quest";
import { game, leaveWorld } from "@/game/store";
import { checkStockQuest, checkStockSet, PARTIES } from "@/quests/check";
import { forgetStock, loadPick, loadStock, packs, pickStock, stockById, stockDesign, stockQuests } from "@/quests/pack";
import { indexSource, packSources, readStock, stockIds } from "../scripts/quest-stock";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
// a page runs a pack as a script; here is no page, so the same file is imported
const script = packs.run;
beforeAll(() => void (packs.run = (url) => import(url)));
afterAll(() => void (packs.run = script));

describe("the files", () => {
  test("the page's index names every file, and nothing else", () => {
    expect(readFileSync("src/quests/stock.ts", "utf8")).toBe(indexSource(stockIds()));
    expect(stockQuests().map((q) => q.id)).toEqual(stockIds());
  });
  test("the index carries no text of a quest: it comes with its pack when it is asked for", async () => {
    for (const q of stockQuests()) expect(Object.keys(q)).toEqual(["id", "size", "doors", "pack"]);
    const written = packSources(stockIds());
    expect(readdirSync("src/quests/packs").sort()).toEqual(Object.keys(written));
    for (const [f, source] of Object.entries(written)) expect(readFileSync(`src/quests/packs/${f}`, "utf8")).toBe(source);
    expect(await loadStock("one-mule-two-owners")).toEqual(readStock("one-mule-two-owners"));
    expect(await loadStock("no-such-quest")).toBeNull();
  });
  test("at least fifty, of every size and for both doors", () => {
    const all = stockQuests();
    expect(all.length).toBeGreaterThanOrEqual(50);
    for (const size of ["trifle", "adventure", "matter"]) for (const door of ["road", "board"]) expect(all.filter((q) => q.size === size && q.doors.includes(door as any)).length).toBeGreaterThan(0);
  });
  for (const id of stockIds()) test(id, () => expect(checkStockQuest(readStock(id), id)).toEqual([]));
  test("no two share a title, a structure or a phrase", () => expect(checkStockSet(stockIds().map(readStock))).toEqual([]));
  test("the check sees a missing language, a figure, a dash and a structure that cannot run", () => {
    const q = readStock("one-mule-two-owners");
    const broken = (change: (q: any) => void) => {
      const c = clone(q);
      change(c);
      return checkStockQuest(c, c.id);
    };
    expect(broken((c) => delete c.title.uk).length).toBeGreaterThan(0);
    expect(broken((c) => (c.trouble.en += " Give me 5 coins.")).length).toBeGreaterThan(0);
    expect(broken((c) => (c.layers[0].scene.uk = "Міст — старий.")).length).toBeGreaterThan(0);
    expect(broken((c) => (c.layers = c.layers.slice(0, 1))).length).toBeGreaterThan(0);
    expect(broken((c) => (c.id = "another")).length).toBe(0); // the name of the file is checked apart
    expect(checkStockQuest(q, "another").length).toBeGreaterThan(0);
  });
});

describe("picking one", () => {
  const entry = { ...PARTIES.plain, seed: "pick", id: "q1" };
  const of = (q: any) => stockById(q.id)!;
  beforeAll(async () => void (await Promise.all(stockIds().map(loadStock))));
  test("the same invitation gets the same quest; it is of the size and the door asked for", () => {
    const a = pickStock(entry, { key: "q1", door: "road", size: "adventure" })!;
    expect(pickStock(entry, { key: "q1", door: "road", size: "adventure" })!.id).toBe(a.id);
    expect(of(a)).toMatchObject({ size: "adventure" });
    expect(of(a).doors).toContain("road");
    expect(pickStock(entry, { key: "q1", door: "board", size: "trifle" })!.doors).toContain("board");
  });
  test("nothing comes back before the whole stock was met, then the one met longest ago", () => {
    const used: string[] = [];
    const road = stockQuests().filter((q) => q.doors.includes("road"));
    const own = road.filter((q) => q.size === "trifle").length;
    for (let i = 0; i < road.length; i++) {
      const q = pickStock(entry, { key: `q${i}`, door: "road", size: "trifle", used })!;
      expect(used).not.toContain(q.id);
      if (i < own) expect(q.size).toBe("trifle");
      used.push(q.id);
    }
    expect(pickStock(entry, { key: "again", door: "road", size: "trifle", used })!.id).toBe(used[0]);
  });
  test("an accepted size holds even when all of it were met", () => {
    const used = stockQuests().filter((q) => q.size === "matter").map((q) => q.id);
    expect(pickStock(entry, { key: "q", door: "road", size: "matter", fixed: true, used })!.size).toBe("matter");
    expect(pickStock(entry, { key: "q", door: "road", size: "matter", used })!.size).not.toBe("matter");
  });
  test("what was loaded for an invitation is what it gets, whatever else is loaded", async () => {
    for (let i = 0; i < 12; i++) {
      const opts = { key: `inv${i}`, door: "road" as const, size: "adventure", used: ["the-hungry-patrol"] };
      const all = pickStock(entry, opts)!.id;
      forgetStock();
      expect(pickStock(entry, opts)).toBeNull();
      await loadPick(entry, opts);
      expect(pickStock(entry, opts)!.id).toBe(all);
      expect(pickStock(entry, { ...opts, fixed: true, fresh: true })!.id).toBe(all);
      await Promise.all(stockIds().map(loadStock));
    }
  });
});

describe("in the page", () => {
  const realFetch = globalThis.fetch;
  const { state, grid } = L.newWorld({ seed: "stock-page", lang: "uk" });
  let told: any[] = [];
  /** the voice's quest route answers what the test says for each step; everything else is empty */
  const voice = (answer: (body: any) => any) => {
    told = [];
    globalThis.fetch = (async (url: string, init?: any) => {
      const body = init?.body ? JSON.parse(init.body) : {};
      if (String(url).includes("/quest")) {
        told.push(body);
        const out = await answer(body);
        return new Response(JSON.stringify(out ?? { failed: "no model" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  };
  let n = 0;
  /** a stranger's invitation stands open */
  const stranger = (extra: any = {}, met: string[] = []) => {
    const g = game();
    g.st = clone(state);
    g.grid = grid;
    if (met.length) g.st.stockUsed = met;
    const t = g.st.clock.t + ++n;
    g.st.clock.t = t;
    g.st.pause = { kind: "quest", t, id: `q${t}`, frame: "gen", entry: L.questEntry(g.st, `q${t}`), ...extra };
    g.encounter = { kind: "quest", t, phase: "choose", text: "", line: "", toEnd: false } as any;
    openQuest();
    return g.st.pause;
  };
  const settled = async () => {
    for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const share = PAGE.questStockShare;
  beforeEach(async () => {
    PAGE.questStockShare = 0; // only the tests of the mix roll for it
    voice(() => null);
    await leaveWorld();
  });
  afterEach(() => {
    PAGE.questStockShare = share;
    globalThis.fetch = realFetch;
    game().encounter = null;
    game().st = null as any;
    setQuestMode("layered");
  });

  test("no model: the stranger brings a quest written in advance, and it plays to its end without a model", async () => {
    stranger();
    await settled();
    const ps = game().st.pause;
    const q = readStock(ps.stock);
    expect(q).toBeTruthy();
    expect(game().st.stockUsed).toEqual([q.id]);
    expect(inviteOf(ps)).toMatchObject({ title: q.title.uk });
    expect(inviteOf(ps).text).toContain(q.trouble.uk);
    expect(questPick(ps).size).toBe(q.size);
    const asked = told.length;
    acceptQuest();
    expect(game().encounter!.phase).toBe("quest");
    expect(questKind(game().st.pause)).toBe("stock");
    expect(questScene()!.text).toBe(q.layers[0].scene.uk);
    expect(questScene()!.plain).toBe(false);
    // the first open choice that is not the way out: what came of it is read before the next scene
    const first = questScene()!.choices.find((c: any) => !c.locked && !c.optOut)!;
    const option: any = q.layers[0].options.find((o: any) => o.label.uk === first.label)!;
    chooseQuest(first.action);
    expect([option.good, option.bad].some((x: any) => x && questScene()!.text.startsWith(x.uk))).toBe(true);
    expect(questScene()!.text.length).toBeLessThanOrEqual(Q.QUEST_RULES.textMax);
    for (let i = 0; i < 20 && game().encounter!.phase === "quest"; i++) chooseQuest(questScene()!.choices.find((c: any) => !c.locked && !c.optOut)!.action);
    expect(game().encounter!.phase).toBe("outcome");
    expect(Object.values(q.endings).map((e: any) => e.uk)).toContain(game().encounter!.outcome!.lines[0]);
    expect(told.length).toBe(asked);
    expect(game().st.pause).toBeNull();
  });
  test("the same with the setting of quests from blocks", async () => {
    setQuestMode("assembled");
    stranger();
    await settled();
    expect(stockById(game().st.pause.stock)).toBeTruthy();
  });
  test("the player goes on before the storyteller answered: the size stays, and the late stranger changes nothing", async () => {
    let answer!: (v: any) => void;
    voice(() => new Promise((r) => (answer = r)));
    const ps = stranger();
    await settled();
    const { size } = questPick(ps);
    acceptQuest();
    expect(game().encounter!.phase).toBe("wait");
    skipWords();
    const now = game().st.pause;
    expect(now.size).toBe(size);
    const q = readStock(now.stock);
    expect(q.size).toBe(size as any);
    expect(now.run).toBeTruthy();
    answer({ premise: { title: "Late", asker: { name: "Hanna", who: "a miller" }, trouble: "The mill stopped.", truth: "", people: [], place: "" } });
    await settled();
    expect(game().st.pause.premise.title).toBe(q.title.uk);
    expect(questScene()!.text).toBe(q.layers[0].scene.uk);
  });
  test("a stranger the model told keeps their own trouble: blocks when the design fails, never another story", async () => {
    voice((b) => (b.step === "premise" ? { premise: { title: "The mill", asker: { name: "Hanna", who: "a miller" }, trouble: "The mill stopped.", truth: "", people: [], place: "" } } : null));
    stranger();
    await settled();
    acceptQuest();
    await settled();
    const ps = game().st.pause;
    expect(ps.stock).toBeUndefined();
    expect(ps.premise.title).toBe("The mill");
    expect(ps.run).toBeTruthy();
    expect(questKind(ps)).toBe("fallback");
  });
  test("going on while the design is awaited: the assembled quest gets its words for the later scenes", async () => {
    let design!: (v: any) => void;
    voice((b) => {
      if (b.step === "premise") return { premise: { title: "The mill", asker: { name: "Hanna", who: "a miller" }, trouble: "The mill stopped.", truth: "", people: [], place: "" } };
      if (b.step === "design") return new Promise((r) => (design = r));
      if (b.step === "scene") return { scene: { text: `Told: ${b.scene}.`, labels: {}, beat: "It went on." } };
      return null;
    });
    stranger();
    await settled();
    acceptQuest();
    expect(game().encounter!.phase).toBe("wait");
    expect(told.map((b) => b.step)).toEqual(["premise", "design"]);
    skipWords();
    const ps = game().st.pause;
    const first = questScene()!.text;
    expect(questScene()!.waiting).toBe(false);
    await settled();
    expect(told.filter((b) => b.step === "premise").length).toBe(1); // the stranger already told stays the asker
    expect(questScene()!.text).toBe(first); // what is on screen does not change under the reader
    const later = game().st.pause.quest.scenes.filter((x: any) => x.id !== ps.run.node);
    expect(later.length).toBeGreaterThan(0);
    for (const x of later) expect(x.text).toBe(`Told: ${x.id}.`);
    // the design that comes after all changes nothing
    design({ design: stockDesign(stockQuests()[0], "uk") });
    await settled();
    expect(game().st.pause.design).toBeUndefined();
    expect(questScene()!.text).toBe(first);
  });
  const mill = (b: any) => (b.step === "premise" ? { premise: { title: "The mill", asker: { name: "Hanna", who: "a miller" }, trouble: "The mill stopped.", truth: "", people: [], place: "" } } : null);
  test("the mix: a stranger with a working model brings a quest written in advance, of the invitation's own size", async () => {
    PAGE.questStockShare = 1;
    voice(mill);
    for (const mode of ["layered", "assembled"] as const) {
      setQuestMode(mode);
      const { size } = questPick(stranger());
      await settled();
      const ps = game().st.pause;
      const q = readStock(ps.stock);
      expect(q.size).toBe(size as any);
      expect(ps.premise.title).toBe(q.title.uk);
      acceptQuest();
      expect(questKind(game().st.pause)).toBe("stock");
      expect(told).toEqual([]);
    }
  });
  test("the mix brings none back: with every quest met the model tells the stranger", async () => {
    PAGE.questStockShare = 1;
    voice(mill);
    stranger({}, stockQuests().map((q) => q.id));
    await settled();
    expect(game().st.pause.stock).toBeUndefined();
    expect(game().st.pause.premise.title).toBe("The mill");
  });
  test("the mix is a share of the strangers, the same for the same invitation; a person of the world is never in it", async () => {
    PAGE.questStockShare = 0.25;
    voice(mill);
    let stock = 0;
    for (let i = 0; i < 200; i++) {
      stranger();
      await new Promise((r) => setTimeout(r, 0));
      if (game().st.pause.stock) stock++;
    }
    expect(stock).toBeGreaterThan(30);
    expect(stock).toBeLessThan(70);
    await settled();
    PAGE.questStockShare = 1;
    stranger({ giver: "somebody" });
    await settled();
    expect(game().st.pause.stock).toBeUndefined();
  });
  test("a reload keeps the quest: its id, texts, run and the world's list; a bad id is dropped", async () => {
    stranger();
    await settled();
    acceptQuest();
    const st = game().st;
    const merged = L.mergeSnapshot(st, clone(st), grid);
    expect(merged.pause).toMatchObject({ stock: st.pause.stock, design: st.pause.design, premise: st.pause.premise, size: st.pause.size });
    expect(merged.pause.run.node).toBe(st.pause.run.node);
    expect(merged.stockUsed).toEqual(st.stockUsed);
    const raw = clone(st);
    raw.pause.stock = "../x";
    raw.stockUsed = ["ok-id", 5, "No Good", "ok-id"];
    const bad = L.mergeSnapshot(st, raw, grid);
    expect(bad.pause.stock).toBeUndefined();
    expect(bad.stockUsed).toEqual(["ok-id"]);
  });
  describe("the quest's pack", () => {
    const own = (url: string) => import(url);
    let asked = 0;
    const packsBy = (run: (url: string) => Promise<unknown>) => {
      forgetStock();
      asked = 0;
      packs.run = (url) => (asked++, run(url));
    };
    afterEach(() => void (packs.run = own));
    test("is loaded with the invitation, and only it", async () => {
      packsBy(own);
      stranger();
      await settled();
      expect(game().st.pause.stock).toBeTruthy();
      expect(asked).toBeLessThanOrEqual(2);
    });
    test("comes later than the player: the quest waits for it and then begins", async () => {
      let come!: () => void;
      const gate = new Promise<void>((r) => (come = r));
      packsBy((url) => gate.then(() => own(url)));
      stranger();
      await settled();
      acceptQuest();
      skipWords();
      await settled();
      expect(game().encounter!.phase).toBe("wait");
      expect(game().st.pause.run).toBeFalsy();
      come();
      await settled();
      expect(game().encounter!.phase).toBe("quest");
      expect(questKind(game().st.pause)).toBe("stock");
      expect(questScene()!.text).toBe(readStock(game().st.pause.stock).layers[0].scene.uk);
    });
    test("does not come: the quest is made from blocks, and a stranger of the mix is told by the model", async () => {
      packsBy(() => Promise.reject(new Error("no such pack")));
      stranger();
      await settled();
      acceptQuest();
      skipWords();
      await settled();
      expect(game().st.pause.stock).toBeUndefined();
      expect(game().encounter!.phase).toBe("quest");
      expect(questKind(game().st.pause)).toBe("fallback");
      expect(asked).toBeLessThanOrEqual(6);
      PAGE.questStockShare = 1;
      voice(mill);
      stranger();
      await settled();
      expect(game().st.pause.premise.title).toBe("The mill");
    });
  });
  test("the invitation reopened after a reload asks no model again", async () => {
    stranger();
    await settled();
    const kept = clone(game().st);
    await leaveWorld();
    voice(() => null);
    game().st = kept;
    game().encounter = { kind: "quest", t: kept.pause.t, phase: "choose", text: "", line: "", toEnd: false } as any;
    openQuest();
    acceptQuest();
    expect(questKind(game().st.pause)).toBe("stock");
    expect(told.length).toBe(0);
  });
});

describe("what a choice says of itself", () => {
  test("good after a sure step, a yes-but or a success; bad after a miss or a no-but", () => {
    const act = { after: { good: "G", bad: "B" } };
    expect(["done", "full", "yesbut", "nobut", "miss"].map((o) => Q.afterLine(act, o))).toEqual(["G", "G", "G", "B", "B"]);
    expect(Q.afterLine({}, "miss")).toBe("");
  });
  test("a design of a stock quest carries its lines into the manifest", () => {
    const q = readStock("one-mule-two-owners");
    const made: any = Q.layeredQuest(stockDesign(q, "en"), { ...PARTIES.plain, seed: "s", id: "q1" }, { size: q.size, key: "q1" });
    expect(Object.values(made.manifest.actions).some((a: any) => a.after?.good)).toBe(true);
  });
});
