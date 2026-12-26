// What a yes gives and promises as state (passes A4 and B25).
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const world = L.newWorld({ seed: "vow-1", lang: "en" });
const DAY = 1440;
function town(turn = 0, kind = "merchant") {
  const st: any = structuredClone(world.state);
  st.rngN = (st.rngN || 0) + turn;
  st.clock.t += turn * DAY;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  const id = L.meetFolk(st, place.id, "market:3", kind).id as string;
  return { st, place, id, p: L.personById(st, id) as any };
}
const asks = (st: any, id: string, intent = "persuade") => L.talkAsks(st, id, intent) as any[];
function until(ask: string, band: string, intent = "persuade", kind = "merchant") {
  for (let i = 0; i < 300; i++) {
    const x = town(i, kind);
    if (!asks(x.st, x.id, intent).some((a) => a.k === ask)) continue;
    const purse = x.st.party.purse, bag = x.st.party.kit.bag.length, hidden = x.st.places.filter((p: any) => !p.found).length;
    const r: any = L.talkCheck(x.st, x.id, intent, 0, ask);
    if (r.band === band) return { ...x, r, purse, bag, hidden };
  }
  throw new Error(`no ${band} of ${ask}`);
}
const promise = (st: any, id: string, vow: any, words?: any) => L.noteWords(st, id, { vow, words }) as any;
const snapshot = (st: any) => L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), world.grid) as any;

describe("what a yes gives", () => {
  test("each ask is given by code on a full yes, and nothing on a miss", () => {
    const news = until("news", "full");
    expect(news.st.places.filter((p: any) => !p.found).length).toBe(news.hidden - 1);
    const price = until("price", "full");
    expect((L.shopMul(price.st, price.id) as any).won).toBe(true);
    const item = until("item", "full", "persuade", "innkeeper");
    expect(item.st.party.kit.bag.length).toBe(item.bag + 1);
    expect(item.st.party.purse).toBe(item.purse);
    const bed = until("bed", "full", "persuade", "innkeeper");
    expect((L.lodge(bed.st) as any).ok).toBe(true);
    expect(bed.st.party.purse).toBe(bed.purse);
    const miss = until("item", "miss", "persuade", "innkeeper");
    expect(miss.st.party.kit.bag.length).toBe(miss.bag);
    expect(miss.r.given).toBe(false);
  });
  test("a loan is a debt: the sum in the purse, the same back on a yes, more on a yes, but", () => {
    const x = until("loan", "full");
    expect(x.st.party.purse).toBe(x.purse + x.r.ask.n);
    expect(L.vowOf(x.st, x.id)).toMatchObject({ k: "pay", n: x.r.ask.n });
    const y = until("loan", "yesbut");
    expect((L.vowOf(y.st, y.id) as any).n).toBe(Math.ceil(y.r.ask.n * 1.25));
    expect(asks(town().st, town().id, "intimidate").some((a) => a.k === "loan")).toBe(false);
  });
  test("a yes, but is paid for with a promise; a frightened person talks instead", () => {
    const x = until("price", "yesbut");
    expect(L.vowOf(x.st, x.id)).toMatchObject({ who: x.id, src: "ask" });
    const y = until("price", "yesbut", "intimidate");
    expect(L.vowOf(y.st, y.id)).toBeNull();
    expect(y.r.events.some((e: any) => e.k === "talkgossip")).toBe(true);
  });
  test("one granted ask a week, none while a promise is open, and none that was not offered", () => {
    const x = until("price", "full");
    expect(asks(x.st, x.id)).toEqual([]);
    x.st.clock.t += 8 * DAY;
    expect(asks(x.st, x.id).length).toBeGreaterThan(0);
    promise(x.st, x.id, { k: "back", days: 3 });
    expect(asks(x.st, x.id)).toEqual([]);
    const y = town();
    expect(L.talkCheck(y.st, y.id, "persuade", 0, "bed")).toMatchObject({ ok: false, error: "bad_ask" });
    expect(y.st.persuaded?.[y.id]).toBeUndefined();
  });
  test("a dear ask is harder, and the page can say so", () => {
    const { st, id } = town();
    expect(L.talkMod(st, id, "persuade", 0, "loan")).toBe(L.talkMod(st, id, "persuade") - 1);
    expect((L.talkParts(st, id, "persuade", 0, "loan") as any[]).find((x) => x.k === "asked")?.n).toBe(-1);
  });
});

