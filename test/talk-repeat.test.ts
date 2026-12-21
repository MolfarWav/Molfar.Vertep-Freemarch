// A gesture once per talk (screenshots): an innkeeper opened every reply with "I scrubbed a stubborn
// stain...". The history in the prompt now carries a person's words without their actions, the last actions are named
// apart, and the route drops an action that repeats one of them.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const SCRUB1 = "*I scrubbed a stubborn stain on the wood with a sharp, rhythmic force, never looking up.* \"They're pests.\"";
const SCRUB2 = "*I scrubbed a stubborn stain on the counter with a sharp, rhythmic jerk, my gaze fixed firmly on the wood.* \"The lord counts coins.\"";
const STOP = "*I stopped scrubbing for a moment, the cloth bunching in my fist, then resumed with a harsh scrape.*";

describe("actions in a line", () => {
  test("actions and speech are told apart", () => {
    expect(V.actionsOf(SCRUB1)).toEqual(["I scrubbed a stubborn stain on the wood with a sharp, rhythmic force, never looking up."]);
    expect(V.speechOf(SCRUB1)).toBe("\"They're pests.\"");
    expect(V.speechOf("no action here")).toBe("no action here");
    expect(V.usedActions([{ who: "me", text: "*bows* Hello" }, { who: "them", text: SCRUB1 }, { who: "them", text: SCRUB2 }])).toHaveLength(2);
  });
  test("the same gesture in other words is the same; another gesture is not", () => {
    expect(V.sameAction(V.actionsOf(SCRUB1)[0], V.actionsOf(SCRUB2)[0])).toBe(true);
    expect(V.sameAction(V.actionsOf(STOP)[0], V.actionsOf(STOP)[0])).toBe(true);
    expect(V.sameAction(V.actionsOf(SCRUB1)[0], "I set the mug down and looked at you at last.")).toBe(false);
    expect(V.sameAction("nods", "nods")).toBe(false); // too short to judge
  });
  test("a repeated action is dropped, a new one stays, and the speech is never lost", () => {
    const used = V.actionsOf(STOP);
    expect(V.dropRepeatedAction(`${STOP} "Hate is a strong word."`, used)).toBe("\"Hate is a strong word.\"");
    const fresh = "*I set the rag down and looked up at you.* \"Hate is a strong word.\"";
    expect(V.dropRepeatedAction(fresh, used)).toBe(fresh);
    expect(V.dropRepeatedAction(STOP, used)).toBe(STOP);
    expect(V.dropRepeatedAction(`${STOP} "Fine."`, [])).toBe(`${STOP} "Fine."`);
  });
});

describe("the talk route", () => {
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
    const w: any = L.newWorld({ seed: "talk-repeat", lang: "en" });
    const st = w.state;
    const place = L.placeById(st, st.guild.place);
    st.party.at = [place.x, place.y];
    const p = L.personById(st, (L.meetFolk(st, place.id, "inn:1", "innkeeper") as any).id);
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    host.files.set("saves/w1/grid.json", JSON.stringify(w.grid));
    return { host, p };
  }
  const history = [
    { who: "me", text: "*leans on the bar* What troubles this village?" },
    { who: "them", text: SCRUB1 },
    { who: "me", text: "Can't the lord deal with them?" },
    { who: "them", text: `${STOP} "The lord counts coins."` },
  ];
  test("the prompt carries the words of a person's lines, names the gestures made, and asks for no fixed action", () => {
    const { host, p } = setup();
    call(host, "/voice/w1/talk", { person: p.id, text: "You hate authority.", history }, { reply: "\"Maybe.\"", options: ["a", "b", "c"], tone: "none", land: "flat" });
    const prompt = host.asked.at(-1).messages[1].content as string;
    const talk = prompt.split("Recent talk:\n")[1].split("\nThe player says")[0];
    for (const line of talk.split("\n").filter((x) => x.startsWith("THEM:"))) expect(line).not.toContain("*");
    expect(talk).toContain("They're pests");
    expect(talk).toContain("*leans on the bar*"); // the player's own line stays as written
    expect(prompt).toContain("Gestures you already made in this talk");
    expect(prompt).toContain("stopped scrubbing");
    expect(prompt).toContain("only if it adds something");
    expect(prompt).not.toContain("a short action or two of yours");
  });
  test("a reply that repeats a gesture comes back without it", () => {
    const { host, p } = setup();
    const out = call(host, "/voice/w1/talk", { person: p.id, text: "You hate authority.", history }, { reply: `${STOP} "Hate is a strong word."`, options: ["a", "b", "c"], tone: "none", land: "flat" });
    expect(out.json.reply).toBe("\"Hate is a strong word.\"");
  });
  test("a first reply has no list of gestures", () => {
    const { host, p } = setup();
    call(host, "/voice/w1/talk", { person: p.id, text: "Hello.", history: [] }, { reply: "\"Evening.\"", options: ["a", "b", "c"], tone: "none", land: "flat" });
    expect(host.asked.at(-1).messages[1].content).not.toContain("Gestures you already made");
  });
});
