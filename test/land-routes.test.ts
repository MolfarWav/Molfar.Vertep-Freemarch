import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

// Copy of the engine's token estimate: MolfarWav/Molfar.Vertep, src/agent/context-budget.ts @ d357db8
// (`estimateTextTokens`, 3.5 chars per token for ASCII, 2 for other alphabets, 1 beyond). Tests only.
function estimateTextTokens(text: string): number {
  let ascii = 0, alphabetic = 0, other = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) ascii++;
    else if (c < 0x2e80) alphabetic++;
    else other++;
  }
  return Math.ceil(ascii / 3.5 + alphabetic / 2 + other / 1);
}

// A stand-in for the engine's host: files in memory, model calls answered between passes.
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
// Runs a route the way the engine does: again from scratch after each model call. Pass A must write nothing.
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
function newSave(host: any, body: any = { seed: "routes", lang: "en" }) {
  const r = call(host, "POST", "/land/saves", body);
  expect(r.status).toBe(201);
  return r.json as { state: any; grid: any };
}
function goodWorld(st: any) {
  return {
    province: { name: "Marchland", blurb: "A border province." },
    places: Object.fromEntries(st.places.map((p: any) => [p.id, { name: `Place ${p.id}`, words: `Words of ${p.id}.` }])),
    people: Object.fromEntries(st.people.map((n: any) => [n.id, { name: `Person ${n.id}`, line: "Stands tall." }])),
    band: { name: "The Greys", line: "They watch." },
  };
}

