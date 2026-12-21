import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

// Traders: a townsman whose trade has a stock sells the week's offers and buys what is in the bag.
const item = (id: string, base: string, q = 1, known = true) => ({ id, base, q, known });
function shop(kind = "smith", seed = "shop-1", where: "town" | "village" = "town") {
  const w = L.newWorld({ seed, lang: "en" });
  const st = w.state;
  const place = where === "town" ? L.placeById(st, st.guild.place) : st.places.find((p: any) => p.kind === "village");
  st.party.at = [place.x, place.y];
  st.party.purse = 500;
  const r = L.meetFolk(st, place.id, "market:3", kind);
  return { st, grid: w.grid, place, id: r.id as string, p: L.personById(st, r.id) };
}
const day = (st: any, n: number) => { st.clock.t += n * 1440; };
const bag = (st: any, ...items: any[]) => st.party.kit.bag.push(...items);
const warm = (p: any, n: number) => Object.assign(p.bond, { trust: n, respect: n, affection: n });

describe("who trades", () => {
  test("a smith, a merchant, an innkeeper and a priest have a shop; a townswoman has none", () => {
    for (const kind of ["smith", "merchant", "innkeeper", "priest"]) expect(L.hasShop(shop(kind).p)).toBe(true);
    const { st, id, p } = shop("woman");
    expect(L.hasShop(p)).toBe(false);
    expect(L.shopBlock(st, id)).toBe("no_shop");
    expect(L.shopStock(st, id)).toEqual([]);
  });
  test("a trader deals only at home, in quiet, with someone who does not hate the hero", () => {
    const { st, id, p, place } = shop();
    expect(L.shopBlock(st, id)).toBeNull();
    st.pause = { kind: "beasts", t: 0, strength: 3, family: "wolves" };
    expect(L.shopBlock(st, id)).toBe("busy");
    st.pause = null;
    warm(p, -100);
    expect(L.shopBlock(st, id)).toBe("cold");
    warm(p, 0);
    st.party.at = [place.x + 3, place.y];
    expect(L.shopBlock(st, id)).toBe("not_here");
    st.party.at = [place.x, place.y];
    st.party.mates.push({ id, terms: "member", w: 1 });
    expect(L.shopBlock(st, id)).toBe("away");
  });
});

describe("the stock", () => {
  test("a week's offers are fixed, come from the trade's list and change with the next week", () => {
    const { st, id } = shop();
    const a = L.shopStock(st, id);
    expect(L.shopStock(st, id)).toEqual(a);
    expect(a.length).toBe(L.RULES.shop.count + L.RULES.shop.town);
    for (const o of a) expect(L.SHOPS.smith.sells).toContain(o.base);
    day(st, 3);
    expect(L.shopStock(st, id)).toEqual(a);
    day(st, 7);
    expect(L.shopStock(st, id)).not.toEqual(a);
  });
  test("a village has fewer offers and nothing above its cap; a rank-up leaves the stock alone", () => {
    const { st, id } = shop("smith", "shop-2", "village");
    const a = L.shopStock(st, id);
    expect(a.length).toBe(L.RULES.shop.count);
    for (const o of L.shopStock(st, id)) {
      const r = (L.ITEMS as any)[o.base].rank;
      expect(r === null || L.RULES.ranks.indexOf(r) <= L.RULES.shop.cap.village).toBe(true);
    }
    st.party.rank = "D";
    expect(L.shopStock(st, id)).toEqual(a);
  });
  test("every base a trade sells exists and is not a trophy", () => {
    for (const [kind, s] of Object.entries(L.SHOPS) as [string, any][]) {
      expect(s.sells.length).toBeGreaterThan(0);
      for (const b of s.sells) {
        expect((L.ITEMS as any)[b]).toBeDefined();
        expect((L.ITEMS as any)[b].slot).not.toBe("goods");
      }
      for (const b of s.buys) expect((L.ITEMS as any)[b]).toBeDefined();
      expect(kind in (L.FOLK_KINDS as any)).toBe(true);
    }
  });
});

