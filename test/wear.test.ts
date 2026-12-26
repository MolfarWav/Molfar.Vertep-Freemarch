import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

// Wear and repair and a paid healer: fights wear the worn pieces, a smith mends them, a priest
// or a herbalist treats injuries, and every coin goes through the ledger.
const W = L.RULES.items.wear;
function town(kind = "smith", seed = "wear-1") {
  const w = L.newWorld({ seed, lang: "en" });
  const st = w.state;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  st.party.purse = 500;
  delete st.ledger; // the next coin starts a ledger at this purse
  const r = L.meetFolk(st, place.id, "market:3", kind);
  return { st, grid: w.grid, place, id: r.id as string };
}
const balanced = (st: any) => st.ledger.opening + Object.values(st.ledger.in).reduce((a: number, n: any) => a + n, 0) - Object.values(st.ledger.out).reduce((a: number, n: any) => a + n, 0) === st.party.purse;

describe("wear", () => {
  test("a fight wears each worn piece by its slot and its quality; clothes do not wear", () => {
    const { st } = town();
    const kit = st.party.kit;
    kit.worn.armour = { id: "a1", base: "mail", q: 1, known: true };
    kit.worn.helmet = { id: "h1", base: "helmet", q: 3, known: true };
    const events: any[] = [];
    L.wearKits(st, events, "miss");
    const blow = W.fight.miss;
    // the condition is kept to a tenth
    const tenth = (n: number) => Math.round(n * 10) / 10;
    expect(L.conditionOf(kit.worn.armour)).toBe(tenth(100 - blow * W.slots.armour * W.quality[1]));
    expect(L.conditionOf(kit.worn.helmet)).toBe(tenth(100 - blow * W.slots.helmet * W.quality[3]));
    expect(L.conditionOf(kit.worn.weapon)).toBeLessThan(100);
    expect(kit.worn.clothes.hp).toBeUndefined();
    // slipping away wears less than a lost fight
    const before = L.conditionOf(kit.worn.armour);
    L.wearKits(st, events, null);
    expect(before - L.conditionOf(kit.worn.armour)).toBeCloseTo(W.fled * W.slots.armour, 1);
  });
  test("a better piece holds longer", () => {
    const { st } = town();
    const kit = st.party.kit;
    kit.worn.armour = { id: "a1", base: "mail", q: 0, known: true };
    kit.worn.offhand = { id: "s1", base: "shield", q: 3, known: true };
    L.wearKits(st, [], "full");
    expect(100 - L.conditionOf(kit.worn.armour)).toBeGreaterThan(100 - L.conditionOf(kit.worn.offhand));
  });
  test("the log warns once at the line and tells when a piece breaks; a broken piece gives nothing", () => {
    const { st } = town();
    const kit = st.party.kit;
    kit.worn.armour = { id: "a1", base: "mail", q: 1, known: true, hp: W.warn + 1 };
    const events: any[] = [];
    L.wearKits(st, events, "miss");
    expect(events.filter((e) => e.k === "worn").length).toBe(1);
    L.wearKits(st, events, "miss");
    expect(events.filter((e) => e.k === "worn").length).toBe(1);
    kit.worn.armour.hp = 1;
    L.wearKits(st, events, "miss");
    expect(events.some((e) => e.k === "broke" && e.a === "mail" && e.d === "hero")).toBe(true);
    const s = L.itemStats(kit.worn.armour);
    expect(s.broken).toBe(true);
    expect(s.armour).toBeNull();
    expect(L.gearOf(kit).armour).toBe(0);
    // a broken piece is worth less but not nothing
    expect(s.value).toBeCloseTo(L.itemStats({ base: "mail", q: 1 }).value * W.value, 5);
    // and stays broken: no more wear, no more words
    const n = events.length;
    L.wearKits(st, events, "miss");
    expect(events.length).toBe(n);
  });
  test("a companion's worn gear wears too, an away one's does not", () => {
    const { st } = town();
    const f = st.fighters[0];
    f.fighter.kit = L.emptyKit();
    f.fighter.kit.worn.armour = { id: "m1", base: "gambeson", q: 1, known: true };
    st.party.mates = [{ who: "c1", id: f.id, terms: "member", w: 1, hp: 1, away: null }];
    L.wearKits(st, [], "yesbut");
    expect(L.conditionOf(f.fighter.kit.worn.armour)).toBeLessThan(100);
    const was = L.conditionOf(f.fighter.kit.worn.armour);
    st.party.mates[0].away = { until: st.clock.t + 1440 };
    L.wearKits(st, [], "yesbut");
    expect(L.conditionOf(f.fighter.kit.worn.armour)).toBe(was);
  });
  test("before a fight the broken worn pieces of the hero and the companions with the party are named", () => {
    const { st } = town();
    expect(L.brokenWorn(st, "en")).toEqual([]);
    st.party.kit.worn.armour = { id: "a1", base: "mail", q: 1, known: true, hp: 0 };
    st.party.kit.worn.helmet = { id: "h1", base: "helmet", q: 1, known: true, hp: 12 }; // worn, not broken
    const f = st.fighters[0];
    f.fighter.kit = L.emptyKit();
    f.fighter.kit.worn.weapon = { id: "w1", base: "spear", q: 1, known: false, hp: 0 };
    st.party.mates = [{ who: "c1", id: f.id, terms: "member", w: 1, hp: 1, away: null }];
    const en = L.brokenWorn(st, "en");
    expect(en.map((x: any) => [x.who, x.slot])).toEqual([["hero", "armour"], [f.id, "weapon"]]);
    expect(en[0].name).toBe(L.itemTitle("mail", 1, "en"));
    expect(en[1].name.startsWith("gear (")).toBe(true); // a piece not yet known is not named
    expect(L.brokenWorn(st, "uk")[1].name.startsWith("спорядження (")).toBe(true);
    // a companion away does not stand in the fight
    st.party.mates[0].away = { until: st.clock.t + 1440 };
    expect(L.brokenWorn(st, "en").map((x: any) => x.who)).toEqual(["hero"]);
  });
  test("a snapshot keeps the condition, clamps it, and old items stay whole", () => {
    const { st } = town();
    const raw = JSON.parse(JSON.stringify(st.party.kit));
    raw.worn.armour = { id: "a1", base: "mail", q: 1, known: true, hp: 37.25 };
    raw.worn.helmet = { id: "h1", base: "helmet", q: 1, known: true, hp: -5 };
    raw.worn.clothes.hp = 10; // clothes do not wear: the field is dropped
    const kit = L.cleanKit(raw, st.party.sheet);
    expect(kit.worn.armour.hp).toBe(37.3);
    expect(kit.worn.helmet.hp).toBe(0);
    expect(kit.worn.clothes.hp).toBeUndefined();
    expect(L.conditionOf(kit.worn.weapon)).toBe(100);
  });
});

