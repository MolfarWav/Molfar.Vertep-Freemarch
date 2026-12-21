import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

// The camp whetstone: bought once from a smith, it is a camp job; each camp hour it gives the most
// worn weapon at hand a little of its condition back, up to a cap, and the morning tells how much.
const S = L.RULES.camp.jobs.whetstone;
function town(kind = "smith", seed = "whet-1") {
  const w = L.newWorld({ seed, lang: "en" });
  const st: any = w.state;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  st.party.purse = 500;
  st.band.cooldown = 1e8; // nobody meets the party in a test camp
  delete st.ledger; // the next coin starts a ledger at this purse
  const r = L.meetFolk(st, place.id, "market:3", kind);
  return { st, grid: w.grid, place, id: r.id as string };
}
const balanced = (st: any) => st.ledger.opening + Object.values(st.ledger.in).reduce((a: number, n: any) => a + n, 0) - Object.values(st.ledger.out).reduce((a: number, n: any) => a + n, 0) === st.party.purse;
// A party that owns the wheel and has the hero at it.
function owned(seed?: string) {
  const t = town("smith", seed);
  t.st.party.whetstone = true;
  expect(L.assignJob(t.st, "whetstone", "hero").ok).toBe(true);
  return t;
}
// One companion at hand with an empty kit of their own.
function mate(st: any) {
  const f = st.fighters[0];
  f.fighter.kit = L.emptyKit();
  st.party.mates = [{ who: "c1", id: f.id, terms: "member", w: 1, hp: 1, away: null }];
  return f.fighter.kit;
}

describe("the whetstone's rules", () => {
  test("the numbers and the job list", () => {
    expect(S).toEqual({ perHour: 5, cap: 75, price: 12, trades: ["smith"] });
    expect(L.CAMP_JOBS).toContain("whetstone");
  });
});

describe("buying the whetstone", () => {
  test("a smith sells it once, through the ledger's shop, and the log says so in both languages", () => {
    const { st, id } = town();
    const purse = st.party.purse;
    const r: any = L.buyWhetstone(st, id);
    expect(r.ok).toBe(true);
    expect(r.price).toBe(S.price);
    expect(st.party.whetstone).toBe(true);
    expect(st.party.purse).toBe(purse - S.price);
    expect(st.ledger.out.shop).toBe(S.price);
    expect(balanced(st)).toBe(true);
    const ev = r.events.find((e: any) => e.k === "whetbought");
    expect(ev).toMatchObject({ k: "whetbought", n: S.price });
    expect(L.eventText(st, ev, "en")).toContain("You buy a whetstone for the camp");
    expect(L.eventText(st, ev, "uk")).toContain("Ви купуєте точило для табору");
    // a second one is refused and costs nothing
    expect(L.buyWhetstone(st, id)).toEqual({ ok: false, error: "have_whetstone" });
    expect(st.party.purse).toBe(purse - S.price);
  });
  test("only a smith sells it", () => {
    const { st, id } = town("priest");
    expect(L.buyWhetstone(st, id)).toEqual({ ok: false, error: "no_whetstone_here" });
    expect(st.party.whetstone).toBeFalsy();
  });
  test("too few coins buy nothing", () => {
    const { st, id } = town();
    st.party.purse = S.price - 1;
    expect(L.buyWhetstone(st, id)).toEqual({ ok: false, error: "no_coins" });
    expect(st.party.whetstone).toBeFalsy();
    expect(st.party.purse).toBe(S.price - 1);
  });
  test("the trader's own block comes first", () => {
    const { st } = town();
    const r: any = L.buyWhetstone(st, "nobody-here");
    expect(r.ok).toBe(false);
    expect(typeof r.error).toBe("string");
    expect(st.party.whetstone).toBeFalsy();
  });
});

describe("the whetstone job", () => {
  test("no job at the wheel until the party owns one; the job falls away without it", () => {
    const { st } = town();
    expect(L.assignJob(st, "whetstone", "hero")).toEqual({ ok: false, error: "no_whetstone" });
    // freeing the job is always fine
    expect(L.assignJob(st, "whetstone", null).ok).toBe(true);
    st.party.whetstone = true;
    expect(L.assignJob(st, "whetstone", "hero").ok).toBe(true);
    expect(L.campJobs(st.party).whetstone).toBe("hero");
    st.party.whetstone = false;
    expect(L.campJobs(st.party).whetstone).toBeUndefined();
  });
});

