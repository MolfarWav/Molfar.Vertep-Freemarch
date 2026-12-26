// Fill empty: the model proposes the blank fields of a person's card as a draft; only an accept writes the card.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

// The stand-in host and the two-pass runner of test/land-routes.test.ts: pass A must write nothing.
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
    const before = JSON.stringify([...host.files.entries()]);
    const out = L.handleRoute(req, host) ?? V.handleRoute(req, host);
    if (!out || !out.__llmPending) return out;
    expect(JSON.stringify([...host.files.entries()])).toBe(before);
    const p = host.llm.pending;
    host.asked.push(p.req);
    host.llm.results = { [p.key]: answer ? answer(p.req) : { text: "", model: "error", error: "no model" } };
  }
  throw new Error("the route kept asking");
}
const json = (o: any) => ({ text: "```json\n" + JSON.stringify(o) + "\n```", model: "fake" });
function world(host: any) {
  const r = call(host, "POST", "/land/saves", { seed: "fill", lang: "en" });
  expect(r.status).toBe(201);
  const st = r.json.state;
  const p = st.people.find((n: any) => n.ties.length && n.place) ?? st.people[0];
  const words = { v: 1, province: { name: "Marchland", blurb: "A border province." }, places: {}, people: { [p.id]: { name: "Hale Brandt" } }, band: null };
  host.files.set("saves/w1/words.json", JSON.stringify(words));
  return { st, p };
}
const wordsOf = (host: any) => JSON.parse(host.files.get("saves/w1/words.json")!);
const fillsOf = (host: any) => JSON.parse(host.files.get("saves/w1/fills.json")!);
const ALL = { look: "Broad and sunburnt.", manner: "Patient.", wants: "A good harvest.", fears: "A dry summer.", speech: "slow and warm", backstory: "Grew up by the river.", secret: "Owes money." };

describe("Fill empty: the draft", () => {
  test("asks for the blank fields only, files a draft and leaves the card alone", () => {
    const host = fakeHost();
    const { p } = world(host);
    const before = host.files.get("saves/w1/words.json");
    const r = call(host, "POST", "/voice/w1/fill", { person: p.id }, () => json(ALL));
    expect(r.json.draft.fields).toEqual({ look: ALL.look, manner: ALL.manner, wants: ALL.wants, fears: ALL.fears, speech: ALL.speech, backstory: ALL.backstory });
    expect(r.json.draft.fields.secret).toBeUndefined();
    expect(host.files.get("saves/w1/words.json")).toBe(before); // a draft is not the card
    expect(fillsOf(host).drafts[p.id].fields.look).toBe(ALL.look);
    const prompt = host.asked[0].messages[1].content as string;
    expect(prompt).toContain("Hale Brandt");
    expect(prompt).toContain("The secret is never written here");
    expect(prompt.length).toBeLessThanOrEqual(V.BUDGET.fill + 80); // the language line is added after the budget
    expect(host.asked[0].presetParams.temperature).toBe(0.7);
    // asked again with a draft waiting: answered from the file
    call(host, "POST", "/voice/w1/fill", { person: p.id }, () => { throw new Error("must not ask"); });
  });

  test("a field that is already written is not asked for and stays in the prompt as context", () => {
    const host = fakeHost();
    const { p } = world(host);
    const words = wordsOf(host);
    words.people[p.id].card = { look: "Tall and grey.", manner: "Dry.", wants: "Quiet.", secret: "s", speech: "short" };
    host.files.set("saves/w1/words.json", JSON.stringify(words));
    const r = call(host, "POST", "/voice/w1/fill", { person: p.id }, () => json(ALL));
    expect(Object.keys(r.json.draft.fields).sort()).toEqual(["backstory", "fears"]);
    const prompt = host.asked[0].messages[1].content as string;
    expect(prompt).toContain("look: Tall and grey.");
    expect(prompt).not.toContain('"look":');
    // nothing blank: nothing to ask
    words.people[p.id].card = { ...words.people[p.id].card, fears: "x", backstory: "y" };
    host.files.set("saves/w1/words.json", JSON.stringify(words));
    host.files.delete("saves/w1/fills.json");
    expect(call(host, "POST", "/voice/w1/fill", { person: p.id }, () => { throw new Error("must not ask"); }).json).toEqual({ nothing: true });
  });

  test("replies are cut to size and a name the world does not know drops the field", () => {
    const host = fakeHost();
    const { p, st } = world(host);
    const other = st.people.find((n: any) => n.id !== p.id);
    const r = call(host, "POST", "/voice/w1/fill", { person: p.id }, () => json({
      look: "x".repeat(900),
      manner: "Friend of Corvin Ashgrove, who ruled the south.", // a stranger
      wants: `To please ${other.name}.`, // a person of the world: allowed
      fears: "", // empty: dropped
      speech: "short",
      backstory: "Born in Hale's village. Left after the flood.", // "Hale" is the person's own name (case-less use)
      secret: "never",
    }));
    expect(r.json.draft.fields.look.length).toBe(240);
    expect(r.json.draft.fields.manner).toBeUndefined();
    expect(r.json.draft.fields.wants).toContain(other.name);
    expect(r.json.draft.fields.fears).toBeUndefined();
    expect(r.json.draft.fields.backstory).toContain("Left after the flood");
    expect(r.json.draft.fields.secret).toBeUndefined();
  });

  test("a failed, junk or empty answer changes nothing, and a plain request never asks", () => {
    const host = fakeHost();
    const { p } = world(host);
    const before = JSON.stringify([...host.files.entries()]);
    expect(call(host, "POST", "/voice/w1/fill", { person: p.id }).json).toMatchObject({ plain: true, failed: "no model" });
    expect(call(host, "POST", "/voice/w1/fill", { person: p.id }, () => ({ text: "I cannot." })).json.plain).toBe(true);
    expect(call(host, "POST", "/voice/w1/fill", { person: p.id }, () => json({ look: "Meets Corvin Ashgrove." })).json.plain).toBe(true);
    const asks = host.asked.length;
    expect(call(host, "POST", "/voice/w1/fill", { person: p.id, plain: true }).json).toEqual({ plain: true });
    expect(host.asked.length).toBe(asks);
    expect(JSON.stringify([...host.files.entries()])).toBe(before);
    expect(call(host, "POST", "/voice/w1/fill", { person: "nope" }).status).toBe(404);
  });
});