describe("prices", () => {
  test("a trader never pays for an item what he asks for it, even haggled and with a friend", () => {
    const { st, id, p } = shop("merchant");
    for (const bond of [-30, 0, 100]) {
      warm(p, bond);
      for (const haggle of [null, { t: st.clock.t, won: true }, { t: st.clock.t, won: false }]) {
        st.shops = haggle ? { [id]: { wk: 0, bought: [], haggle } } : {};
        for (const base of Object.keys(L.ITEMS)) for (let q = 0; q < 4; q++) expect(L.shopSellPrice(st, id, base, q)).toBeLessThan(L.shopBuyPrice(st, id, base, q) + 1);
      }
    }
  });
  test("friendship and a won haggle cheapen what is bought, a lost one makes it dearer", () => {
    const { st, id, p } = shop();
    warm(p, 0);
    const plain = L.shopBuyPrice(st, id, "mail", 1);
    warm(p, 100);
    expect(L.shopBuyPrice(st, id, "mail", 1)).toBeLessThan(plain);
    warm(p, 0);
    st.shops = { [id]: { wk: 0, bought: [], haggle: { t: st.clock.t, won: true } } };
    expect(L.shopBuyPrice(st, id, "mail", 1)).toBeLessThan(plain);
    st.shops[id].haggle.won = false;
    expect(L.shopBuyPrice(st, id, "mail", 1)).toBeGreaterThan(plain);
  });
});

describe("buying", () => {
  test("an offer goes into the bag, known, for its price through the ledger, and is gone", () => {
    const { st, id } = shop();
    const o = L.shopOffers(st, id)[0];
    const purse = st.party.purse;
    const out: any = L.buyOffer(st, id, o.i);
    expect(out.ok).toBe(true);
    expect(out.price).toBe(o.price);
    expect(st.party.purse).toBe(purse - o.price);
    expect(st.ledger.out.shop).toBe(o.price);
    const got = st.party.kit.bag.find((i: any) => i.id === out.item);
    expect(got).toMatchObject({ base: o.base, q: o.q, known: true });
    expect(L.eventText(st, out.events[0], "en")).toContain(`-${o.price} coin`);
    expect(L.shopOffers(st, id)[0].gone).toBe(true);
    expect(L.buyOffer(st, id, o.i)).toEqual({ ok: false, error: "gone" });
    day(st, 7);
    expect(L.shopOffers(st, id).every((x: any) => !x.gone)).toBe(true);
  });
  test("an offer shows the look it will have, is priced with it, and the bought item keeps it", () => {
    const { st, id } = shop();
    const offers = L.shopOffers(st, id) as any[];
    expect(offers.every((o) => !o.look || (L.lookEntry(o.look) as any)?.base === o.base)).toBe(true);
    expect(offers.some((o) => o.look)).toBe(true);
    const o = offers.find((x) => x.look)!;
    expect(o.price).toBe(L.shopBuyPrice(st, id, o.base, o.q, o.look));
    st.party.purse = 5000;
    const out: any = L.buyOffer(st, id, o.i);
    expect(out.ok).toBe(true);
    expect(st.party.kit.bag.find((i: any) => i.id === out.item).look).toBe(o.look);
    expect(L.eventText(st, out.events[0], "en")).toContain(L.itemTitle(o.base, o.q, "en", o.look));
  });
  test("a refused purchase changes nothing: no coins, a full bag, too heavy, no such offer", () => {
    const { st, id } = shop();
    const snap = () => JSON.stringify([st.party.purse, st.party.kit, st.ledger, st.shops]);
    const first = L.shopOffers(st, id)[0];
    st.party.purse = first.price - 1;
    const before = snap();
    expect(L.buyOffer(st, id, first.i)).toEqual({ ok: false, error: "no_coins" });
    expect(L.buyOffer(st, id, 99)).toEqual({ ok: false, error: "no_offer" });
    expect(L.buyOffer(st, id, -1)).toEqual({ ok: false, error: "no_offer" });
    expect(snap()).toBe(before);
    st.party.purse = 500;
    for (let n = 0; n < L.RULES.items.bagMax; n++) bag(st, item(`x${n}`, "wool"));
    expect(L.buyOffer(st, id, first.i)).toEqual({ ok: false, error: "bag_full" });
    st.party.kit.bag = [item("heavy", "plate")];
    st.party.sheet.attrs.mig = 1;
    st.party.kit.bag.push(item("heavy2", "plate"));
    expect((L.buyOffer(st, id, first.i) as any).error).toMatch(/too_heavy|bag_full/);
    expect(st.ledger.out.shop).toBe(0);
  });
  test("two purchases never share an item id", () => {
    const { st, id } = shop();
    const ids = [0, 1, 2].map((i) => (L.buyOffer(st, id, i) as any).item);
    expect(new Set(ids).size).toBe(3);
  });
});

