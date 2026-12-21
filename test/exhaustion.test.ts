import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { memoryAsk, pendingSpan } from "../plugins/memory/plugin.js";

// Marching past one's strength, the good night's bonus, and unique names.
const K = L.RULES.stamina;
function trip(seed: string) {
  const w = L.newWorld({ seed, lang: "en" });
  const st: any = w.state;
  st.band.cooldown = 1e8;
  st.lairs = [];
  const stops = st.places.filter((p: any) => ["town", "village"].includes(p.kind));
  const from = stops.find((p: any) => p.id === st.guild.place);
  const far = stops.filter((p: any) => p !== from).sort((a: any, b: any) => Math.max(Math.abs(b.x - from.x), Math.abs(b.y - from.y)) - Math.max(Math.abs(a.x - from.x), Math.abs(a.y - from.y)))[0];
  st.clock.t = 6 * 60;
  return { grid: w.grid, st, far };
}

describe("marching past zero", () => {
  test("takes the companions' trust step by step, then stops the party until it has its strength back", () => {
    const { grid, st, far } = trip("ex-over");
    const mates = st.party.mates.map((m: any) => L.personById(st, m.id));
    for (const p of mates) p.bond.trust = 30;
    st.party.stamina = 1;
    expect(L.travelTo(st, grid, far.x, far.y).ok).toBe(true);
    const seen: any[] = [];
    for (let i = 0; i < 2000 && !st.party.collapsed; i++) {
      if (!st.party.path.length) L.travelTo(st, grid, st.party.at[0] === far.x && st.party.at[1] === far.y ? st.places[0].x : far.x, st.party.at[1] === far.y && st.party.at[0] === far.x ? st.places[0].y : far.y);
      seen.push(...L.advance(st, grid, 5).events);
      if (st.pause) st.pause = null;
    }
    expect(st.party.collapsed).toBe(true);
    expect(st.party.path.length).toBe(0);
    expect(seen.filter((e) => e.k === "overmarch").map((e) => e.n)).toEqual([20, 40, 60, 80, 100]);
    // the screen is told of each step, the Journal is not
    expect(st.log.some((e: any) => e.k === "overmarch")).toBe(false);
    expect(st.log.some((e: any) => e.k === "collapsed")).toBe(true);
    for (const p of mates) expect(p.bond.trust).toBe(30 - 5 * K.overTrust);
    expect(L.travelTo(st, grid, far.x, far.y)).toEqual({ ok: false, error: "collapsed" });
    // standing about brings it back; past zero the party may march again
    for (let i = 0; i < 31; i++) {
      L.advance(st, grid, 60);
      st.pause = null;
    }
    expect(st.party.collapsed).toBe(false);
    expect(st.party.over).toBe(0);
  });
  test("a fed night that fills the bar makes the next march a quarter cheaper", () => {
    const { grid, st, far } = trip("ex-rested");
    expect(L.lodge(st).ok).toBe(true);
    L.advance(st, grid, 24 * 60);
    expect(st.party.rest).toBe(null);
    expect(st.party.rested).toBe(true);
    st.party.stamina = K.max;
    st.clock.t = 2 * 1440 + 8 * 60;
    st.party.ate = st.clock.t;
    L.travelTo(st, grid, far.x, far.y);
    L.advance(st, grid, 60);
    expect(st.party.stamina).toBeCloseTo(K.max - K.walkHour * K.restedMul, 5);
  });
});

describe("names", () => {
  test("no two townsfolk or fighters share a name, and none is numbered", () => {
    const { st } = trip("ex-names");
    const place = st.places.find((p: any) => p.id === st.guild.place);
    st.party.at = [place.x, place.y];
    for (let i = 0; i < 38; i++) L.meetFolk(st, place.id, `market:${i}`, i % 2 ? "woman" : "man", null);
    const names = [...st.people, ...st.fighters, ...st.folk].map((p: any) => p.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n: string) => / \d+$/.test(n))).toEqual([]);
    for (const p of st.folk) expect(L.sexOfName(p.name)).toBe(p.sex);
  });
  test("a numbered or twin name of an older save gets a new one", () => {
    const { st } = trip("ex-rename");
    const place = st.places.find((p: any) => p.id === st.guild.place);
    st.party.at = [place.x, place.y];
    L.meetFolk(st, place.id, "market:1", "woman", null);
    L.meetFolk(st, place.id, "market:2", "woman", null);
    const own = st.folk[0].name;
    st.folk[1].name = `${own} 11`;
    st.folk[1].sex = "f";
    L.ensureNames(st);
    expect(st.folk[0].name).toBe(own);
    expect(st.folk[1].name).not.toBe(own);
    expect(st.folk[1].name).not.toMatch(/\d/);
    expect(L.sexOfName(st.folk[1].name)).toBe("f");
    st.folk[1].name = own; // a twin without a number
    L.ensureNames(st);
    expect(st.folk[1].name).not.toBe(own);
  });
});

describe("the chronicle names townsfolk", () => {
  test("talk with a townsman is told by name, not by id", () => {
    const { st } = trip("ex-chron");
    const place = st.places.find((p: any) => p.id === st.guild.place);
    st.party.at = [place.x, place.y];
    const id = L.meetFolk(st, place.id, "market:1", "man", null).id;
    st.clock.t = 9 * 1440;
    const m: any = { deeds: [], chapters: [], notes: [], chD: 0, saidI: 0, n: 0 };
    const said = [{ i: 1, t: 600, with: id, who: id, text: "My goat is gone." }, { i: 2, t: 601, with: "t999", who: "t999", text: "And mine." }];
    const span: any = pendingSpan(m, said, st, {});
    const ask = memoryAsk(st, {}, m, span);
    expect(ask).toContain(`talk with ${st.folk[0].name}`);
    expect(ask).toContain(`${id}: ${st.folk[0].name}, local`);
    expect(ask).not.toMatch(/talk with t\d/);
  });
});