describe("promises", () => {
  test("coming back in time keeps it, not in the same hour", () => {
    const { st, id, p } = town();
    expect(promise(st, id, { k: "back", days: 2 }).events[0].k).toBe("vowmade");
    expect((L.meetVow(st, id) as any).events).toEqual([]);
    st.clock.t += DAY;
    const trust = p.bond.trust;
    expect((L.meetVow(st, id) as any).events[0].k).toBe("vowkept");
    expect(p.bond.trust).toBeGreaterThan(trust);
    expect(L.vowOf(st, id)).toBeNull();
    expect(st.party.feats?.ev?.vowkept).toBe(1); // counted for the hero's titles
  });
  test("a sum and a thing are handed over, and only when they are there", () => {
    const { st, id } = town();
    promise(st, id, { k: "pay", n: 15, days: 3 });
    st.party.purse = 10;
    expect(L.payVow(st, id)).toMatchObject({ ok: false, error: "no_coins" });
    st.party.purse = 20;
    expect((L.payVow(st, id) as any).ok).toBe(true);
    expect(st.party.purse).toBe(5);
    promise(st, id, { k: "bring", base: "honey", days: 3 });
    expect(L.payVow(st, id)).toMatchObject({ ok: false, error: "no_item" });
    st.party.kit.bag.push({ id: "h1", base: "honey", q: 1, known: true });
    expect((L.payVow(st, id) as any).ok).toBe(true);
    expect(st.party.kit.bag.some((i: any) => i.id === "h1")).toBe(false);
  });
  test("a missed day breaks it by the world's own dawn, and the person keeps the words", () => {
    const { st, id, p } = town();
    promise(st, id, { k: "back", days: 1, q: "I will be back tomorrow" });
    const trust = p.bond.trust;
    const events: any[] = [];
    st.clock.t += DAY - 5;
    for (let i = 0; i < 400 && L.vowOf(st, id); i++) {
      const r: any = L.advance(st, world.grid, 60);
      events.push(...(r.events || r || []));
      if (st.pause) st.pause = null;
    }
    expect(L.vowOf(st, id)).toBeNull();
    expect(st.log.some((e: any) => e.k === "vowbroken" && e.a === id)).toBe(true);
    expect(p.bond.trust).toBeLessThan(trust);
    expect(st.words[id]).toMatchObject({ k: "broken", q: "I will be back tomorrow" });
  });
  test("one a person and six in all; sums and things out of the lists are no promise", () => {
    const { st, place, id } = town();
    for (const bad of [{ k: "pay", n: 0 }, { k: "pay", n: 9999 }, { k: "bring", base: "castle" }, { k: "marry" }]) promise(st, id, bad);
    expect(st.vows || []).toEqual([]);
    for (let i = 0; i < 9; i++) {
      const who = L.meetFolk(st, place.id, `market:${20 + i}`, "farmer").id as string;
      promise(st, who, { k: "back", days: 3 });
      promise(st, who, { k: "pay", n: 5, days: 3 });
    }
    expect(st.vows.length).toBe(L.RULES.vow.max);
    expect(new Set(st.vows.map((v: any) => v.who)).size).toBe(st.vows.length);
  });
  test("a snapshot keeps them and drops what is not in the lists", () => {
    const { st, id } = town();
    promise(st, id, { k: "pay", n: 15, days: 3, q: "I will pay 15 coins" }, { k: "promise", q: "I will pay 15 coins" });
    const kept = snapshot(st);
    expect(kept.vows).toEqual(st.vows);
    expect(kept.words).toEqual(st.words);
    const raw = JSON.parse(JSON.stringify(st));
    raw.vows.push({ who: "t999", k: "back" }, { who: id, k: "back" });
    raw.words.t999 = { q: "x", k: "insult", t: 0 };
    const clean = L.mergeSnapshot(st, raw, world.grid) as any;
    expect(clean.vows.length).toBe(1);
    expect(clean.words.t999).toBeUndefined();
  });
  test("every event has a line in both languages", () => {
    const { st, id, place } = town();
    for (const lang of ["en", "uk"]) for (const e of [{ k: "vowmade", a: id, b: "pay", n: 5 }, { k: "vowmade", a: id, b: "bring", c: "honey", n: 3 }, { k: "vowmade", a: id, b: "back", n: 3 }, { k: "vowkept", a: id }, { k: "vowbroken", a: id }, { k: "askprice", a: id }, { k: "askbed", a: id, b: place.id }, { k: "askloan", a: id, n: 9 }]) {
      const line = L.eventText({ ...st, lang }, { t: 0, ...e } as any, lang);
      expect(line.length).toBeGreaterThan(10);
      expect(line).not.toContain("undefined");
    }
  });
});

