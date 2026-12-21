// Social checks in talk: the persuade intent, rolled with Oratory before the line is sent.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

// A world with the party standing in the guild town, and one townsman met there.
function town(seed = "talk-1") {
  const w = L.newWorld({ seed, lang: "en" });
  const st = w.state;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  const r = L.meetFolk(st, place.id, "market:3", "smith");
  return { st, grid: w.grid, place, p: L.personById(st, r.id), id: r.id as string };
}
const setBond = (p: any, n: number) => Object.assign(p.bond, { trust: n, respect: n, affection: n });
const nextDay = (st: any) => (st.clock.t += 1440);

describe("persuade", () => {
  test("Oratory is a ready skill now, and a try marks it", () => {
    expect(L.SKILL_READY.oratory).toBe(true);
    const { st, id } = town();
    const before = L.skillRank(st.party.sheet, "oratory");
    const marks = st.party.sheet.skills.oratory?.marks || 0;
    const r: any = L.talkCheck(st, id, "persuade");
    expect(r.ok).toBe(true);
    expect(st.party.sheet.skills.oratory.marks).toBe(marks + 1);
    expect(L.skillRank(st.party.sheet, "oratory")).toBeGreaterThanOrEqual(before);
  });
  test("the same seed and order give the same roll", () => {
    const a = town("talk-same");
    const b = town("talk-same");
    const ra: any = L.talkCheck(a.st, a.id, "persuade");
    const rb: any = L.talkCheck(b.st, b.id, "persuade");
    expect(ra.roll).toEqual(rb.roll);
    expect(ra.band).toBe(rb.band);
  });
  test("one try per person per world day; another person may still be tried", () => {
    const { st, place, id } = town();
    expect(L.talkCheck(st, id, "persuade").ok).toBe(true);
    expect(L.talkCheck(st, id, "persuade")).toMatchObject({ ok: false, error: "today" });
    expect(L.talkCheckBlock(st, id, "persuade")).toBe("today");
    const other = L.meetFolk(st, place.id, "market:4", "man").id;
    expect(L.talkCheck(st, other, "persuade").ok).toBe(true);
    nextDay(st);
    expect(L.talkCheckBlock(st, id, "persuade")).toBeNull();
  });
  test("refuses an unknown intent, a pause, the dead, a person far away and nobody", () => {
    const { st, place, id } = town();
    expect(L.talkCheck(st, id, "seduce")).toMatchObject({ ok: false, error: "bad_intent" });
    expect(L.talkCheck(st, id, "constructor")).toMatchObject({ ok: false, error: "bad_intent" });
    expect(L.talkCheck(st, "nobody", "persuade")).toMatchObject({ ok: false, error: "no_one" });
    st.pause = { kind: "band", t: st.clock.t };
    expect(L.talkCheck(st, id, "persuade")).toMatchObject({ ok: false, error: "busy" });
    st.pause = null;
    st.party.at = [place.x + 3, place.y];
    expect(L.talkCheck(st, id, "persuade")).toMatchObject({ ok: false, error: "not_here" });
    st.party.at = [place.x, place.y];
    st.dead = true;
    expect(L.talkCheck(st, id, "persuade")).toMatchObject({ ok: false, error: "dead" });
  });
  test("each band moves the bond its own way: a yes raises respect, a miss costs trust, a nobut moves nothing", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 80 && seen.size < 4; i++) {
      const { st, p, id } = town(`talk-band-${i}`);
      setBond(p, 0);
      const before = { ...p.bond };
      const r: any = L.talkCheck(st, id, "persuade");
      expect(r.ok).toBe(true);
      expect(L.BANDS).toContain(r.band);
      expect(r.roll).toMatchObject({ what: "talk", band: r.band });
      expect(r.roll.total).toBe(r.roll.dice[0] + r.roll.dice[1] + r.roll.mod);
      expect(L.bandOf(r.roll.total)).toBe(r.band);
      seen.add(r.band);
      if (r.band === "full" || r.band === "yesbut") {
        expect(p.bond.respect).toBeGreaterThan(before.respect);
        expect(p.bond.trust).toBe(before.trust);
      } else if (r.band === "miss") {
        expect(p.bond.trust).toBeLessThan(before.trust);
      } else {
        expect(r.steps).toBeNull();
        expect(p.bond).toEqual(before);
      }
    }
    expect([...seen].sort()).toEqual([...L.BANDS].sort());
  });
  test("standing shifts the odds, held to tierMax sections either way", () => {
    const { st, p, id } = town();
    setBond(p, 0);
    const base = L.talkMod(st, id, "persuade");
    expect(base).toBe(L.checkMod(st.party.sheet, "oratory") - L.RULES.talk.persuade);
    setBond(p, 100);
    expect(L.talkMod(st, id, "persuade")).toBe(base + L.RULES.talk.tierMax * L.RULES.talk.tierStep);
    setBond(p, -100);
    expect(L.talkMod(st, id, "persuade")).toBe(base - L.RULES.talk.tierMax * L.RULES.talk.tierStep);
    const { odds } = L.talkOdds(st, id, "persuade");
    expect(odds.miss + odds.nobut + odds.yesbut + odds.full).toBeCloseTo(1, 6);
  });
  test("the page's record of tries survives a save, and a stale or unknown entry is dropped", () => {
    const { st, grid, id } = town();
    L.talkCheck(st, id, "persuade");
    const raw = JSON.parse(JSON.stringify(st));
    raw.persuaded = { ...raw.persuaded, zz9: st.clock.t, "Bad Id": st.clock.t };
    const prev = JSON.parse(JSON.stringify(st));
    prev.persuaded = {};
    const merged: any = L.mergeSnapshot(prev, raw, grid);
    const m = merged.state || merged;
    expect(Object.keys(m.persuaded)).toEqual([id]);
    expect(L.talkCheckBlock(m, id, "persuade")).toBe("today");
  });
});
