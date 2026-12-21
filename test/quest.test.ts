import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import * as Q from "../plugins/quest/plugin.js";

const SRC = fs.readFileSync(new URL("../plugins/quest/plugin.js", import.meta.url), "utf8");
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const entryOf = (more: Record<string, unknown> = {}) => ({ seed: "s", id: "q1", lang: "en", purse: 20, reserve: 0, hp: 6, hpMax: 6, M: 20, xpRef: 30, ...more });

// a small manifest written for the checks below: three scenes, one roll, one ending that needs a flag
function tiny() {
  const manifest = {
    v: 1,
    frame: "test",
    size: "trifle",
    actions: {
      a: { mode: "done", label: { en: "A", uk: "А" } },
      b: { mode: "done", label: { en: "B", uk: "Б" } },
      r: { mode: "roll", label: { en: "Roll", uk: "Кидок" }, out: { full: { set: ["lucky"] } } },
      gold: { mode: "done", label: { en: "Gold", uk: "Золото" }, out: { done: { coins: 2 } } },
    },
    endings: { end: { effects: {} }, rich: { effects: { coins: 1 } } },
  };
  const quest = {
    v: 1,
    start: "s1",
    scenes: [
      { id: "s1", text: "One.", choices: [{ action: "a", label: "Go a", next: { done: "s2" } }, { action: "r", label: "Roll", next: { miss: "s2", nobut: "s2", yesbut: "s2", full: "s2" } }] },
      { id: "s2", text: "Two.", choices: [{ action: "a", label: "Go a", next: { done: "s3" } }, { action: "b", label: "Go b", next: { done: "s3" } }] },
      { id: "s3", text: "Three.", choices: [{ action: "a", label: "End", next: { done: "e1" } }, { action: "b", label: "End too", next: { done: "e1" } }] },
    ],
    endings: [{ id: "e1", text: "The end.", finish: "end" }],
  };
  return { manifest, quest };
}