describe("an hour at the whetstone", () => {
  test("the most worn weapon of the hero or a companion goes first; armour and broken weapons are skipped", () => {
    const { st } = owned();
    const kit = mate(st);
    st.party.kit.worn.weapon.hp = 50;
    kit.worn.weapon = { id: "m1", base: "axe", q: 1, known: true, hp: 30 };
    st.party.kit.worn.armour = { id: "a1", base: "mail", q: 1, known: true, hp: 5 }; // armour waits for a smith
    st.party.kit.worn.offhand = { id: "k0", base: "knife", q: 1, known: true, hp: 0 }; // broken: skipped
    const rest: any = { kind: "camp" };
    expect(L.sharpenHour(st, rest)).toBe(S.perHour);
    expect(kit.worn.weapon.hp).toBe(30 + S.perHour);
    expect(st.party.kit.worn.weapon.hp).toBe(50);
    expect(st.party.kit.worn.armour.hp).toBe(5);
    expect(st.party.kit.worn.offhand.hp).toBe(0);
    expect(rest.whet).toBe(S.perHour);
  });
  test("an away companion's weapon is not sharpened", () => {
    const { st } = owned();
    const kit = mate(st);
    kit.worn.weapon = { id: "m1", base: "axe", q: 1, known: true, hp: 10 };
    st.party.mates[0].away = { until: st.clock.t + 1440 };
    st.party.kit.worn.weapon.hp = 60;
    expect(L.sharpenHour(st, null)).toBe(S.perHour);
    expect(kit.worn.weapon.hp).toBe(10);
    expect(st.party.kit.worn.weapon.hp).toBe(60 + S.perHour);
  });
  test("never above the cap; a weapon at the cap is left alone", () => {
    const { st } = owned();
    st.party.kit.worn.weapon.hp = S.cap - 2;
    const rest: any = { kind: "camp" };
    expect(L.sharpenHour(st, rest)).toBe(2);
    expect(st.party.kit.worn.weapon.hp).toBe(S.cap);
    expect(L.sharpenHour(st, rest)).toBe(0);
    expect(st.party.kit.worn.weapon.hp).toBe(S.cap);
    expect(rest.whet).toBe(2);
    // a whole weapon (no hp) is above the cap and stays whole
    delete st.party.kit.worn.weapon.hp;
    expect(L.sharpenHour(st, rest)).toBe(0);
    expect(st.party.kit.worn.weapon.hp).toBeUndefined();
  });
  test("without the wheel or without a person at it, nothing happens", () => {
    const { st } = town();
    st.party.kit.worn.weapon.hp = 20;
    expect(L.sharpenHour(st, { kind: "camp" })).toBe(0); // not owned
    st.party.whetstone = true;
    expect(L.sharpenHour(st, { kind: "camp" })).toBe(0); // owned, nobody at it
    expect(st.party.kit.worn.weapon.hp).toBe(20);
  });
});

describe("a night at the camp", () => {
  test("each camp hour sharpens, and the morning tells it once, in both languages", () => {
    const { st, grid } = owned("whet-night");
    st.party.kit.worn.weapon.hp = 20;
    st.clock.t = 20 * 60;
    expect(L.campParty(st, 8).ok).toBe(true);
    const out: any = L.advance(st, grid, 8 * 60);
    expect(st.party.rest).toBeNull();
    expect(st.party.kit.worn.weapon.hp).toBe(20 + 8 * S.perHour);
    const lines = out.events.filter((e: any) => e.k === "sharpened");
    expect(lines.length).toBe(1);
    expect(lines[0].n).toBe(8 * S.perHour);
    expect(L.eventText(st, lines[0], "en")).toContain(`+${8 * S.perHour}`);
    expect(L.eventText(st, lines[0], "en")).toContain("whetstone");
    expect(L.eventText(st, lines[0], "uk")).toContain("точила");
    expect(L.eventText(st, lines[0], "uk")).toContain(`+${8 * S.perHour}`);
    // the line comes before the waking
    const ks = out.events.map((e: any) => e.k);
    expect(ks.indexOf("sharpened")).toBeLessThan(ks.lastIndexOf("woke"));
  });
  test("a night with nothing to sharpen says nothing", () => {
    const { st, grid } = owned("whet-quiet");
    st.clock.t = 20 * 60;
    L.campParty(st, 4);
    const out: any = L.advance(st, grid, 4 * 60);
    expect(out.events.some((e: any) => e.k === "sharpened")).toBe(false);
  });
  test("waking early still tells what was sharpened", () => {
    const { st, grid } = owned("whet-wake");
    st.party.kit.worn.weapon.hp = 40;
    st.clock.t = 20 * 60;
    L.campParty(st, 8);
    const mid: any = L.advance(st, grid, 3 * 60);
    expect(mid.events.some((e: any) => e.k === "sharpened")).toBe(false);
    expect(st.party.rest.whet).toBe(3 * S.perHour);
    const r: any = L.wakeParty(st);
    expect(r.ok).toBe(true);
    expect(r.events.filter((e: any) => e.k === "sharpened")).toEqual([expect.objectContaining({ n: 3 * S.perHour })]);
    expect(r.events.map((e: any) => e.k).indexOf("sharpened")).toBeLessThan(r.events.map((e: any) => e.k).indexOf("woke"));
    expect(st.party.kit.worn.weapon.hp).toBe(40 + 3 * S.perHour);
  });
});

describe("the snapshot", () => {
  test("keeps the wheel when the page sends none, takes the page's word otherwise, and keeps the night's sum", () => {
    const { st, grid } = owned("whet-snap");
    st.party.kit.worn.weapon.hp = 20;
    st.clock.t = 20 * 60;
    L.campParty(st, 8);
    L.advance(st, grid, 2 * 60);
    expect(st.party.rest.whet).toBe(2 * S.perHour);
    const raw: any = JSON.parse(JSON.stringify(st));
    delete raw.party.whetstone; // a page from before the wheel
    const back: any = L.mergeSnapshot(st, raw, grid);
    expect(back.party.whetstone).toBe(true);
    expect(back.party.rest.whet).toBe(2 * S.perHour);
    expect(L.campJobs(back.party).whetstone).toBe("hero");
    const raw2: any = JSON.parse(JSON.stringify(st));
    raw2.party.whetstone = false;
    const back2: any = L.mergeSnapshot(st, raw2, grid);
    expect(back2.party.whetstone).toBe(false);
    expect(L.campJobs(back2.party).whetstone).toBeUndefined();
  });
});