describe("land routes", () => {
  test("a world is made, listed, read, and deleted", () => {
    const host = fakeHost();
    const w = newSave(host);
    expect(w.state.places.length).toBe(10);
    expect(call(host, "GET", "/land/saves").json.saves[0]).toMatchObject({ id: "w1" });
    const got = call(host, "GET", "/land/saves/w1").json;
    expect(got.state).toEqual(w.state);
    expect(got.grid.rows.length).toBe(L.RULES.h);
    expect(call(host, "POST", "/land/saves", { seed: "other" }).status).toBe(409);
    expect(call(host, "POST", "/land/saves", { seed: "other", replace: true }).status).toBe(201);
    expect(call(host, "DELETE", "/land/saves/w1").status).toBe(200);
    expect(call(host, "GET", "/land/saves/w1").status).toBe(404);
    expect(call(host, "GET", "/land/saves").json.saves).toEqual([]);
  });
  test("camp and lodge routes persist rest and refuse a second rest", () => {
    const host = fakeHost();
    newSave(host);
    const first = call(host, "POST", "/land/saves/w1/camp", { hours: 4 });
    expect(first.status).toBe(200);
    expect(first.json.state.party.rest.kind).toBe("camp");
    expect(call(host, "POST", "/land/saves/w1/lodge").status).toBe(409);
    expect(call(host, "POST", "/land/saves/w1/advance", { minutes: 240 }).json.state.party.rest).toBeNull();
    expect(call(host, "POST", "/land/saves/w1/lodge").json.state.party.rest.kind).toBe("inn");
    const woke = call(host, "POST", "/land/saves/w1/wake");
    expect(woke.status).toBe(200);
    expect(woke.json.state.party.rest).toBeNull();
    expect(woke.json.events.map((e: any) => e.k)).toEqual(["woke"]);
    expect(call(host, "POST", "/land/saves/w1/wake").status).toBe(409);
  });
  test("GET migrates an old save before the page plays or writes it", () => {
    const host = fakeHost();
    newSave(host);
    const old = JSON.parse(host.files.get("saves/w1/state.json")!);
    delete old.party.xp; delete old.party.level; delete old.party.skills;
    delete old.guild.nextPostDay; delete old.guild.quietReason;
    old.party.pts = 5;
    old.people[0].met = old.people[1].met = true;
    host.files.set("saves/w1/state.json", JSON.stringify(old));
    const loaded = call(host, "GET", "/land/saves/w1").json.state;
    expect(loaded.guild.nextPostDay).toBe(0);
    expect(loaded.guild.quietReason).toBeNull();
    expect(loaded.party.xp).toBe(5 * L.RULES.xpLegacyPerContract);
    expect(loaded.party.level).toBeGreaterThan(1);
    expect(loaded.people[0].xpMet).toBe(true);
    expect(Number.isFinite(L.fightOdds(loaded, 6).full)).toBe(true);
    L.advance(loaded, call(host, "GET", "/land/saves/w1").json.grid, 0);
    expect(loaded.party.xp).toBe(5 * L.RULES.xpLegacyPerContract);
    loaded.pause = { kind: "beasts", strength: 1, t: loaded.clock.t, terrain: "." };
    const fight = L.resolve(loaded, call(host, "GET", "/land/saves/w1").json.grid, "fight");
    expect(Number.isFinite(fight.result.fight.total)).toBe(true);
    expect(loaded.party.xp).toBeGreaterThanOrEqual(5 * L.RULES.xpLegacyPerContract);
    expect(call(host, "PUT", "/land/saves/w1/state", { state: loaded }).status).toBe(200);
    expect(call(host, "GET", "/land/saves/w1").json.state.party.xp).toBe(loaded.party.xp);
  });
  test("GET opens an empty ledger at the purse of an old save", () => {
    const host = fakeHost();
    newSave(host);
    const old = JSON.parse(host.files.get("saves/w1/state.json")!);
    delete old.ledger;
    old.party.purse = 73;
    host.files.set("saves/w1/state.json", JSON.stringify(old));
    const loaded = call(host, "GET", "/land/saves/w1").json.state;
    expect(loaded.ledger.opening).toBe(73);
    expect(loaded.ledger.in.contract).toBe(0);
    expect(call(host, "PUT", "/land/saves/w1/state", { state: loaded }).status).toBe(200);
    expect(call(host, "GET", "/land/saves/w1").json.state.ledger).toEqual(loaded.ledger);
  });
  test("settle resolves a saved refusal once without pausing the world", () => {
    const host = fakeHost(); const w = newSave(host);
    const raw = JSON.parse(JSON.stringify(w.state));
    const c = raw.guild.board[0];
    c.done = true; c.taken = false; c.refused = "broke"; c.pay = { kind: "coins", coins: c.reward };
    expect(call(host, "PUT", "/land/saves/w1/state", { state: raw }).status).toBe(200);
    const settled = call(host, "POST", "/land/saves/w1/settle", { contract: c.id, choice: "half" });
    expect(settled.status).toBe(200);
    expect(settled.json.state.party.purse).toBe(raw.party.purse + Math.ceil(c.reward / 2));
    expect(settled.json.state.pause).toBeNull();
    expect(call(host, "POST", "/land/saves/w1/settle", { contract: c.id, choice: "half" }).status).toBe(409);
  });
  test("living route stores the next preference without charging immediately", () => {
    const host = fakeHost(); const w = newSave(host);
    const result = call(host, "POST", "/land/saves/w1/living", { level: "comfortable" });
    expect(result.status).toBe(200);
    expect(result.json.state.party.living).toMatchObject({ level: "modest", next: "comfortable" });
    expect(result.json.state.party.purse).toBe(w.state.party.purse);
    expect(call(host, "GET", "/land/saves/w1").json.state.party.living.next).toBe("comfortable");
    expect(call(host, "POST", "/land/saves/w1/living", { level: "invalid" }).status).toBe(409);
  });
  test("a bad id and a bad method are refused", () => {
    const host = fakeHost();
    expect(call(host, "POST", "/land/saves", { id: "../x" }).status).toBe(400);
    newSave(host);
    expect(call(host, "PATCH", "/land/saves/w1").status).toBe(405);
    expect(call(host, "GET", "/land/saves/w1/nothing").status).toBe(405);
    expect(call(host, "POST", "/land/saves/w1/nothing").status).toBe(404);
    expect(call(host, "GET", "/elsewhere")).toBeNull();
  });
  test("a snapshot is stored through the clamping door", () => {
    const host = fakeHost();
    const w = newSave(host);
    const st = JSON.parse(JSON.stringify(w.state));
    st.clock.t = 500;
    st.party.purse = 1e12;
    st.places[0].x = 1;
    const r = call(host, "PUT", "/land/saves/w1/state", { state: st });
    expect(r.status).toBe(200);
    const back = call(host, "GET", "/land/saves/w1").json.state;
    expect(back.clock.t).toBe(500);
    expect(back.party.purse).toBe(1e6);
    expect(back.places[0].x).toBe(w.state.places[0].x);
    expect(call(host, "PUT", "/land/saves/w1/state", {}).status).toBe(400);
  });
  test("the resolve and restart routes: toEnd kills, restart starts a new party, restart refuses a living one", () => {
    const host = fakeHost();
    const w = newSave(host);
    expect(call(host, "POST", "/land/saves/w1/restart").status).toBe(409);
    const st = JSON.parse(host.files.get("saves/w1/state.json")!);
    st.pause = { kind: "band", t: st.clock.t };
    st.party.sheet.attrs.mig = st.party.sheet.attrs.agi = -80; // a snapshot clamps attributes to 1..10, so the stored file is edited directly
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    const out = call(host, "POST", "/land/saves/w1/resolve", { choice: "fight", toEnd: true });
    expect(out.status).toBe(200);
    expect(out.json.state.dead).not.toBeNull();
    expect(call(host, "POST", "/land/saves/w1/advance", { minutes: 60 }).json.used).toBe(0);
    expect(call(host, "POST", "/land/saves/w1/travel", { x: 1, y: 1 }).status).toBe(409);
    const back = call(host, "POST", "/land/saves/w1/restart");
    expect(back.status).toBe(200);
    expect(back.json.state.dead).toBeNull();
    expect(back.json.state.party.xp).toBe(0);
    void w;
  });
  test("the reserve path runs the same rules on the plugin's side: travel, advance, resolve, take", () => {
    const host = fakeHost();
    const w = newSave(host);
    const v = w.state.places.find((p: any) => p.kind === "village");
    const tr = call(host, "POST", "/land/saves/w1/travel", { x: v.x, y: v.y });
    expect(tr.json.minutes).toBeGreaterThan(0);
    // fog: a water cell the party has not seen is accepted as a destination (the route is an estimate)
    const water = w.grid.rows.flatMap((r: string, y: number) => [...r].map((c, x) => [c, x, y] as const)).find((c: any) => c[0] === "w" && !L.isSeen(w.state, c[1], c[2]))!;
    expect(water).toBeDefined();
    const fogHost = fakeHost();
    newSave(fogHost);
    expect(call(fogHost, "POST", "/land/saves/w1/travel", { x: water[1], y: water[2] }).status).toBe(200);
    const adv = call(host, "POST", "/land/saves/w1/advance", { minutes: 600 });
    expect(adv.json.used).toBe(600);
    expect(adv.json.state.clock.t).toBe(600);
    expect(call(host, "POST", "/land/saves/w1/resolve", { choice: "pay" }).status).toBe(409);
    const c = w.state.guild.board[0];
    expect(call(host, "POST", "/land/saves/w1/take", { contract: c.id }).status).toBe(409); // the party is away from the guild
    // the same walk through the pure functions ends in the same state
    const again = L.newWorld({ seed: "routes", lang: "en" });
    L.travelTo(again.state, again.grid, v.x, v.y);
    L.advance(again.state, again.grid, 600);
    expect(adv.json.state).toEqual(JSON.parse(JSON.stringify(again.state)));
  });
});