describe("the voice", () => {
  const lines = [{ who: "me", text: "Я повернуся за два дні, даю слово!" }, { who: "them", text: "Принесеш мені мед?" }, { who: "me", text: "Заплачу 15 монет завтра." }];
  test("a quote counts only when the player said it", () => {
    expect(V.cleanFound({ promise: { k: "back", days: 2, quote: "«Я повернуся за два дні»" } }, lines)).toEqual({ vow: { k: "back", days: 2, q: "Я повернуся за два дні" } });
    expect(V.cleanFound({ promise: { k: "back", days: 2, quote: "Я повернуся вночі" } }, lines)).toBeNull();
    expect(V.cleanFound({ promise: { k: "bring", thing: "honey", quote: "Принесеш мені мед" } }, lines)).toBeNull();
  });
  test("a sum must stand in the player's words", () => {
    expect(V.cleanFound({ promise: { k: "pay", n: 15, days: 1, quote: "Заплачу 15 монет завтра" } }, lines)).toMatchObject({ vow: { n: 15 } });
    expect(V.cleanFound({ promise: { k: "pay", n: 50, days: 1, quote: "Заплачу 15 монет завтра" } }, lines)).toBeNull();
  });
  test("the check line names what is given and the condition, and hands over nothing on a no", () => {
    const yes = V.cleanCheck({ intent: "persuade", band: "yesbut", ask: "item", what: "bread", vow: { k: "bring", what: "honey", days: 5 } });
    expect(V.checkLine(yes)).toContain("bread");
    expect(V.checkLine(yes)).toContain("bring you honey within 5 days");
    expect(V.checkLine(yes)).not.toContain("no goods and no coins");
    expect(V.checkLine(V.cleanCheck({ intent: "persuade", band: "nobut", ask: "loan", n: 20 }))).toContain("you do not give it");
    expect(V.cleanCheck({ intent: "persuade", band: "full", ask: "castle" })).toEqual({ intent: "persuade", band: "full" });
  });
  test("the person knows the promise; a neighbour has heard of a broken one, for two weeks", () => {
    const { st, id, p, place } = town();
    const words = { people: {}, places: {} };
    promise(st, id, { k: "back", days: 3, q: "I will be back" });
    expect(V.wordsFact(st, p, words)).toContain("come back to you");
    st.vows = [];
    st.words = { [id]: { q: "I will be back", k: "broken", t: st.clock.t } };
    const other: any = L.personById(st, L.meetFolk(st, place.id, "market:9", "farmer").id as string);
    expect(V.wordsFact(st, other, words)).toContain("broke a promise to");
    st.clock.t += 15 * DAY;
    expect(V.wordsFact(st, other, words)).toBe("");
  });
});