describe("a smith mends", () => {
  test("the price is a share of the worth by what is missing, paid through the ledger", () => {
    const { st, id } = town();
    st.party.kit.worn.armour = { id: "a1", base: "mail", q: 1, known: true, hp: 50 };
    const list = L.repairList(st, id);
    expect(list.length).toBe(1);
    const whole = L.itemStats({ base: "mail", q: 1 }).value;
    expect(list[0].price).toBe(Math.ceil(whole * W.repair * 0.5));
    const purse = st.party.purse;
    const r: any = L.repairItems(st, id, null);
    expect(r.ok).toBe(true);
    expect(st.party.kit.worn.armour.hp).toBeUndefined();
    expect(st.party.purse).toBe(purse - list[0].price);
    expect(st.ledger.out.repair).toBe(list[0].price);
    expect(balanced(st)).toBe(true);
    expect(r.events.some((e: any) => e.k === "repaired")).toBe(true);
  });
  test("one piece by its id; refusals change nothing", () => {
    const { st, id } = town();
    st.party.kit.worn.armour = { id: "a1", base: "mail", q: 1, known: true, hp: 0 };
    st.party.kit.worn.helmet = { id: "h1", base: "helmet", q: 1, known: true, hp: 60 };
    expect(L.repairItems(st, id, "h1").ok).toBe(true);
    expect(st.party.kit.worn.armour.hp).toBe(0);
    st.party.purse = 0;
    expect(L.repairItems(st, id, "a1")).toEqual({ ok: false, error: "no_coins" });
    expect(L.repairItems(st, id, null)).toEqual({ ok: false, error: "no_coins" });
    const priest = L.meetFolk(st, L.placeById(st, st.guild.place).id, "market:4", "priest").id;
    st.party.purse = 100;
    expect(L.repairItems(st, priest, null)).toEqual({ ok: false, error: "no_repair" });
    st.party.kit.worn.armour.hp = 100;
    delete st.party.kit.worn.armour.hp;
    expect(L.repairItems(st, id, null)).toEqual({ ok: false, error: "nothing_worn" });
  });
  test("a worn piece sells for less", () => {
    const { st, id } = town();
    st.party.kit.bag.push({ id: "a1", base: "mail", q: 1, known: true, hp: 0 }, { id: "a2", base: "mail", q: 1, known: true });
    const sells = L.shopSells(st, id);
    expect(sells.find((x: any) => x.id === "a1").price).toBeLessThan(sells.find((x: any) => x.id === "a2").price);
  });
});

describe("a paid healer", () => {
  test("a priest treats every untreated injury the purse covers, the worst first; a grave one becomes serious", () => {
    const { st, id } = town("priest");
    st.party.sheet.injuries = [
      { id: "w1", sev: "grave", attr: "mig", n: 2, left: null, care: 0, treated: false, scar: false },
      { id: "w2", sev: "light", attr: "agi", n: 1, left: 3, care: 0, treated: false, scar: false },
    ];
    const H = L.RULES.healer.price;
    expect(L.healerList(st).map((x: any) => x.price).sort()).toEqual([H.light, H.grave].sort());
    st.party.purse = H.grave; // only the worst one is paid
    delete st.ledger;
    const r: any = L.payHealer(st, id);
    expect(r.ok).toBe(true);
    const [grave, light] = st.party.sheet.injuries;
    expect(grave).toMatchObject({ sev: "serious", treated: true, n: L.RULES.injury.loss.serious });
    expect(grave.left).toBe(L.RULES.injury.days.serious / 2);
    expect(light.treated).toBe(false);
    expect(st.ledger.out.healer).toBe(H.grave);
    expect(balanced(st)).toBe(true);
    st.party.purse = 0;
    expect(L.payHealer(st, id)).toEqual({ ok: false, error: "no_coins" });
    st.party.purse = 50;
    expect(L.payHealer(st, id).ok).toBe(true);
    expect(L.payHealer(st, id)).toEqual({ ok: false, error: "no_injury" });
  });
  test("a smith does not treat", () => {
    const { st, id } = town("smith");
    st.party.sheet.injuries = [{ id: "w1", sev: "light", attr: "mig", n: 1, left: 3, care: 0, treated: false, scar: false }];
    expect(L.payHealer(st, id)).toEqual({ ok: false, error: "no_healer" });
  });
});