describe("voice routes", () => {
  test("the world's words: one call, cleaned, kept; the plain world is untouched", () => {
    const host = fakeHost();
    const w = newSave(host);
    const r = call(host, "POST", "/voice/w1/world", { direction: "a poor northern march" }, () => json(goodWorld(w.state)));
    expect(host.asked.length).toBe(1);
    expect(host.asked[0].messages[1].content).toContain("a poor northern march");
    expect(r.json.words.province.name).toBe("Marchland");
    expect(r.json.words.places.p1.name).toBe("Place p1");
    expect(JSON.parse(host.files.get("saves/w1/state.json")!)).toEqual(w.state);
    // asked again: answered from the file, no new call
    call(host, "POST", "/voice/w1/world", {}, () => { throw new Error("must not ask"); });
    expect(call(host, "GET", "/voice/w1/words").json.province.name).toBe("Marchland");
  });
  test("a card written while the world's words were on their way stays", () => {
    const host = fakeHost();
    const w = newSave(host);
    const id = w.state.people[0].id, card = { look: "Tall.", manner: "Calm." };
    host.files.set("saves/w1/words.json", JSON.stringify({ v: 1, province: null, places: {}, people: { [id]: { card } }, band: null, party: { c1: { name: "Ada", card } } }));
    const r = call(host, "POST", "/voice/w1/world", {}, () => json(goodWorld(w.state)));
    expect(r.json.words.province.name).toBe("Marchland");
    expect(r.json.words.people[id].card).toEqual(card);
    expect(call(host, "GET", "/voice/w1/words").json.party.c1.card).toEqual(card);
  });
  test("names and texts are cut, unknown ids dropped, a thin answer is refused", () => {
    const host = fakeHost();
    const w = newSave(host);
    const g: any = goodWorld(w.state);
    g.places.p1.name = "x".repeat(400);
    g.places.zzz = { name: "Ghost" };
    const r = call(host, "POST", "/voice/w1/world", {}, () => json(g));
    expect(r.json.words.places.p1.name.length).toBe(50);
    expect(r.json.words.places.zzz).toBeUndefined();
    const host2 = fakeHost();
    newSave(host2);
    const thin = call(host2, "POST", "/voice/w1/world", {}, () => json({ province: { name: "A" }, places: {} }));
    expect(thin.json.plain).toBe(true);
    expect(host2.files.has("saves/w1/words.json")).toBe(false);
  });
  test("every failure falls back to plain: no model, junk, a cut-off answer, and the plain flag", () => {
    const host = fakeHost();
    newSave(host);
    expect(call(host, "POST", "/voice/w1/world", {}).json).toMatchObject({ plain: true, failed: "no model" });
    expect(call(host, "POST", "/voice/w1/world", {}, () => ({ text: "I cannot do that." })).json.plain).toBe(true);
    const asks = host.asked.length;
    expect(call(host, "POST", "/voice/w1/world", { plain: true }).json).toEqual({ plain: true });
    expect(call(host, "POST", "/voice/w1/card", { person: "n1", plain: true }).json).toEqual({ plain: true });
    expect(call(host, "POST", "/voice/w1/talk", { person: "n1", text: "hi", plain: true }).json).toEqual({ plain: true });
    expect(host.asked.length).toBe(asks);
  });
  test("a cut-off answer keeps what was finished (the loose reader)", () => {
    const host = fakeHost();
    const w = newSave(host);
    const g = JSON.stringify(goodWorld(w.state));
    const r = call(host, "POST", "/voice/w1/world", {}, () => ({ text: g.slice(0, g.indexOf('"people"') - 2) }));
    expect(r.json.words.province.name).toBe("Marchland");
    expect(Object.keys(r.json.words.places).length).toBe(10);
  });
  test("a card is written once and kept beside the world's words", () => {
    const host = fakeHost();
    const w = newSave(host);
    call(host, "POST", "/voice/w1/world", {}, () => json(goodWorld(w.state)));
    const card = { look: "Tall.", manner: "Slow.", wants: "Peace.", secret: "Owes money.", speech: "slow, dry" };
    const r = call(host, "POST", "/voice/w1/card", { person: "n3" }, () => json(card));
    expect(r.json.card).toEqual(card);
    expect(host.asked[host.asked.length - 1].messages[1].content).toContain("Person: Person n3");
    expect(call(host, "POST", "/voice/w1/card", { person: "n3" }, () => { throw new Error("must not ask"); }).json.card).toEqual(card);
    expect(call(host, "GET", "/voice/w1/words").json.people.n3).toMatchObject({ name: "Person n3", card });
    expect(call(host, "POST", "/voice/w1/card", { person: "nope" }).status).toBe(404);
    expect(call(host, "POST", "/voice/w1/card", { person: "n4", again: true }, () => json({ look: "" })).json.plain).toBe(true);
  });
  test("guildmaster prompt excludes completed jobs", () => {
    const host = fakeHost();
    const { state } = call(host, "POST", "/land/saves", { seed: "board" }).json;
    const master = state.people.find((p: any) => p.role === "guildmaster");
    state.guild.board = [{ kind: "finished", rank: "F", target: state.guild.place, taken: false, done: true }, { kind: "openwork", rank: "F", target: state.guild.place, taken: false, done: false }];
    host.files.set("saves/w1/state.json", JSON.stringify(state));
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "work" }, () => json({ reply: "yes" }));
    const prompt = host.asked.at(-1).messages[1].content;
    expect(prompt).toContain("openwork");
    expect(prompt).not.toContain("finished");
  });
  test("the hero's profile works before a save, writes only empty fields and fails plainly", () => {
    const host = fakeHost();
    const full = { look: "a", manner: "b", wants: "c", backstory: "d" };
    expect(call(host, "POST", "/voice/w1/hero", { calling: "hunter", profile: full }).json).toEqual({ plain: true });
    expect(host.asked).toHaveLength(0);
    const got = call(host, "POST", "/voice/w1/hero", { name: "Ada", sex: "f", calling: "hunter", lang: "uk", profile: { look: "a" } }, () => json({ look: "no", manner: "Тиха.", wants: "Дім.", backstory: "З лісу." })).json;
    expect(got).toEqual({ profile: { manner: "Тиха.", wants: "Дім.", backstory: "З лісу." } });
    expect(host.asked[0].messages[1].content).toContain("Ukrainian");
    expect(call(host, "POST", "/voice/w1/hero", { calling: "hunter" }, () => ({ text: "oops" })).json.plain).toBe(true);
    expect(call(host, "POST", "/voice/w1/hero", { calling: "hunter" }).json.plain).toBe(true);
    expect([...host.files.keys()].filter((k) => k !== "talk-presets.json")).toHaveLength(0);
  });
  test("restart takes the hero made after the fall", () => {
    const host = fakeHost();
    newSave(host);
    const st = JSON.parse(host.files.get("saves/w1/state.json") as string);
    expect(call(host, "POST", "/land/saves/w1/restart", { hero: { name: "Bo", calling: "peddler" } }).status).toBe(409);
    st.dead = { t: st.clock.t };
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    const r = call(host, "POST", "/land/saves/w1/restart", { hero: { name: "Bo", sex: "m", calling: "peddler", points: { pre: 9 } } });
    expect(r.status).toBe(200);
    expect(r.json.state.party).toMatchObject({ name: "Bo", calling: "peddler", purse: L.RULES.purse + L.RULES.calling.peddlerCoins });
    expect(r.json.state.party.sheet.attrs.pre).toBe(L.RULES.sheet.startAttrMax);
    expect(JSON.parse(host.files.get("saves/index.json") as string).saves[0]).toMatchObject({ hero: "Bo", calling: "peddler" });
  });
  test("shape works before a save, clamps replies and fails plainly", () => {
    const host = fakeHost();
    expect(call(host, "POST", "/voice/w1/shape", { direction: "" }).json).toEqual({ plain: true });
    expect(host.asked).toHaveLength(0);
    const raw = { mountains: "many", mountainSide: "n", water: "sea", waterSide: "center" };
    expect(call(host, "POST", "/voice/w1/shape", { direction: "coast" }, () => json(raw)).json.shape).toEqual(L.cleanShape(raw));
    expect(call(host, "POST", "/voice/w1/shape", { direction: "coast" }, () => ({ text: "oops" })).json.plain).toBe(true);
    expect(call(host, "POST", "/voice/w1/shape", { direction: "coast" }).json.plain).toBe(true);
    expect(host.asked[0].messages[1].content.length).toBeLessThan(1300);
    for (const input of [null, {}, raw, { water: "lake", waterSide: "n", mountainSide: "n" }, { hills: "bad" }]) expect(V.cleanShape(input)).toEqual(L.cleanShape(input));
    expect(V.SHAPE).toEqual(L.SHAPE);
  });
  test("saved shape is clamped, deterministic and old grids load", () => {
    const host = fakeHost();
    const shape = { water: "sea", waterSide: "center", forest: "dense" };
    const a = newSave(host, { seed: "shape-route", shape });
    expect(a.grid.shape).toEqual(L.cleanShape(shape));
    expect(call(host, "GET", "/land/saves/w1").json.grid.shape).toEqual(a.grid.shape);
    const b = call(host, "POST", "/land/saves", { seed: "shape-route", shape, replace: true }).json;
    expect(b.grid).toEqual(a.grid);
    delete b.grid.shape;
    host.files.set("saves/w1/grid.json", JSON.stringify(b.grid));
    expect(call(host, "GET", "/land/saves/w1").status).toBe(200);
  });
  test("a talk: what was said is kept for the next one, and summed up on close", () => {
    const host = fakeHost();
    newSave(host);
    const say = (talk: string, text: string, reply: string, see?: (p: string) => void) =>
      call(host, "POST", "/voice/w1/talk", { person: "n3", text, talk, history: [] }, (req) => {
        see?.(req.messages[1].content);
        return json({ reply });
      });
    say("a", "I will find your goat", "Bless you");
    // closed without a recap call: the next talk carries the plain line
    say("b", "Hello again", "Well met", (p) => expect(p).toContain('the player said "I will find your goat"'));
    say("b", "Any news?", "None");
    // closed with one: two exchanges, so the model sums it up
    const r = call(host, "POST", "/voice/w1/recap", { person: "n3", talk: "b" }, () => json({ recap: "The player greeted me and asked for news.", known: "A traveller who promised to find my goat." }));
    expect(r.json.recap).toBe("The player greeted me and asked for news.");
    expect(call(host, "POST", "/voice/w1/recap", { person: "n3", talk: "a" }).json.recap).toBe('the player said "I will find your goat", you answered "Bless you"');
    say("c", "Back again", "So you are", (p) => {
      expect(p).toContain("What you know of this player: A traveller who promised to find my goat.");
      expect(p).toContain("The player greeted me and asked for news.");
      expect(p).toContain("I will find your goat");
    });
    // one exchange needs no model
    expect(call(host, "POST", "/voice/w1/recap", { person: "n3", talk: "c" }, () => { throw new Error("no call expected"); }).json.recap).toContain("Back again");
    const view = call(host, "POST", "/voice/w1/recap", { person: "n3", view: true }).json;
    expect(view).toMatchObject({ known: "A traveller who promised to find my goat.", notes: [] });
    // the test window also shows what the talk prompt gets
    expect(view.relation).toContain("How you stand with them");
    expect(Array.isArray(view.lore)).toBe(true);
    expect(Array.isArray(view.recall)).toBe(true);
  });
  test("plain talk recaps use the Ukrainian world's language", () => {
    const host = fakeHost();
    newSave(host, { seed: "routes", lang: "uk" });
    const route = "/voice/w1";
    const say = (talk: string, text: string, checkPrompt?: (prompt: string) => void) =>
      call(host, "POST", `${route}/talk`, { person: "n3", text, talk, history: [] }, (req) => {
        checkPrompt?.(req.messages[1].content);
        return json({ reply: "Гаразд" });
      });
    const recap = (talk: string, answer?: () => any) =>
      call(host, "POST", `${route}/recap`, { person: "n3", talk }, answer).json.recap;

    say("first", "Пошукаю");
    expect(recap("first", () => { throw new Error("no call expected"); }))
      .toBe("слова гравця: «Пошукаю»; твоя відповідь: «Гаразд»");

    say("interrupted", "Спробую ще");
    say("next", "Привіт", (prompt) => expect(prompt).toContain("слова гравця: «Спробую ще»"));
    say("next", "Я повернувся");
    expect(recap("next")).toBe("слова гравця: «Я повернувся»; твоя відповідь: «Гаразд»");
  });
  test("a talk: the reply is cut to size and the last lines are kept for the next exchange", () => {
    const host = fakeHost();
    newSave(host);
    const r1 = call(host, "POST", "/voice/w1/talk", { person: "n3", text: "Any work?", topic: "work" }, () => json({ reply: "Take the board. ".repeat(50) }));
    expect(r1.json.reply.length).toBeLessThanOrEqual(600);
    const r2 = call(host, "POST", "/voice/w1/talk", { person: "n3", text: "And the road?" }, (req) => {
      expect(req.messages[1].content).toContain("PLAYER: Any work?");
      return json({ reply: "Dangerous." });
    });
    expect(r2.json.reply).toBe("Dangerous.");
    expect(JSON.parse(host.files.get("saves/w1/talks/n3.json")!).length).toBe(4);
    expect(call(host, "POST", "/voice/w1/talk", { person: "n3", text: "" }).status).toBe(400);
    expect(call(host, "POST", "/voice/w1/talk", { person: "n3", text: "hi" }, () => json({ reply: "" })).json.plain).toBe(true);
  });
  test("an encounter is worded only while something is happening", () => {
    const host = fakeHost();
    const w = newSave(host);
    expect(call(host, "POST", "/voice/w1/encounter", {}).status).toBe(409);
    const st = JSON.parse(host.files.get("saves/w1/state.json")!);
    st.pause = { kind: "band", t: 100 };
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    const r = call(host, "POST", "/voice/w1/encounter", {}, () => json({ scene: "They step out.", line: "Toll." }));
    expect(r.json).toEqual({ scene: "They step out.", line: "Toll." });
    expect(w.state.band.leader).toBeTruthy();
  });
});