describe("Fill empty: take or drop", () => {
  test("accept writes the blank fields into the card, all or some, and keeps the rest of the draft", () => {
    const host = fakeHost();
    const { p } = world(host);
    call(host, "POST", "/voice/w1/fill", { person: p.id }, () => json(ALL));
    const some = call(host, "POST", "/voice/w1/fill", { person: p.id, step: "accept", fields: ["look", "fears"] });
    expect(some.json.card).toEqual({ look: ALL.look, fears: ALL.fears });
    expect(Object.keys(some.json.draft.fields).sort()).toEqual(["backstory", "manner", "speech", "wants"]);
    expect(wordsOf(host).people[p.id]).toMatchObject({ name: "Hale Brandt", card: { look: ALL.look, fears: ALL.fears } });
    const rest = call(host, "POST", "/voice/w1/fill", { person: p.id, step: "accept" });
    expect(rest.json.draft).toBeNull();
    expect(rest.json.card).toMatchObject({ look: ALL.look, manner: ALL.manner, wants: ALL.wants, fears: ALL.fears, speech: ALL.speech, backstory: ALL.backstory });
    expect(rest.json.card.secret).toBeUndefined();
    expect(fillsOf(host).drafts[p.id]).toBeUndefined();
    expect(call(host, "POST", "/voice/w1/fill", { person: p.id, step: "accept" }).status).toBe(409);
  });

  test("accept never overwrites a field written since the draft was made", () => {
    const host = fakeHost();
    const { p } = world(host);
    call(host, "POST", "/voice/w1/fill", { person: p.id }, () => json(ALL));
    const words = wordsOf(host);
    words.people[p.id].card = { look: "Written meanwhile.", manner: "Kept." };
    host.files.set("saves/w1/words.json", JSON.stringify(words));
    const r = call(host, "POST", "/voice/w1/fill", { person: p.id, step: "accept" });
    expect(r.json.card.look).toBe("Written meanwhile.");
    expect(r.json.card.manner).toBe("Kept.");
    expect(r.json.card.wants).toBe(ALL.wants);
  });

  test("discard drops the draft and the card stays as it was", () => {
    const host = fakeHost();
    const { p } = world(host);
    call(host, "POST", "/voice/w1/fill", { person: p.id }, () => json(ALL));
    const before = host.files.get("saves/w1/words.json");
    expect(call(host, "POST", "/voice/w1/fill", { person: p.id, step: "discard" }).json).toEqual({ draft: null });
    expect(host.files.get("saves/w1/words.json")).toBe(before);
    expect(call(host, "GET", "/voice/w1/fills").json).toEqual({ drafts: {} });
  });

  test("drafts can be read back", () => {
    const host = fakeHost();
    const { p } = world(host);
    expect(call(host, "GET", "/voice/w1/fills").json).toEqual({ drafts: {} });
    call(host, "POST", "/voice/w1/fill", { person: p.id }, () => json(ALL));
    expect(Object.keys(call(host, "GET", "/voice/w1/fills").json.drafts)).toEqual([p.id]);
  });
});