describe("selling", () => {
  test("a merchant takes a trophy at his price through the ledger; a smith does not want furs", () => {
    const { st, id, p } = shop("merchant");
    warm(p, 0);
    bag(st, item("g1", "fur", 3), item("g2", "axe"));
    const purse = st.party.purse;
    const price = L.shopSellPrice(st, id, "fur", 3);
    const out: any = L.sellItem(st, "g1", id);
    expect(out.ok).toBe(true);
    expect(st.party.purse).toBe(purse + price);
    expect(st.ledger.in.sale).toBe(price);
    expect(st.party.kit.bag.map((i: any) => i.id)).not.toContain("g1");
    expect(L.sellItem(st, "g2", id)).toEqual({ ok: false, error: "not_bought" });
    const smith = shop("smith");
    bag(smith.st, item("g1", "fur", 3), item("a1", "axe"));
    expect(L.sellItem(smith.st, "g1", smith.id)).toEqual({ ok: false, error: "not_bought" });
    expect((L.sellItem(smith.st, "a1", smith.id) as any).ok).toBe(true);
  });
  test("only the bag's known items are sold: not the worn, not the belt, not a parcel", () => {
    const { st, id } = shop();
    bag(st, item("u1", "sword", 1, false));
    expect(L.sellItem(st, "u1", id)).toEqual({ ok: false, error: "unknown" });
    expect(L.sellItem(st, "it0w", id)).toEqual({ ok: false, error: "no_item" });
    expect(L.sellItem(st, "nope", id)).toEqual({ ok: false, error: "no_item" });
    expect(L.sellItem(st, "u1", "t999")).toEqual({ ok: false, error: "no_shop" });
  });
  test("the list of what can be sold is the bag's items the trader takes, with prices", () => {
    const { st, id } = shop("merchant");
    bag(st, item("g1", "gems", 2), item("g2", "sword"), item("g3", "provisions"));
    const list = L.shopSells(st, id);
    expect(list.map((x: any) => x.id)).toEqual(["g1"]);
    expect(list[0].price).toBe(L.shopSellPrice(st, id, "gems", 2));
  });
  test("buying and selling the same thing back at once never makes coins", () => {
    for (const kind of ["smith", "merchant", "innkeeper", "priest"]) {
      const { st, id, p } = shop(kind);
      warm(p, 100);
      st.shops = { [id]: { wk: 0, bought: [], haggle: { t: st.clock.t, won: true } } };
      for (const o of L.shopOffers(st, id)) {
        if (!(L.SHOPS as any)[kind].buys.includes(o.base)) continue;
        expect(L.shopSellPrice(st, id, o.base, o.q)).toBeLessThanOrEqual(o.price);
      }
    }
  });
});

describe("the haggle", () => {
  test("it rolls 2d6 against its target once, and stands for three days", () => {
    const { st, id } = shop();
    const out: any = L.haggleShop(st, id);
    expect(out.ok).toBe(true);
    expect(out.roll).toMatchObject({ what: "haggle", need: L.RULES.shop.haggle });
    expect(out.roll.dice).toHaveLength(2);
    expect(out.won).toBe(out.roll.total >= L.RULES.shop.haggle);
    expect(L.shopMul(st, id)).toMatchObject({ haggled: true, won: out.won });
    expect(L.haggleShop(st, id)).toEqual({ ok: false, error: "haggled" });
    day(st, 3);
    expect(L.shopMul(st, id).haggled).toBe(false);
    expect((L.haggleShop(st, id) as any).ok).toBe(true);
  });
  test("it needs a trader at hand", () => {
    const { st } = shop();
    expect(L.haggleShop(st, "t999")).toEqual({ ok: false, error: "no_shop" });
  });
});