describe("voice facts", () => {
  test("worded names and plain fallbacks reach every relevant prompt", () => {
    const host = fakeHost();
    const { state } = newSave(host);
    const p = state.people.find((n: any) => n.ties.length);
    const tied = state.people.find((n: any) => n.id === p.ties[0].to);
    const capture = () => host.asked[host.asked.length - 1].messages[1].content as string;
    const ask = (route: string, body: any) => call(host, "POST", `/voice/w1/${route}`, body, () => json({}));
    ask("card", { person: p.id });
    expect(capture()).toContain(tied.name);
    ask("talk", { person: p.id, text: "Hello" });
    expect(capture()).toContain(p.name);
    const words = goodWorld(state);
    host.files.set("saves/w1/words.json", JSON.stringify(words));
    ask("card", { person: p.id });
    expect(capture()).toContain(words.people[tied.id].name);
    expect(capture()).not.toContain(tied.name);
    ask("talk", { person: p.id, text: "Hello" });
    expect(capture()).toContain(words.people[p.id].name);
    expect(capture()).not.toContain(p.name);
    for (const kind of ["band", "raid", "traveller"]) {
      state.pause = kind === "raid" ? { kind, place: state.places[0].id } : { kind, person: p.id };
      host.files.set("saves/w1/state.json", JSON.stringify(state));
      ask("encounter", {});
      const prompt = capture();
      if (kind === "band") {
        const leader = state.people.find((n: any) => n.id === state.band.leader);
        expect(prompt).toContain(words.people[leader.id].name);
        expect(prompt).toContain(words.band.name);
        expect(prompt).not.toContain(leader.name);
        expect(prompt).not.toContain(state.band.name);
      } else if (kind === "raid") {
        expect(prompt).toContain(words.places[state.places[0].id].name);
        expect(prompt).not.toContain(state.places[0].name);
      } else {
        expect(prompt).toContain(words.people[p.id].name);
        expect(prompt).not.toContain(p.name);
      }
      host.files.delete("saves/w1/words.json");
      ask("encounter", {});
      expect(capture()).toContain(kind === "band" ? state.band.name : kind === "raid" ? state.places[0].name : p.name);
      host.files.set("saves/w1/words.json", JSON.stringify(words));
    }
  });
  test("time, open jobs and local road facts are supplied", () => {
    const host = fakeHost();
    const { state } = newSave(host);
    const master = state.people.find((n: any) => n.role === "guildmaster");
    const words = goodWorld(state);
    host.files.set("saves/w1/words.json", JSON.stringify(words));
    state.guild.board = [{ kind: "carry", rank: "E", target: state.places[0].id, taken: false }, { kind: "clear", rank: "B", target: state.places[1].id, taken: true }];
    const home = state.places.find((p: any) => p.id === master.place);
    state.band.at = [home.x, home.y];
    const ask = (route: string, body: any) => { call(host, "POST", `/voice/w1/${route}`, body, () => json({})); return host.asked.at(-1).messages[1].content as string; };
    for (const [hour, word] of [[4, "night"], [5, "dawn"], [7, "morning"], [12, "noon"], [13, "afternoon"], [18, "evening"], [21, "night"]] as const) {
      state.clock.t = ((hour + 24 - 6) % 24) * 60;
      state.pause = { kind: "beasts" };
      host.files.set("saves/w1/state.json", JSON.stringify(state));
      const prompt = ask("talk", { person: master.id, text: "road" });
      expect(prompt).toContain(`Time: ${word}`);
      expect(prompt).toContain(`carry, rank E, ${words.places[state.places[0].id].name}`);
      expect(prompt).not.toContain("clear, rank B");
      expect(prompt).toContain("band was seen nearby");
      expect(ask("encounter", {})).toContain(`time: ${word}`);
    }
    state.band.at = [home.x + 9, home.y];
    host.files.set("saves/w1/state.json", JSON.stringify(state));
    expect(ask("talk", { person: master.id, text: "дорога" })).toContain("No one has seen the raider band");
    master.place = null;
    host.files.set("saves/w1/state.json", JSON.stringify(state));
    expect(ask("talk", { person: master.id, text: "road" })).not.toContain("the roads are");
  });
  test("the copies of land's time and danger rules match land", () => {
    for (let t = 0; t < 1440 * 2; t += 30) {
      const hour = L.clockOf(t).hour;
      const night = hour >= L.RULES.nightStart || hour < L.RULES.nightEnd;
      expect(V.timeOfDay(t) === "night").toBe(night);
    }
    for (const seed of ["c1", "c2", "c3"]) {
      const { state, grid } = L.newWorld(seed, "en");
      for (let y = -1; y <= grid.rows.length; y += 3) for (let x = -1; x <= grid.w; x += 3) expect(V.dangerAt(state, grid, x, y)).toBe(L.dangerAt(state, grid, x, y));
    }
  });
  test("road facts look past the place itself and differ between places", () => {
    const seen = new Set<string>();
    for (const seed of ["d1", "d2", "d3", "d4", "d5", "d6"]) {
      const { state, grid } = L.newWorld(seed, "en");
      for (const p of state.places) {
        expect(L.dangerAt(state, grid, p.x, p.y) === 0 || !["town", "village"].includes(p.kind)).toBe(true);
        const r = V.roadDanger(state, grid, p.x, p.y);
        seen.add(`${r.road}/${r.wild}`);
        expect(r.wild).toBeGreaterThanOrEqual(0);
      }
    }
    expect(seen.size).toBeGreaterThan(1);
  });
  test("talk history keeps whole lines and card fields are cut at a word", () => {
    const host = fakeHost();
    const { state } = newSave(host);
    const master = state.people.find((n: any) => n.role === "guildmaster");
    const long = "word ".repeat(60).trim();
    host.files.set("saves/w1/words.json", JSON.stringify({ people: { [master.id]: { name: master.name, card: { look: `${long}.`, manner: "Plain.", wants: "Coins.", speech: "short" } } } }));
    const history = Array.from({ length: 6 }, (_, i) => ({ who: i % 2 ? "them" : "me", text: `line ${i} ${"x".repeat(250)}` }));
    call(host, "POST", "/voice/w1/talk", { person: master.id, text: "Hello", history }, () => json({}));
    const prompt = host.asked.at(-1).messages[1].content as string;
    const talk = prompt.split("Recent talk:\n")[1].split("\nThe player says")[0];
    for (const line of talk.split("\n")) expect(line).toMatch(/^(PLAYER|THEM): line \d/);
    expect(prompt).toMatch(/Look: (word )+word…/);
    expect(prompt).not.toContain("..");
    expect(prompt).toContain("Manner: Plain. Wants: Coins. Speech: short.");
    expect(prompt).toContain("polite plural");
  });
  test("encounters name the companions, no gender and no dates", () => {
    const host = fakeHost();
    const { state } = newSave(host);
    for (const pause of [{ kind: "band" }, { kind: "raid", place: state.places[0].id }, { kind: "beasts" }, { kind: "traveller", person: state.people[0].id }]) {
      state.pause = pause;
      host.files.set("saves/w1/state.json", JSON.stringify(state));
      call(host, "POST", "/voice/w1/encounter", {}, () => json({}));
      const prompt = host.asked.at(-1).messages[1].content as string;
      expect(prompt).not.toContain("lone");
      expect(prompt).toContain("two companions");
      expect(prompt).toContain("gender is unknown");
      expect(prompt).toContain("Do not name dates");
    }
  });
  test("an empty party is a lone traveller in every encounter, never the old archer and mage", () => {
    const host = fakeHost();
    const { state } = newSave(host);
    state.party.mates = [];
    for (const pause of [{ kind: "band" }, { kind: "raid", place: state.places[0].id }, { kind: "beasts" }, { kind: "traveller", person: state.people[0].id }]) {
      state.pause = pause;
      host.files.set("saves/w1/state.json", JSON.stringify(state));
      call(host, "POST", "/voice/w1/encounter", {}, () => json({}));
      const prompt = host.asked.at(-1).messages[1].content as string;
      expect(prompt).toContain("lone traveller with no companions");
      expect(prompt).not.toMatch(/archer|mage|two companions/);
    }
  });
});