describe("Fill empty: the rest of the card", () => {
  test("a card that only holds accepted fields still gets its model card, and keeps what was taken", () => {
    const host = fakeHost();
    const { p } = world(host);
    call(host, "POST", "/voice/w1/fill", { person: p.id }, () => json({ fears: "Floods.", backstory: "A ferryman's child." }));
    call(host, "POST", "/voice/w1/fill", { person: p.id, step: "accept" });
    expect(wordsOf(host).people[p.id].card).toEqual({ fears: "Floods.", backstory: "A ferryman's child." });
    const r = call(host, "POST", "/voice/w1/card", { person: p.id }, () => json({ look: "Tall.", manner: "Slow.", wants: "Peace.", secret: "Owes money.", speech: "slow", fears: "Fire." }));
    expect(r.json.card).toEqual({ look: "Tall.", manner: "Slow.", wants: "Peace.", secret: "Owes money.", speech: "slow", fears: "Floods.", backstory: "A ferryman's child." });
  });

  test("the talk prompt carries a taken fear and background", () => {
    const host = fakeHost();
    const { p } = world(host);
    call(host, "POST", "/voice/w1/fill", { person: p.id }, () => json(ALL));
    call(host, "POST", "/voice/w1/fill", { person: p.id, step: "accept" });
    call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Hello" }, () => json({ reply: "Well met." }));
    const prompt = host.asked.at(-1).messages[1].content as string;
    expect(prompt).toContain("Fears: A dry summer.");
    expect(prompt).toContain("Background: Grew up by the river.");
    expect(prompt.length).toBeLessThanOrEqual(V.BUDGET.talk + 80);
  });
});

describe("Fill empty: the name check", () => {
  const known = new Set(["hale", "brandt", "marchland", "mara"]);
  test("a capitalised word inside a sentence must be a known name, in any case ending", () => {
    expect(V.strangersIn("Friend of Corvin Ashgrove.", known)).toEqual(["Corvin", "Ashgrove"]);
    expect(V.strangersIn("Works for Hale Brandt and Mara's family.", known)).toEqual([]);
    // the vowel changes in the cases: Двір, Двору; Яблунів, Яблуневі
    expect(V.strangersIn("Повернеться до Сірого Двору, а тоді в Яблуневі.", new Set(["сірий", "двір", "яблунів"]))).toEqual([]);
    expect(V.strangersIn("Повернеться до Старого Броду.", new Set(["сірий", "двір"]))).toEqual(["Старого", "Броду"]);
    expect(V.strangersIn("Cousin of Мара зі Степної.", new Set(["мара", "степна"]))).toEqual([]);
    expect(V.strangersIn("Син Богдана.", new Set(["богдан"]))).toEqual([]);
    expect(V.strangersIn("A cousin in the south. He left in spring.", known)).toEqual([]);
  });
  test("a name that opens two sentences is a stranger too; a common opener or a word also written small is not", () => {
    expect(V.strangersIn("Corvin taught her the sling. Corvin is gone now.", known)).toEqual(["Corvin"]);
    expect(V.strangersIn("Корній навчив її. Корній загинув узимку.", known)).toEqual(["Корній"]);
    expect(V.strangersIn("Mara taught her. Mara is gone now.", known)).toEqual([]);
    expect(V.strangersIn("She sings. She laughs. They stay.", known)).toEqual([]);
    expect(V.strangersIn("Вона співає. Вона сміється.", known)).toEqual([]);
    expect(V.strangersIn("Bread first. Bread always, and bread again.", known)).toEqual([]);
    expect(V.strangersIn("Corvin taught her. He left.", known)).toEqual([]); // once at a start: still slips through
    expect(V.strangersIn("Corvin left. Ask Corvin.", known)).toEqual(["Corvin"]);
  });
  test("the plugin stays inside the sandbox: no Unicode property escapes", async () => {
    const src = await Bun.file("plugins/voice/plugin.js").text();
    expect(src.includes("\\p{")).toBe(false);
  });
});