describe("sandbox rules", () => {
  test("no imports, no clock, no random calls", () => {
    expect(SRC).not.toMatch(/^\s*import\s/m);
    expect(SRC).not.toMatch(/\brequire\(/);
    expect(SRC).not.toMatch(/Math\.random|Date\.now|new Date/);
  });
  test("the copied rng and bands name their source", () => {
    expect(SRC).toContain("plugins/land/plugin.js` at ca3b57a");
  });
});

describe("plain quests", () => {
  for (const frame of Object.keys(Q.FRAMES)) {
    for (const size of Q.FRAMES[frame].sizes) {
      for (const lang of ["en", "uk"]) {
        test(`${frame} ${size} ${lang} passes the check for poor, usual, rich and hurt parties`, () => {
          for (const more of [{ purse: 0 }, { purse: 20 }, { purse: 200 }, { hp: 1 }, { purse: 3, reserve: 3 }]) {
            const entry = entryOf({ lang, ...more });
            entry.M = Q.rewardRef({ benchmark: 20, purse: entry.purse, reserve: entry.reserve });
            const m = Q.makeManifest(frame, size, entry)!;
            const r = Q.checkQuest(Q.plainQuest(m, lang), m, entry);
            expect(r.errors).toEqual([]);
            expect(r.ok).toBe(true);
          }
        });
      }
    }
  }
  test("every scene and ending has facts for the words prompt", () => {
    for (const frame of Object.keys(Q.FRAMES)) {
      const b = Q.wordsBrief(Q.makeManifest(frame, "trifle", entryOf())!);
      for (const x of [...b.scenes, ...b.endings]) expect(typeof x.facts === "string" && x.facts.length > 20).toBe(true);
    }
  });
  test("both languages have the same graph", () => {
    for (const frame of Object.keys(Q.FRAMES)) {
      const m = Q.makeManifest(frame, "trifle", entryOf())!;
      const strip = (q: any) => q.scenes.map((s: any) => [s.id, s.choices.map((c: any) => [c.action, c.next])]);
      expect(strip(Q.plainQuest(m, "uk"))).toEqual(strip(Q.plainQuest(m, "en")));
    }
  });
  test("no frame for matter yet, and unknown frames give null", () => {
    expect(Q.makeManifest("toll", "matter", entryOf())).toBeNull();
    expect(Q.makeManifest("nope", "trifle", entryOf())).toBeNull();
  });
});

describe("strict parsing", () => {
  const ok = JSON.stringify(tiny().quest);
  test("one object, optionally fenced", () => {
    expect(Q.parseStrict(ok).ok).toBe(true);
    expect(Q.parseStrict("```json\n" + ok + "\n```").ok).toBe(true);
  });
  test("duplicate keys, extra text, loose braces and oversize are refused", () => {
    expect(Q.parseStrict('{"v":1,"v":2}').ok).toBe(false);
    expect(Q.parseStrict(ok + " thanks!").ok).toBe(false);
    expect(Q.parseStrict("Here it is: " + ok).ok).toBe(false);
    expect(Q.parseStrict('{"__proto__":{}}').ok).toBe(false);
    expect(Q.parseStrict("[1,2]").ok).toBe(false);
    expect(Q.parseStrict('{"a":"' + "x".repeat(Q.QUEST_RULES.rawMax) + '"}').ok).toBe(false);
  });
  test("escapes decode as JSON does", () => {
    const s = '{"a":"\\u0436\\n\\"q\\"","b":[1,-2.5e1,true,null]}';
    expect(Q.parseStrict(s)).toEqual({ ok: true, value: JSON.parse(s) });
  });
});

describe("the check", () => {
  const check = (mut: (q: any, m: any) => void, more = {}) => {
    const { manifest, quest } = tiny();
    mut(quest, manifest);
    return Q.checkQuest(quest, manifest, entryOf(more));
  };
  test("the small quest passes", () => {
    expect(check(() => {}).errors).toEqual([]);
  });
  test("shape: unknown keys and too few scenes", () => {
    expect(check((q) => (q.extra = 1)).ok).toBe(false);
    expect(check((q) => q.scenes.pop()).ok).toBe(false);
    expect(check((q) => (q.scenes[0].choices[0].next = { done: "s2", miss: "s2" })).ok).toBe(false);
  });
  test("links, slots and modes", () => {
    expect(check((q) => (q.scenes[0].choices[0].next.done = "nowhere")).errors.join()).toContain("unknown nowhere");
    expect(check((q) => (q.scenes[0].choices[0].action = "zzz")).errors.join()).toContain("unknown action");
    expect(check((q) => (q.scenes[0].choices[1].next = { done: "s2" })).errors.join()).toContain("must name miss");
    expect(check((q) => (q.endings[0].finish = "gone")).errors.join()).toContain("unknown finish");
    expect(check((q) => (q.scenes[1].choices[1].action = "a")).errors.join()).toContain("twice");
    expect(check((q) => (q.scenes[1].id = "s1")).errors.join()).toContain("not unique");
  });
  test("a cycle is refused", () => {
    expect(check((q) => (q.scenes[2].choices[1].next = { done: "s1" })).errors).toEqual(["the graph has a cycle"]);
  });
  test("a scene no path reaches is refused", () => {
    const r = check((q) => {
      q.scenes[0].choices[0].next.done = "s3";
      q.scenes[0].choices[1].next = { miss: "s3", nobut: "s3", yesbut: "s3", full: "s3" };
    });
    expect(r.errors.join()).toContain("scene s2 is never reached");
  });
  test("a decision with one usable choice is refused", () => {
    const r = check((q, m) => (m.actions.b.needs = { all: ["lucky"] }));
    expect(r.errors.join()).toContain("only one usable choice at s2");
  });
  test("an ending reached without what it needs is refused", () => {
    expect(check((q, m) => (m.endings.end.needs = { all: ["lucky"] })).errors.join()).toContain("without what it needs");
  });
  test("small rewards that stack past the size limit are refused", () => {
    // trifle at M 20: gain limit 2. Gold pays 2 and the ending 1 more.
    const r = check((q) => {
      q.scenes[2].choices[0].action = "gold";
      q.endings[0].finish = "rich";
    });
    expect(r.errors.join()).toContain("gain limit");
  });
  test("too many or too few decisions for the size", () => {
    expect(check(() => {}, {}).ok).toBe(true);
    const { manifest, quest } = tiny();
    manifest.size = "adventure";
    expect(Q.checkQuest(quest, manifest, entryOf()).errors.join()).toContain("3 decisions, not 5 to 8");
  });
  test("an unusable label falls back to the code label; unusable prose is refused", () => {
    const r = check((q) => (q.scenes[1].choices[1].label = "   "));
    expect(r.ok).toBe(true);
    expect(r.quest.scenes[1].choices[1].label).toBe("B");
    expect(check((q) => (q.scenes[1].text = "<b>Two</b>")).errors.join()).toContain("unusable text");
    expect(check((q) => (q.scenes[1].text = "x".repeat(601))).ok).toBe(false);
    const spaced = check((q) => (q.scenes[1].text = "  Two \n\n words. "));
    expect(spaced.quest.scenes[1].text).toBe("Two words.");
  });
  test("a battle choice is not usable without the battle capability", () => {
    const r = check((q, m) => {
      m.actions.f = { mode: "battle", label: { en: "Fight", uk: "Бій" } };
      q.scenes[1].choices[1] = { action: "f", label: "Fight", next: { win: "s3", withdraw: "s3", lose: "s3" } };
    });
    expect(r.errors.join()).toContain("only one usable choice at s2");
    const withCap = check(
      (q, m) => {
        m.actions.f = { mode: "battle", label: { en: "Fight", uk: "Бій" } };
        q.scenes[1].choices[1] = { action: "f", label: "Fight", next: { win: "s3", withdraw: "s3", lose: "s3" } };
      },
      { caps: ["battle"] },
    );
    expect(withCap.errors).toEqual([]);
  });
  test("the worked example of the review passes with its manifest", () => {
    const raw = fs.readFileSync(new URL("./fixtures/quest-worked-example.json", import.meta.url), "utf8");
    const d = (en: string) => ({ mode: "done", label: { en, uk: en } });
    const manifest = {
      v: 1,
      frame: "custody",
      size: "trifle",
      actions: {
        inspect: { mode: "roll", label: { en: "Inspect", uk: "Звірити" }, cost: { minutes: 15 }, out: { yesbut: { set: ["verified"] }, full: { set: ["verified"] } } },
        keep_receipt: d("Keep"),
        ask_name: { ...d("Ask"), out: { done: { set: ["named"] } } },
        keep_name: d("Keep name"),
        to_board: d("Board"),
        to_clerk: d("Clerk"),
        draft_warning: d("Warning"),
        draft_call: d("Call"),
        draft_account: { ...d("Account"), needs: { all: ["verified", "named"] } },
        draft_copy: d("Copy"),
        draft_seal: d("Seal"),
        draft_request: { ...d("Request"), needs: { any: ["verified", "named"] } },
        post: d("Post"),
        file: d("File"),
        pocket: d("Pocket"),
      },
      endings: { public_record: { effects: {} }, private_record: { effects: {} }, retained_clue: { effects: { record: "clue" } } },
    };
    const r = Q.acceptQuest(raw, manifest, entryOf({ lang: "uk" }));
    expect(r.errors).toEqual([]);
    expect(r.quest.lang).toBe("uk");
  });
});

describe("the runner", () => {
  const setup = (frame = "toll", more = {}) => {
    const entry = entryOf(more);
    const m = Q.makeManifest(frame, "trifle", entry)!;
    const q = Q.checkQuest(Q.plainQuest(m, "en"), m, entry).quest;
    return { entry, m, q, run: Q.newRun(q, m, entry) };
  };
  test("a roll is seeded and a repeated move gets the saved receipt", () => {
    const { m, q, run } = setup();
    const a = Q.stepRun(run, q, m, { action: "haggle", rev: 0 });
    const b = Q.stepRun(run, q, m, { action: "haggle", rev: 0 });
    expect(a.receipt).toEqual(b.receipt);
    expect(a.receipt.dice).toHaveLength(2);
    expect(run.rev).toBe(0); // the given run is not changed
    const again = Q.stepRun(a.run, q, m, { action: "haggle", rev: 0 });
    expect(again.repeat).toBe(true);
    expect(again.receipt).toEqual(a.receipt);
    expect(again.run).toBe(a.run);
    expect(Q.stepRun(a.run, q, m, { action: "sympathise", rev: 7 }).error).toBe("stale");
  });
  test("locked and unknown choices are refused; costs are shown", () => {
    const { m, q, run } = setup("toll", { purse: 0 });
    let r = Q.stepRun(run, q, m, { action: "ask_who", rev: 0 }).run;
    r = Q.stepRun(r, q, m, { action: "sympathise", rev: 1 }).run;
    const shown = Q.choicesAt(r, q, m);
    expect(shown.find((c) => c.action === "pay_full")).toMatchObject({ locked: "coins", cost: { coins: 2 } });
    expect(Q.stepRun(r, q, m, { action: "pay_full", rev: 2 }).error).toBe("locked: coins");
    expect(Q.stepRun(r, q, m, { action: "fly", rev: 2 }).error).toBe("no such choice");
  });
  test("a played route ends with a summary land can settle", () => {
    const { m, q, run } = setup();
    let r = run;
    for (const action of ["ask_who", "sympathise", "pay_less", "to_shrine", "take_coins"]) {
      const s = Q.stepRun(r, q, m, { action, rev: r.rev });
      expect(s.error).toBeUndefined();
      r = s.run;
    }
    expect(r.done).toMatchObject({ ending: "took", finish: "took", gain: 2, spent: 1, coins: 1, minutes: 20 });
    expect(r.log).toHaveLength(5);
    expect(Q.stepRun(r, q, m, { action: "x", rev: 5 }).error).toBe("done");
    const last = Q.stepRun(r, q, m, { action: "take_coins", rev: 4 }); // the final move sent again after a reload
    expect(last.repeat).toBe(true);
    expect(last.receipt).toEqual(r.log[4]);
  });
  test("an entry at 0 health is not read as full health", () => {
    const { run } = setup("toll", { hp: 0 });
    expect(run.entry.hp).toBe(1);
    expect(run.caps.hp).toBe(0);
  });
  test("the runner clamps effects even for a graph that was never checked", () => {
    const { manifest, quest } = tiny();
    manifest.actions.a.out = { done: { coins: 50, hp: -9, xp: 999 } } as any;
    let r = Q.newRun({ ...quest, lang: "en" }, manifest, entryOf());
    for (let i = 0; i < 3; i++) r = Q.stepRun(r, quest, manifest, { action: "a", rev: r.rev }).run;
    expect(r.done).toMatchObject({ gain: 2, hp: -1, xp: 8 });
  });
  test("random play of every plain quest always ends within its limits", () => {
    for (const frame of Object.keys(Q.FRAMES)) {
      for (const size of Q.FRAMES[frame].sizes) {
        for (let n = 0; n < 150; n++) {
          const entry = entryOf({ seed: `p${n}`, purse: n % 3 === 0 ? 0 : 20 + n, M: 20 + (n % 20), hp: 1 + (n % 6), lang: n % 2 ? "uk" : "en" });
          const m = Q.makeManifest(frame, size, entry)!;
          const q = Q.plainQuest(m, entry.lang);
          let r = Q.newRun(q, m, entry);
          const pick = Q.rng(`p${n}`, "pick");
          while (!r.done) {
            const open = Q.choicesAt(r, q, m).filter((c) => !c.locked);
            expect(open.length).toBeGreaterThanOrEqual(2);
            const c = open[Math.floor(pick() * open.length)];
            r = Q.stepRun(r, q, m, { action: c.action, rev: r.rev }).run;
          }
          const caps = Q.capsFor(size, entry);
          expect(r.done.gain).toBeLessThanOrEqual(caps.gain);
          // a failed or half-failed roll may add its small price over the size's limit
          const failed = r.log.filter((x: any) => x.outcome === "miss" || x.outcome === "nobut").length;
          expect(r.done.loss).toBeLessThanOrEqual(caps.loss + failed * Math.max(1, Math.round(caps.loss / 3)));
          expect(r.done.xp).toBeLessThanOrEqual(caps.xp);
          expect(r.entry.hp + r.done.hp).toBeGreaterThanOrEqual(1);
          expect(r.done.coins + r.entry.purse).toBeGreaterThanOrEqual(0);
          expect(r.log.length === 1 || (r.log.length >= caps.decisions[0] && r.log.length <= caps.decisions[1])).toBe(true);
        }
      }
    }
  });
});

describe("sizes and the reward reference", () => {
  test("M is the larger of the benchmark and the disposable coins, at most twice the benchmark", () => {
    expect(Q.rewardRef({ benchmark: 20, purse: 5 })).toBe(20);
    expect(Q.rewardRef({ benchmark: 20, purse: 30 })).toBe(30);
    expect(Q.rewardRef({ benchmark: 20, purse: 300 })).toBe(40);
    expect(Q.rewardRef({ benchmark: 20, purse: 300, reserve: 290 })).toBe(20);
  });
  test("caps keep the retreat floor and the loss share of the disposable coins", () => {
    expect(Q.capsFor("adventure", entryOf({ hp: 1 })).hp).toBe(0);
    expect(Q.capsFor("adventure", entryOf({ purse: 4, M: 20 })).loss).toBe(1);
  });
  test("a size is seeded, follows the weights and hands a missing size's weight down", () => {
    const count = (allowed?: string[], source = "road") => {
      const n: Record<string, number> = {};
      for (let i = 0; i < 4000; i++) {
        const s = Q.pickSize("w", i, source, allowed) as string;
        n[s] = (n[s] || 0) + 1;
      }
      return n;
    };
    expect(Q.pickSize("w", 1, "road")).toBe(Q.pickSize("w", 1, "road"));
    const road = count();
    expect(road.trifle / 4000).toBeGreaterThan(0.75);
    const guild = count(["trifle", "adventure"], "guild");
    expect(guild.matter).toBeUndefined();
    expect(guild.adventure / 4000).toBeGreaterThan(0.6); // 50 + 19.5 of 99.5
    expect(Q.pickSize("w", 1, "road", [])).toBeNull();
  });
});

describe("words over a code graph (variant A)", () => {
  const setup = () => {
    const m = Q.makeManifest("toll", "trifle", entryOf())!;
    return { m, skeleton: Q.plainQuest(m, "uk") };
  };
  test("usable pieces replace the code's words, the rest stay, and the graph is unchanged", () => {
    const { m, skeleton } = setup();
    const raw = JSON.stringify({ scenes: { chain: { text: "  Ланцюг   через міст. ", labels: { haggle: "Поторгуватися", nope: "x", ask_who: "<b>bad</b>" } }, ghost: { text: "Ні." } }, endings: { crossed: "Ви йдете далі.", took: "x".repeat(601) } });
    const r = Q.applyWords(skeleton, raw)!;
    expect(r.worded).toBe(3);
    expect(r.total).toBe(skeleton.scenes.length + skeleton.scenes.reduce((n: number, s: any) => n + s.choices.length, 0) + skeleton.endings.length);
    const strip = (q: any) => q.scenes.map((s: any) => [s.id, s.choices.map((c: any) => [c.action, c.next])]);
    expect(strip(r.quest)).toEqual(strip(skeleton));
    expect(r.quest.scenes[0].text).toBe("Ланцюг через міст.");
    expect(r.quest.scenes[0].choices.find((c: any) => c.action === "haggle").label).toBe("Поторгуватися");
    expect(r.quest.scenes[0].choices.find((c: any) => c.action === "ask_who").label).toBe(skeleton.scenes[0].choices[0].label);
    expect(r.quest.endings.find((e: any) => e.id === "took").text).toBe(skeleton.endings.find((e: any) => e.id === "took").text);
    const checked = Q.checkQuest(r.quest, m, entryOf({ lang: "uk" }));
    expect(checked.errors).toEqual([]);
    expect(checked.quest.lang).toBe("uk");
  });
  test("an answer that is not an object gives null; an object with nothing usable words nothing", () => {
    const { skeleton } = setup();
    expect(Q.applyWords(skeleton, "sure, here are the words")).toBeNull();
    expect(Q.applyWords(skeleton, "[1]")).toBeNull();
    expect(Q.applyWords(skeleton, { scenes: [] })!.worded).toBe(0);
    // a model that copies the code's words back adds nothing (seen live on)
    const copy = { scenes: Object.fromEntries(skeleton.scenes.map((x: any) => [x.id, { text: x.text, labels: Object.fromEntries(x.choices.map((c: any) => [c.action, c.label])) }])), endings: Object.fromEntries(skeleton.endings.map((e: any) => [e.id, e.text])) };
    expect(Q.applyWords(skeleton, copy)!.worded).toBe(0);
  });
});