describe("keepers", () => {
  test("a building's keeper is made once and is never dropped to make room for a passer-by", () => {
    const { st, place } = shop();
    const keeper = (L.meetFolk(st, place.id, "smithy-old:0", "smith") as any).id;
    expect((L.meetFolk(st, place.id, "smithy-old:0", "smith") as any).id).toBe(keeper);
    for (let n = 0; n < L.RULES.folk.max + 5; n++) L.meetFolk(st, place.id, `market:${n % 100}`, "man");
    expect(L.personById(st, keeper)).not.toBeNull();
    expect(L.hasShop(L.personById(st, keeper))).toBe(true);
  });
});

describe("saving", () => {
  test("a snapshot keeps the traders' week and haggle and drops those of nobody", () => {
    const { st, grid, id } = shop();
    L.buyOffer(st, id, 0);
    L.haggleShop(st, id);
    st.shops.t99 = { wk: 0, bought: [1], haggle: null };
    const got: any = L.mergeSnapshot(JSON.parse(JSON.stringify(st)), JSON.parse(JSON.stringify(st)), grid);
    expect(got.shops[id]).toEqual(st.shops[id]);
    expect(got.shops.t99).toBeUndefined();
    expect(got.shopSeq).toBe(st.shopSeq);
  });
  test("buying, haggling and selling work over the routes and are saved", () => {
    const files = new Map<string, string>();
    const host = { fs: { read: (p: string) => { const v = files.get(p); if (v === undefined) throw new Error("no file"); return v; }, write: (p: string, s: string) => void files.set(p, s), remove: (p: string) => void files.delete(p) } };
    const call = (path: string, body?: unknown) => L.handleRoute({ method: "POST", path, body }, host) as any;
    call("/land/saves", { id: "w3", seed: "shop-route" });
    const st = JSON.parse(files.get("saves/w3/state.json")!);
    const place = L.placeById(st, st.guild.place);
    st.party.at = [place.x, place.y];
    st.party.purse = 400;
    st.ledger = { opening: 400, in: Object.fromEntries(["contract", "loot", "thanks", "debt", "quest", "sale"].map((k) => [k, 0])), out: Object.fromEntries(["toll", "inn", "living", "hide", "robbed", "downed", "quest", "training", "wages", "shop"].map((k) => [k, 0])) };
    const id = (L.meetFolk(st, place.id, "market:3", "merchant") as any).id;
    st.party.kit.bag.push(item("g1", "ore"));
    files.set("saves/w3/state.json", JSON.stringify(st));
    expect(call("/land/saves/w3/haggle", { trader: id }).status).toBe(200);
    expect(call("/land/saves/w3/haggle", { trader: id }).status).toBe(409);
    expect(call("/land/saves/w3/buy", { trader: id, offer: 0 }).status).toBe(200);
    expect(call("/land/saves/w3/buy", { trader: id, offer: 0 }).status).toBe(409);
    expect(call("/land/saves/w3/sell", { trader: id, item: "g1" }).status).toBe(200);
    expect(call("/land/saves/w3/sell", { trader: id, item: "g1" }).status).toBe(409);
    expect(call("/land/saves/w3/sell", { item: "g1" }).status).toBe(409);
    const saved = JSON.parse(files.get("saves/w3/state.json")!);
    expect(saved.shops[id].bought).toEqual([0]);
    expect(saved.party.kit.bag.map((i: any) => i.id)).not.toContain("g1");
  });
});

// The follow-ups: the two haggling perks, the trader's purse and shelf, and the deal as a deed.
const perked = (st: any, id: string) => {
  const sh = st.party.sheet;
  sh.skills.haggling = { rank: 5, marks: 0 };
  const p = (L.PERKS as any[]).find((x) => x.id === id);
  expect(p.ready).toBe(true);
  if (L.pairReady(p)) sh.perks = [...(sh.perks || []), id];
  expect(L.hasPerk(sh, id)).toBe(true);
};
const plain = (st: any) => { st.party.sheet.skills.haggling = { rank: 0, marks: 0 }; st.party.sheet.perks = []; };