// Companions, the hero and the soul's words
describe("Fill empty: a companion", () => {
  function hired(host: any) {
    const { st } = world(host);
    const f = st.fighters[0];
    st.party.mates = [{ who: "c1", id: f.id, terms: "member", w: 1, hp: 1, away: null }];
    f.place = null;
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    return { st, f };
  }
  const CARD = { look: "Lean, a scar on the chin.", manner: "Dry and quick.", wants: "A roof of her own.", secret: "Deserted once.", speech: "short, dry" };
  const mate = (f: any) => ({ who: "c1", id: f.id, name: f.name, type: f.fighter.type });
  test("the draft is asked against the companion's own card and written back into it", () => {
    const host = fakeHost();
    const { f } = hired(host);
    call(host, "POST", "/voice/w1/mate", { mate: mate(f) }, () => json(CARD));
    expect(wordsOf(host).party.c1.card).toMatchObject(CARD);
    const r = call(host, "POST", "/voice/w1/fill", { person: f.id }, () => json(ALL));
    expect(Object.keys(r.json.draft.fields).sort()).toEqual(["backstory", "fears"]);
    const prompt = host.asked.at(-1).messages[1].content as string;
    expect(prompt).toContain("Lean, a scar on the chin.");
    expect(prompt).toContain("as a companion");
    expect(prompt.length).toBeLessThanOrEqual(V.BUDGET.fill + 80);
    const got = call(host, "POST", "/voice/w1/fill", { person: f.id, step: "accept" }).json.card;
    expect(got).toMatchObject({ ...CARD, fears: ALL.fears, backstory: ALL.backstory });
    expect(wordsOf(host).party.c1).toMatchObject({ name: f.name, type: f.fighter.type, card: got });
    // the same person in a talk of their own
    expect(wordsOf(host).people[f.id].card).toEqual(got);
  });
  test("someone the hero already talked to keeps their card when they join; a card of taken fields alone is still completed", () => {
    const host = fakeHost();
    const { f } = hired(host);
    const words = wordsOf(host);
    words.people[f.id] = { name: f.name, card: CARD };
    host.files.set("saves/w1/words.json", JSON.stringify(words));
    expect(call(host, "POST", "/voice/w1/mate", { mate: mate(f) }, () => { throw new Error("must not ask"); }).json.card).toEqual(CARD);
    expect(wordsOf(host).party.c1.card).toEqual(CARD);
    const other = fakeHost();
    const { f: g } = hired(other);
    const w2 = wordsOf(other);
    w2.people[g.id] = { name: g.name, card: { fears: "Deep water." } };
    other.files.set("saves/w1/words.json", JSON.stringify(w2));
    expect(call(other, "POST", "/voice/w1/mate", { mate: mate(g) }, () => json(CARD)).json.card).toMatchObject({ ...CARD, fears: "Deep water." });
  });
  const READ = { dominance: "Assertive", confidence: "cocksure", shyness: "bold", patience: "restless", curiosity: "noble", introvert_extrovert: "quiet", cautious_reckless: "daring", secret: "x" };
  test("the temperament words come from closed lists, at a low temperature, and store nothing", () => {
    const host = fakeHost();
    const { f, st } = hired(host);
    const before = JSON.stringify([...host.files.entries()]);
    const r = call(host, "POST", "/voice/w1/soul", { person: f.id }, () => json(READ));
    expect(r.json.temper).toEqual({ dominance: 3, confidence: 4, shyness: 0, patience: 1, introvert_extrovert: 1, cautious_reckless: 3 });
    expect(host.asked.at(-1).presetParams.temperature).toBe(0.3);
    expect((host.asked.at(-1).messages[1].content as string).length).toBeLessThanOrEqual(V.BUDGET.soul + 80);
    expect(JSON.stringify([...host.files.entries()])).toBe(before);
    // too few words from the lists is no reading; a stranger has none asked
    expect(call(host, "POST", "/voice/w1/soul", { person: f.id }, () => json({ dominance: "assertive" })).json.plain).toBe(true);
    expect(call(host, "POST", "/voice/w1/soul", { person: st.people[0].id }).status).toBe(404);
  });
  test("land takes one reading, within its bounds, and the snapshot keeps it", () => {
    const host = fakeHost();
    const { st, f } = hired(host);
    const grid = JSON.parse(host.files.get("saves/w1/grid.json")!);
    const page = JSON.parse(JSON.stringify(st));
    const p = page.fighters[0];
    const was = p.soul;
    expect(Object.keys(V.TEMPER_WORDS).sort()).toEqual([...Object.keys(was.traits), ...Object.keys(was.spectra)].sort());
    for (const l of Object.values(V.TEMPER_WORDS) as string[][]) expect(l.length).toBe(L.RULES.soul.temper.length);
    expect(L.takeTemper(page, page.people[0].id, { dominance: 4 }).ok).toBe(false);
    expect(L.takeTemper(page, f.id, { dominance: 9, luck: 2 }).ok).toBe(false);
    expect(L.takeTemper(page, f.id, { dominance: 4, pessimist_optimist: 0, patience: 2 }).ok).toBe(true); // 2: the story is silent
    const S = L.RULES.soul;
    expect(p.soul.traits.dominance).toBe(Math.min(100, was.traits.dominance + Math.min(S.temperShift, 90 - was.traits.dominance)));
    expect(p.soul.spectra.pessimist_optimist).toBe(Math.max(was.spectra.pessimist_optimist - S.temperShift, 10));
    expect(p.soul.traits.patience).toBe(was.traits.patience);
    expect(L.takeTemper(page, f.id, { dominance: 0 })).toEqual({ ok: false, error: "taken" });
    const kept: any = L.mergeSnapshot(st, page, grid)!;
    expect(kept.fighters[0].temper).toEqual({ dominance: 4, pessimist_optimist: 0, patience: 2 });
    expect(kept.fighters[0].soul).toEqual(p.soul);
    // a later page cannot read it anew, and numbers sent without a reading are not taken
    const again = JSON.parse(JSON.stringify(kept));
    again.fighters[0].temper = { dominance: 0 };
    again.fighters[0].soul.traits.dominance = 1;
    expect((L.mergeSnapshot(kept, again, grid) as any).fighters[0]).toMatchObject({ temper: { dominance: 4 }, soul: p.soul });
  });
});

describe("Fill empty: the hero", () => {
  test("a hero on the road is described by the road so far, and what is written stays", () => {
    const ask = V.heroAsk({ name: "Ada", sex: "f", calling: "witch", lang: "uk", profile: { look: "Grey eyes." }, now: { days: 40, rank: "D", titles: ["the Unbroken", "x".repeat(90)] } });
    expect(ask).toContain("40 days");
    expect(ask).toContain("guild rank D");
    expect(ask).toContain("the Unbroken");
    expect(ask).toContain("Grey eyes.");
    expect(ask).not.toContain("poor and unknown");
    expect(ask).not.toContain('"look",');
    expect(ask.length).toBeLessThanOrEqual(V.BUDGET.hero);
    expect(V.heroAsk({ name: "Ada", calling: "witch" })).toContain("poor and unknown");
  });
});