describe("prompt budgets", () => {
  test("the largest prompt of each call stays inside its budget, measured in tokens", () => {
    let worst = { world: 0, card: 0, talk: 0, encounter: 0 };
    for (const lang of ["en", "uk"]) {
      for (let i = 0; i < 12; i++) {
        const host = fakeHost();
        newSave(host, { seed: `b${i}`, lang });
        const direction = "Північний край, бідний, жорстокий. ".repeat(20);
        const asks: Record<string, string> = {};
        const grab = (req: any) => { asks[req.key || "x"] = req.messages[1].content; return json({}); };
        call(host, "POST", "/voice/w1/world", { direction }, grab);
        worst.world = Math.max(worst.world, host.asked[host.asked.length - 1].messages[1].content.length);
        call(host, "POST", "/voice/w1/card", { person: "n1" }, grab);
        worst.card = Math.max(worst.card, host.asked[host.asked.length - 1].messages[1].content.length);
        const state = JSON.parse(host.files.get("saves/w1/state.json")!);
        const master = state.people.find((p: any) => p.role === "guildmaster");
        state.guild.board = Array.from({ length: 12 }, () => ({ kind: "carry", rank: "E", target: state.places[0].id, taken: false }));
        const words = goodWorld(state);
        words.places[state.places[0].id].name = "P".repeat(50);
        words.people[master.id].name = "N".repeat(60);
        (words.people[master.id] as any).card = { look: "L".repeat(240), manner: "M".repeat(240), wants: "W".repeat(240), speech: "S".repeat(80) };
        host.files.set("saves/w1/state.json", JSON.stringify(state));
        host.files.set("saves/w1/words.json", JSON.stringify(words));
        const history = Array.from({ length: 12 }, (_, k) => ({ who: k % 2 ? "them" : "me", text: "слово ".repeat(60) }));
        call(host, "POST", "/voice/w1/talk", { person: master.id, text: "дорога ".repeat(80), history, topic: "road" }, grab);
        const talk = host.asked[host.asked.length - 1].messages[1].content;
        expect(talk).toContain('JSON shape: {"reply": "", "options"');
        expect(talk).toEndWith(`Language of every name and text value: ${lang === "uk" ? "Ukrainian" : "English"}.`);
        worst.talk = Math.max(worst.talk, talk.length);
        // the same talk with a hinted flirt and a gift just given: both lines stay in the budget
        call(host, "POST", "/voice/w1/talk", { person: master.id, text: "дорога ".repeat(80), history, topic: "road", hint: { band: "yesbut" }, gift: { base: "jewellery", taste: "liked" }, spice: "open", vibe: "charmed" }, grab);
        const hinted = host.asked[host.asked.length - 1].messages[1].content;
        expect(hinted).toContain(V.hintLine({ band: "yesbut" }));
        expect(hinted).toContain('JSON shape: {"reply": "", "options"');
        worst.talk = Math.max(worst.talk, hinted.length);
        // the same talk with a decided persuade check: history gives way, the outcome line stays
        call(host, "POST", "/voice/w1/talk", { person: master.id, text: "дорога ".repeat(80), history, topic: "road", check: { intent: "persuade", band: "yesbut" }, vibe: "charmed" }, grab);
        const checked = host.asked[host.asked.length - 1].messages[1].content;
        expect(checked).toContain(V.checkLine({ intent: "persuade", band: "yesbut" }));
        expect(checked).toContain('JSON shape: {"reply": "", "options"');
        worst.talk = Math.max(worst.talk, checked.length);
        // the longest outcomes: a missed threat with its complication (pass B49), a yes that must hand over no goods
        for (const check of [{ intent: "intimidate", band: "miss", twist: "shut" }, { intent: "deceive", band: "yesbut" }, { intent: "persuade", band: "yesbut", ask: "news", what: "", n: 0, vow: { k: "bring", n: 0, days: 5, what: "provisions" } }]) {
          call(host, "POST", "/voice/w1/talk", { person: master.id, text: "дорога ".repeat(80), history, topic: "road", check, vibe: "charmed" }, grab);
          const missed = host.asked[host.asked.length - 1].messages[1].content;
          expect(missed).toContain(V.checkLine(check));
          expect(missed).toContain('JSON shape: {"reply": "", "options"');
          worst.talk = Math.max(worst.talk, missed.length);
        }
        const st = JSON.parse(host.files.get("saves/w1/state.json")!);
        st.pause = { kind: "band", t: 1 };
        host.files.set("saves/w1/state.json", JSON.stringify(st));
        call(host, "POST", "/voice/w1/encounter", {}, grab);
        const encounter = host.asked[host.asked.length - 1].messages[1].content;
        expect(encounter).toContain('"line": "the leader\'s first words, one sentence"}');
        expect(encounter).toEndWith(`Language of every name and text value: ${lang === "uk" ? "Ukrainian" : "English"}.`);
        worst.encounter = Math.max(worst.encounter, encounter.length);
        for (const req of host.asked) {
          const sys = req.messages[0].content;
          expect(estimateTextTokens(sys + req.messages[1].content)).toBeLessThan(2400);
        }
      }
    }
    expect(worst.world).toBeLessThanOrEqual(V.BUDGET.world);
    expect(worst.card).toBeLessThanOrEqual(V.BUDGET.card);
    expect(worst.talk).toBeLessThanOrEqual(V.BUDGET.talk);
    expect(worst.encounter).toBeLessThanOrEqual(V.BUDGET.encounter);
    console.log("largest prompts (chars):", worst);
  });
  test("the voice plugin obeys the sandbox rules too", () => {
    for (const f of ["voice", "memory"]) {
      const src = fs.readFileSync(new URL(`../plugins/${f}/plugin.js`, import.meta.url), "utf8");
      expect(src).not.toMatch(/^\s*import\s/m);
      expect(src).not.toMatch(/\\p\{/);
      expect(src).not.toMatch(/Math\.random|Date\.now/);
    }
  });
});

describe("the talk's vibe in the prompt", () => {
  test("a known word adds its one line before the player's words; neutral and anything else add none", () => {
    const host = fakeHost();
    const { state } = newSave(host);
    const p = state.people.find((n: any) => n.role === "guildmaster");
    const capture = () => host.asked[host.asked.length - 1].messages[1].content as string;
    const say = (vibe: any) => call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Good day.", vibe }, () => json({ reply: "Day." }));
    for (const w of ["cold", "cool", "warm", "fond", "charmed"]) {
      say(w);
      const prompt = capture();
      expect(prompt).toContain(V.vibeLine(w));
      expect(prompt.indexOf(V.vibeLine(w))).toBeLessThan(prompt.indexOf("The player says"));
    }
    const lines = ["cold", "cool", "warm", "fond", "charmed"].map((w) => V.vibeLine(w));
    for (const bad of [undefined, "neutral", "offended", "toString", 3, { word: "warm" }]) {
      say(bad);
      const prompt = capture();
      for (const l of lines) expect(prompt).not.toContain(l);
    }
  });
  test("the model says how the line landed, from a closed list; anything else is dropped", () => {
    const host = fakeHost();
    const { state } = newSave(host);
    const p = state.people.find((n: any) => n.role === "guildmaster");
    const say = (land: any) => call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Good day." }, () => json({ reply: "Day.", tone: "warm", land }));
    const prompt = () => host.asked[host.asked.length - 1].messages[1].content as string;
    for (const w of ["well", "flat", "badly"]) expect(say(w).json.land).toBe(w);
    expect(prompt()).toContain('"land" is how it lands on you');
    for (const bad of ["great", "toString", 1, null, { well: true }]) expect(say(bad).json.land).toBeUndefined();
  });
});

describe("a social check in talk", () => {
  test("the talk route words a decided check and ignores anything outside the closed lists", () => {
    const host = fakeHost();
    const { state } = newSave(host);
    const p = state.people.find((n: any) => n.role === "guildmaster");
    const capture = () => host.asked[host.asked.length - 1].messages[1].content as string;
    const say = (check: any) => call(host, "POST", "/voice/w1/talk", { person: p.id, text: "Let us sleep in your barn.", check }, () => json({ reply: "Fine." }));
    say({ intent: "persuade", band: "miss" });
    const prompt = capture();
    expect(prompt).toContain("The outcome is already decided by dice");
    expect(prompt).toContain(V.checkLine({ intent: "persuade", band: "miss" }));
    // the outcome line sits after the player's words and before the reply rules
    expect(prompt.indexOf("The player says")).toBeLessThan(prompt.indexOf("decided by dice"));
    expect(prompt.indexOf("decided by dice")).toBeLessThan(prompt.indexOf("Reply in character"));
    for (const bad of [null, "persuade", { intent: "seduce", band: "full" }, { intent: "persuade", band: "great" }, { intent: "constructor", band: "full" }, { intent: "persuade", band: "toString" }]) {
      say(bad);
      expect(capture()).not.toContain("decided by dice");
    }
    expect(V.cleanCheck({ intent: "persuade", band: "full", extra: 1 })).toEqual({ intent: "persuade", band: "full" });
  });
});