describe("the haggling perks", () => {
  test("Hard bargain takes a tenth off what a trader asks, never below a coin", () => {
    const { st, id } = shop();
    plain(st);
    const o = L.shopStock(st, id)[0];
    const before = L.shopBuyPrice(st, id, o.base, o.q);
    perked(st, "hard_bargain");
    const after = L.shopBuyPrice(st, id, o.base, o.q);
    expect(after).toBeLessThan(before);
    expect(after).toBe(Math.max(1, Math.ceil((L.ITEMS as any)[o.base].value * L.RULES.items.quality.mul[o.q] * L.shopMul(st, id).buy * L.RULES.perk.bargainShare)));
    expect(L.shopSellPrice(st, id, "sword", 1)).toBe(Math.floor((L.ITEMS as any).sword.value * L.RULES.items.quality.mul[1] * L.shopMul(st, id).sell));
  });
  test("Fence lifts what a trader pays for goods and trophies, but not for gear", () => {
    const { st, id } = shop("merchant");
    plain(st);
    const fur = L.shopSellPrice(st, id, "fur", 1), sword = L.shopSellPrice(st, id, "sword", 1);
    perked(st, "fence");
    expect(L.shopSellPrice(st, id, "fur", 1)).toBeGreaterThan(fur);
    expect(L.shopSellPrice(st, id, "sword", 1)).toBe(sword);
  });
  test("with both perks a round trip still never earns a coin", () => {
    const { st, id } = shop("merchant");
    perked(st, "hard_bargain");
    perked(st, "fence");
    for (const b of L.SHOPS.merchant.sells) for (let q = 0; q < 4; q++) expect(L.shopSellPrice(st, id, b, q)).toBeLessThanOrEqual(L.shopBuyPrice(st, id, b, q));
  });
});

describe("the trader's purse and shelf", () => {
  test("he pays only from his purse, and it takes what the hero pays him", () => {
    const { st, id } = shop();
    const base = L.RULES.shop.cash.town;
    expect(L.shopCash(st, id)).toBe(base);
    bag(st, item("x1", "sword", 3));
    st.party.kit.bag[0].q = 3;
    const ask = L.shopSellPrice(st, id, "sword", 3);
    const cheap = Object.assign({}, L.RULES.shop.cash, { town: ask - 1 });
    const keep = L.RULES.shop.cash;
    (L.RULES.shop as any).cash = cheap;
    const poor = L.sellItem(st, "x1", id);
    (L.RULES.shop as any).cash = keep;
    expect(poor).toMatchObject({ ok: false, error: "no_cash" });
    expect(st.party.kit.bag.length).toBe(1);
    const purse = st.party.purse;
    const ok = L.sellItem(st, "x1", id);
    expect(ok.ok).toBe(true);
    expect(st.party.purse).toBe(purse + ask);
    expect(L.shopCash(st, id)).toBe(base - ask);
    const o = L.shopOffers(st, id).find((x: any) => !x.resale)!;
    const spent = L.shopCash(st, id);
    expect(L.buyOffer(st, id, o.i).ok).toBe(true);
    expect(L.shopCash(st, id)).toBe(spent + o.price);
  });
  test("his purse never passes its ceiling and comes back to the base after a week", () => {
    const { st, id } = shop();
    const base = L.RULES.shop.cash.town;
    st.party.purse = 1e6;
    for (const o of L.shopOffers(st, id)) L.buyOffer(st, id, o.i);
    expect(L.shopCash(st, id)).toBeLessThanOrEqual(base * L.RULES.shop.cashMax);
    bag(st, item("x1", "sword", 1));
    L.sellItem(st, "x1", id);
    st.shops[id].cash = 3;
    day(st, 8);
    expect(L.shopCash(st, id)).toBe(base);
    st.shops[id].cash = base * L.RULES.shop.cashMax;
    day(st, 8);
    expect(L.shopCash(st, id)).toBe(base * L.RULES.shop.cashMax);
  });
  test("what he bought stays on his shelf, can be bought back, and is capped", () => {
    const { st, id } = shop();
    bag(st, item("x1", "sword", 2));
    const paid = L.shopSellPrice(st, id, "sword", 2);
    L.sellItem(st, "x1", id);
    const kept = L.shopOffers(st, id).filter((o: any) => o.resale);
    expect(kept.length).toBe(1);
    expect(kept[0]).toMatchObject({ base: "sword", q: 2 });
    expect(kept[0].price).toBeGreaterThan(paid);
    day(st, 15);
    expect(L.shopOffers(st, id).some((o: any) => o.resale)).toBe(true);
    const r = L.buyOffer(st, id, kept[0].i);
    expect(r.ok).toBe(true);
    expect(L.shopOffers(st, id).some((o: any) => o.resale)).toBe(false);
    expect(L.buyOffer(st, id, kept[0].i)).toMatchObject({ ok: false, error: "no_offer" });
    for (let n = 0; n < L.RULES.shop.resaleMax + 3; n++) { bag(st, item(`y${n}`, "knife", 1)); L.sellItem(st, `y${n}`, id); }
    expect(L.shopOffers(st, id).filter((o: any) => o.resale).length).toBe(L.RULES.shop.resaleMax);
  });
  test("a refused buy of a kept thing changes nothing", () => {
    const { st, id } = shop();
    bag(st, item("x1", "sword", 2));
    L.sellItem(st, "x1", id);
    const key = L.shopOffers(st, id).find((o: any) => o.resale)!.i;
    st.party.purse = 0;
    const snap = JSON.stringify(st.shops);
    expect(L.buyOffer(st, id, key)).toMatchObject({ ok: false, error: "no_coins" });
    expect(L.buyOffer(st, id, "r99")).toMatchObject({ ok: false, error: "no_offer" });
    expect(L.buyOffer(st, id, "bogus")).toMatchObject({ ok: false, error: "no_offer" });
    expect(JSON.stringify(st.shops)).toBe(snap);
  });
  test("a snapshot keeps the purse and the shelf and clamps what is wrong", () => {
    const { st, id, grid } = shop();
    bag(st, item("x1", "sword", 2));
    L.sellItem(st, "x1", id);
    const page = JSON.parse(JSON.stringify(st));
    page.shops[id].cash = 1e9;
    page.shops[id].resale.push({ n: 5, base: "nonsense", q: 1 }, { n: 6, base: "knife", q: 99 });
    const got: any = L.mergeSnapshot(JSON.parse(JSON.stringify(st)), page, grid);
    expect(got.shops[id].cash).toBeLessThanOrEqual(1e5);
    for (const r of got.shops[id].resale) { expect((L.ITEMS as any)[r.base]).toBeDefined(); expect(r.q).toBeLessThanOrEqual(3); }
    expect(got.shops[id].resale.some((r: any) => r.base === "sword")).toBe(true);
    expect(got.shops[id].resale.some((r: any) => r.base === "nonsense")).toBe(false);
  });
});

describe("a deal is a deed", () => {
  test("a won haggle earns respect, a lost one nothing, and it counts once a day", () => {
    const { st, id, p } = shop();
    const r0 = p.bond.respect;
    const out = L.haggleShop(st, id);
    expect(out.ok).toBe(true);
    if (out.won) expect(p.bond.respect).toBeGreaterThan(r0);
    else expect(p.bond.respect).toBe(r0);
  });
  test("buying and selling add a little trust, once a day", () => {
    const { st, id, p } = shop();
    p.bond.trust = 0;
    const o = L.shopOffers(st, id)[0];
    L.buyOffer(st, id, o.i);
    const t1 = p.bond.trust;
    expect(t1).toBeGreaterThan(0);
    L.buyOffer(st, id, L.shopOffers(st, id)[1].i);
    expect(p.bond.trust).toBe(t1);
    day(st, 1);
    bag(st, item("x1", "sword", 1));
    L.sellItem(st, "x1", id);
    expect(p.bond.trust).toBeGreaterThan(t1);
  });
  test("a refused deal is no deed", () => {
    const { st, id, p } = shop();
    const b = JSON.stringify(p.bond);
    st.party.purse = 0;
    L.buyOffer(st, id, 0);
    L.sellItem(st, "nothing", id);
    expect(JSON.stringify(p.bond)).toBe(b);
  });
});
