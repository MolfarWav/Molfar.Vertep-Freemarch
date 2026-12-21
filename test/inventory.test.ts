// The inventory, slice A: the kit, its routes, the item pay kind, snapshots and the grid battle.
import { describe, expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";
import atlas from "../src/ui/art/items.json";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const item = (id: string, base: string, q = 1, known = true) => ({ id, base, q, known });
function world(seed = "inventory") {
  const { state, grid } = L.newWorld({ seed });
  return { state: state as any, grid };
}
const bag = (st: any, ...items: any[]) => st.party.kit.bag.push(...items);

test("a wound trains Shields only with a shield in the off hand", () => {
  for (const [off, marks] of [["shield", 1], [null, 0]] as const) {
    const { state, grid } = world(`shield-${off}`);
    state.party.kit.worn.offhand = off ? item("worn", off) : null;
    state.pause = { kind: "beasts", t: 1, strength: 4, family: "wolves" };
    L.resolveBattle(state, grid, { band: "full", hero: 0.5 });
    expect(state.party.sheet.skills.shields?.marks ?? 0).toBe(marks);
  }
});

test("a fight trains the held weapon, or brawling with an empty hand", () => {
  for (const [base, skill] of [["spear", "polearms"], ["axe", "axes"], [null, "brawl"]]) {
    const { state, grid } = world(`training-${skill}`);
    state.party.kit.worn.weapon = base ? item("held", base) : null;
    state.pause = { kind: "beasts", t: 1, strength: 4, family: "wolves" };
    L.resolveBattle(state, grid, { band: "full", hero: 1 });
    expect(state.party.sheet.skills[skill]?.marks).toBe(1);
    expect(state.party.sheet.skills.blades.marks).toBe(0);
  }
});

describe("start kit", () => {
  test("a new hero carries a plain sword and clothes", () => {
    const { state: st } = world();
    expect(st.party.kit.worn.weapon).toMatchObject({ base: "sword", q: 1, known: true });
    expect(st.party.kit.worn.clothes).toMatchObject({ base: "clothes" });
    expect(st.party.kit.worn.armour).toBeNull();
    expect(st.party.kit.worn.offhand).toBeNull();
    expect(st.party.kit.belt).toEqual([null, null, null]);
    expect(st.party.kit.bag).toEqual([]);
  });
  test("an old save loads with the start kit", () => {
    const { state: st, grid } = world();
    const old = clone(st);
    delete old.party.kit;
    const loaded: any = L.mergeSnapshot(old, clone(old), grid);
    expect(loaded.party.kit).toEqual(L.startKit("sellsword"));
  });
  test("a restarted party has it again", () => {
    const { state: st, grid } = world();
    bag(st, item("it9", "axe"));
    st.dead = { t: 0, by: "band", at: null };
    L.restartParty(st, grid);
    expect(st.party.kit).toEqual(L.startKit("sellsword"));
  });
  test("each calling gets its weapon skill's weapon, or a knife", () => {
    expect(L.startKit("hunter").worn.weapon.base).toBe("bow");
    expect(L.startKit("deserter").worn.weapon.base).toBe("spear");
    expect(L.startKit("witch").worn.weapon.base).toBe("staff");
    expect(L.startKit("peddler").worn.weapon.base).toBe("knife");
  });
  test("every base has a name in both languages, an icon key and only listed effects", () => {
    for (const [id, base] of Object.entries(L.ITEMS) as [string, any][]) {
      expect(base.icon).toBe(id);
      expect(L.ITEM_NAMES.en[id as keyof typeof L.ITEM_NAMES.en]).toBeTruthy();
      expect(L.ITEM_NAMES.uk[id as keyof typeof L.ITEM_NAMES.uk]).toBeTruthy();
      for (const k of Object.keys(base.effects)) expect(L.ITEM_EFFECTS).toContain(k);
    }
  });
});

describe("names and armour classes", () => {
  test("a title is the name, a word of quality that agrees with it, and the armour's class", () => {
    expect(L.itemTitle("brigandine", 3, "uk")).toBe("Бригандина Майстерна [Важка броня]");
    expect(L.itemTitle("scale", 0, "uk")).toBe("Луска Розбійника [Важка броня]");
    expect(L.itemTitle("lamellar", 2, "uk")).toBe("Ламеляр Добрий [Легка броня]");
    expect(L.itemTitle("boots", 3, "uk")).toBe("Чоботи Майстерні");
    expect(L.itemTitle("sword", 1, "uk")).toBe("Меч");
    expect(L.itemTitle("brigandine", 3, "en")).toBe("Masterwork Brigandine [Heavy armour]");
    expect(L.itemTitle("scale", 0, "en")).toBe("Brigand's Scale armour [Heavy armour]");
  });
  test("torso armour, and only it, has a class from the skill list", () => {
    for (const [id, base] of Object.entries(L.ITEMS) as [string, any][]) {
      expect(!!base.cls, id).toBe(base.slot === "armour");
      if (base.cls) expect(L.SKILLS).toContain(L.ARMOUR_CLASS[base.cls as "light" | "heavy"].skill);
    }
    for (const l of ["en", "uk"] as const) for (const id of Object.keys(L.ITEMS)) for (let q = 0; q < 4; q++) expect(L.itemTitle(id, q, l)).not.toContain("undefined");
  });
});

describe("armour pictures", () => {
  const looks = Object.entries(L.LOOKS) as [string, any][];
  test("every picture stands for a torso armour, its quality comes from its row, and its own name has both languages", () => {
    expect(looks.length).toBe(122);
    for (const [id, look] of looks) {
      expect(L.ITEMS[look.base as keyof typeof L.ITEMS].slot, id).toBe("armour");
      expect(look.q, id).toBe(((L.SHEET_QUALITY as Record<string, number[]>)[id.slice(0, 2)] || [0, 1, 2, 3])[Number(id[3]) - 1]);
      if (look.name) expect(!!look.name.en && !!look.name.uk, id).toBe(true);
    }
    const names = looks.flatMap(([, look]) => (look.name ? [look.name.uk] : []));
    expect(new Set(names).size).toBe(names.length);
  });
  test("a picture's name replaces base and quality, and only on the item it fits", () => {
    expect(L.itemTitle("brigandine", 3, "uk", "a1r4c3")).toBe("Придворна бригандина [Важка броня]");
    expect(L.itemTitle("scale", 0, "uk", "a3r1c3")).toBe("Луска Розбійника [Важка броня]");
    expect(L.itemTitle("plate", 3, "uk", "a1r4c3")).toBe("Лати Майстерні [Важка броня]");
    expect(L.itemTitle("brigandine", 3, "en", "a1r4c3")).toBe("Court brigandine [Heavy armour]");
  });
  test("a new item gets a fitting picture that is saved with it and named in the log", () => {
    const give = () => {
      const { state: st } = world();
      const events: any[] = [];
      L.grantItem(st, events, { id: "it9", base: "brigandine", q: 3, known: true });
      return { st, events, item: st.party.kit.bag.at(-1) as any };
    };
    const a = give(), b = give();
    const look = L.lookEntry(a.item.look) as any;
    expect(look).toMatchObject({ base: "brigandine" });
    expect([look.q, ...(look.qs || [])]).toContain(3);
    expect(b.item.look).toBe(a.item.look);
    expect(a.events[0].c).toBe(a.item.look);
    expect(L.cleanKit(a.st.party.kit, a.st.party.sheet)!.bag.at(-1)!.look).toBe(a.item.look);
  });
  test("a look that does not fit the base or the quality is dropped", () => {
    const { state: st } = world();
    L.grantItem(st, [], { id: "it9", base: "mail", q: 3, known: true });
    expect(L.lookEntry(st.party.kit.bag.at(-1).look)).toMatchObject({ base: "mail" });
    for (const wrong of ["a1r4c3", "knife:hunting-knife", "mail:rotten-ring-shirt"]) {
      st.party.kit.bag.at(-1).look = wrong;
      expect(L.cleanKit(st.party.kit, st.party.sheet)!.bag.at(-1)!.look, wrong).toBeUndefined();
    }
  });
});

describe("moves", () => {
  test("equip swaps with the bag and identifies the item; unequip puts it away", () => {
    const { state: st } = world();
    bag(st, item("it9", "axe", 2, false));
    const out: any = L.equipItem(st, "it9");
    expect(out.ok).toBe(true);
    expect(st.party.kit.worn.weapon).toMatchObject({ id: "it9", known: true });
    expect(st.party.kit.bag.map((i: any) => i.base)).toEqual(["sword"]);
    expect(L.eventText(st, out.events[0], "en")).toBe("Put on: Fine Axe.");
    expect(L.eventText(st, out.events[0], "uk")).toBe("Споряджено: Сокира Добра.");
    expect(L.unequipSlot(st, "weapon").ok).toBe(true);
    expect(st.party.kit.worn.weapon).toBeNull();
    expect(st.party.kit.bag.length).toBe(2);
  });
  test("a refused move answers an error word and changes nothing", () => {
    const { state: st } = world();
    bag(st, item("it9", "helmet"));
    const before = clone(st);
    expect(L.equipItem(st, "it9", "boots")).toEqual({ ok: false, error: "wrong_slot" });
    expect(L.equipItem(st, "nothing")).toEqual({ ok: false, error: "no_item" });
    expect(L.equipItem(st, "it0w")).toEqual({ ok: false, error: "already_worn" });
    expect(L.unequipSlot(st, "helmet")).toEqual({ ok: false, error: "no_item" });
    expect(L.unequipSlot(st, "tail")).toEqual({ ok: false, error: "wrong_slot" });
    expect(L.beltItem(st, "it9", 0)).toEqual({ ok: false, error: "wrong_slot" });
    expect(L.discardItem(st, "nothing")).toEqual({ ok: false, error: "no_item" });
    expect(L.useItem(st, "it9")).toEqual({ ok: false, error: "not_usable" });
    expect(st).toEqual(before);
  });
  test("a two-handed weapon empties the off hand, and a shield does not go beside it", () => {
    const { state: st } = world();
    bag(st, item("it9", "shield"), item("it10", "halberd"));
    expect(L.equipItem(st, "it9").ok).toBe(true);
    expect(L.equipItem(st, "it10").ok).toBe(true);
    expect(st.party.kit.worn.offhand).toBeNull();
    expect(st.party.kit.bag.map((i: any) => i.base).sort()).toEqual(["shield", "sword"]);
    expect(L.equipItem(st, "it9")).toEqual({ ok: false, error: "two_handed" });
  });
  test("a one-handed weapon may go into the off hand", () => {
    const { state: st } = world();
    bag(st, item("it9", "knife"), item("it10", "bow"));
    expect(L.equipItem(st, "it9", "offhand").ok).toBe(true);
    expect(st.party.kit.worn.offhand.base).toBe("knife");
    expect(L.equipItem(st, "it10", "offhand")).toEqual({ ok: false, error: "wrong_slot" });
  });
  test("a full bag refuses to take more", () => {
    const { state: st } = world();
    for (let i = 0; i < L.RULES.items.bagMax; i++) bag(st, item(`it${100 + i}`, "bandage"));
    expect(L.unequipSlot(st, "weapon")).toEqual({ ok: false, error: "bag_full" });
    expect(st.party.kit.worn.weapon.base).toBe("sword");
  });
  test("the belt holds three, swaps its places and gives back to the bag", () => {
    const { state: st } = world();
    bag(st, item("it1", "draught"), item("it2", "bandage"), item("it3", "bandage"), item("it4", "bandage"));
    for (const id of ["it1", "it2", "it3"]) expect(L.equipItem(st, id).ok).toBe(true);
    expect(L.equipItem(st, "it4")).toEqual({ ok: false, error: "belt_full" });
    expect(L.beltItem(st, "it4", 0).ok).toBe(true);
    expect(st.party.kit.belt.map((i: any) => i.id)).toEqual(["it4", "it2", "it3"]);
    expect(st.party.kit.bag.map((i: any) => i.id)).toEqual(["it1"]);
    expect(L.beltItem(st, "it3", 0).ok).toBe(true);
    expect(st.party.kit.belt.map((i: any) => i.id)).toEqual(["it3", "it2", "it4"]);
    expect(L.beltItem(st, "it2", null).ok).toBe(true);
    expect(st.party.kit.belt[1]).toBeNull();
    expect(L.beltItem(st, "it1", 3)).toEqual({ ok: false, error: "wrong_slot" });
  });
  test("a draught heals outside a fight and is spent", () => {
    const { state: st } = world();
    bag(st, item("it9", "draught"));
    expect(L.useItem(st, "it9")).toEqual({ ok: false, error: "full_health" });
    st.party.hp = 1;
    st.pause = { kind: "band", t: 0, strength: 5 };
    expect(L.useItem(st, "it9")).toEqual({ ok: false, error: "in_battle" });
    st.pause = null;
    const out: any = L.useItem(st, "it9");
    expect(out.ok).toBe(true);
    expect(st.party.hp).toBe(1 + Math.round(st.party.hpMax * 0.5));
    expect(st.party.kit.bag).toEqual([]);
    expect(L.eventText(st, out.events[0], "uk")).toBe("Використано: Цілющий відвар (+3 здоров’я).");
  });
  test("a dead party moves nothing", () => {
    const { state: st } = world();
    st.dead = { t: 0, by: "band", at: null };
    expect(L.unequipSlot(st, "weapon")).toEqual({ ok: false, error: "dead" });
  });
});

describe("routes", () => {
  test("equip, unequip, belt, discard and use are saved", () => {
    const files = new Map<string, string>();
    const host = {
      fs: {
        read: (p: string) => { const v = files.get(p); if (v === undefined) throw new Error("no file"); return v; },
        write: (p: string, s: string) => void files.set(p, s),
        remove: (p: string) => void files.delete(p),
      },
    };
    const call = (path: string, body?: unknown, method = "POST") => L.handleRoute({ method, path, body }, host) as any;
    call("/land/saves", { id: "w1", seed: "routes" });
    const stored = () => JSON.parse(files.get("saves/w1/state.json")!);
    const st = stored();
    st.party.kit.bag.push(item("it9", "draught"), item("it10", "axe"));
    files.set("saves/w1/state.json", JSON.stringify(st));
    expect(call("/land/saves/w1/equip", { item: "it10" }).status).toBe(200);
    expect(stored().party.kit.worn.weapon.base).toBe("axe");
    expect(call("/land/saves/w1/unequip", { slot: "weapon" }).status).toBe(200);
    expect(call("/land/saves/w1/belt", { item: "it9", at: 2 }).status).toBe(200);
    expect(stored().party.kit.belt[2].id).toBe("it9");
    expect(call("/land/saves/w1/belt", { item: "it9" }).status).toBe(409);
    expect(call("/land/saves/w1/use", { item: "it9" }).json.error).toBe("full_health");
    expect(call("/land/saves/w1/discard", { item: "it10" }).status).toBe(200);
    expect(stored().party.kit.bag.map((i: any) => i.id)).toEqual(["it0w"]);
  });
});

describe("load and the item pay", () => {
  test("a granted item lands in the bag, or is sold where it lands", () => {
    const { state: st } = world();
    const events: any[] = [];
    L.grantItem(st, events, item("it9", "mail", 1, false));
    expect(st.party.kit.bag.map((i: any) => i.base)).toEqual(["mail"]);
    expect(L.eventText(st, events[0], "en")).toBe("You received an unidentified item.");
    const purse = st.party.purse;
    L.grantItem(st, events, item("it10", "plate"));
    expect(st.party.kit.bag.length).toBe(1);
    const coins = Math.floor(L.valueOf("plate", 1, events[1].c) * 0.5);
    expect(st.party.purse).toBe(purse + coins);
    expect(st.ledger.in.sale).toBe(coins);
    expect(L.eventText(st, events[1], "uk")).toContain(`Для речі немає місця; продано: ${L.itemTitle("plate", 1, "uk", events[1].c)}, +`);
    expect(L.kitLoad(st.party.kit)).toBeLessThanOrEqual(L.loadCap(st.party.sheet));
  });
  test("the item pay kind grants one unidentified item, the same one for the same seed", () => {
    const pay = () => {
      const { state: st } = world("pay");
      const town = L.placeById(st, st.guild.place);
      const village = st.places.find((p: any) => p.kind === "village");
      st.party.at = [town.x, town.y];
      st.guild.board = [{ id: "c900", kind: "carry", target: village.id, rank: "F", reward: 20, due: 1e8, taken: false, done: true, refused: "broke", pay: { kind: "item", coins: 8 } }];
      // the guild takes "press" on a good roll only; the claim is paid through it
      for (let i = 0; i < 40; i++) {
        const copy = clone(st);
        copy.rngN = i;
        const out: any = L.settleContract(copy, "c900", "press");
        if (out.events.some((e: any) => e.k === "contractpay")) return copy;
      }
      throw new Error("never paid");
    };
    const a = pay(), b = pay();
    expect(a.party.kit.bag.length).toBe(1);
    expect(a.party.kit.bag[0].known).toBe(false);
    expect(a.party.kit.bag).toEqual(b.party.kit.bag);
    expect(L.ITEMS[a.party.kit.bag[0].base as keyof typeof L.ITEMS].rank).toBe("F");
  });
  test("the pay never rolls plain clothes, and keeps to the contract's rank", () => {
    const { state: st, grid } = world("rolls");
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      st.party.kit = L.startKit("sellsword");
      st.guild.board = [{ id: `c${1000 + i}`, kind: "carry", target: st.places.find((p: any) => p.kind === "village").id, rank: "F", reward: 20, due: 1e8, taken: false, done: true, refused: "broke", pay: { kind: "item", coins: 8 } }];
      const town = L.placeById(st, st.guild.place);
      st.party.at = [town.x, town.y];
      st.rngN = i;
      L.settleContract(st, `c${1000 + i}`, "press");
      for (const it of st.party.kit.bag) seen.add(it.base);
    }
    expect(seen.has("clothes")).toBe(false);
    expect(seen.size).toBeGreaterThan(8);
    for (const id of seen) expect(L.ITEMS[id as keyof typeof L.ITEMS].rank).toBe("F");
  });
  test("the pay kind appears on boards, with its share of the coins", () => {
    let seen: any = null;
    for (let i = 0; i < 200 && !seen; i++) seen = world(`board${i}`).state.guild.board.find((c: any) => c.pay.kind === "item");
    expect(seen.pay.coins).toBe(L.contractCoins("item", seen.reward));
    expect(seen.pay.coins).toBe(Math.ceil(seen.reward * L.RULES.payCoinFraction * L.RULES.payCoinRaise));
    expect(L.contractPayText(seen, "uk")).toBe(`${seen.pay.coins}: монети та річ`);
    expect(Object.values(L.RULES.payShares).reduce((a: any, b: any) => a + b, 0)).toBe(100);
  });
});

describe("snapshots", () => {
  const merged = (kit: any) => {
    const { state: st, grid } = world();
    const raw = clone(st);
    if (kit === undefined) delete raw.party.kit;
    else raw.party.kit = kit;
    st.party.kit.bag.push(item("it9", "axe"));
    return L.mergeSnapshot(st, raw, grid) as any;
  };
  const kitWith = (change: (k: any) => void) => {
    const k = L.startKit("sellsword");
    change(k);
    return k;
  };
  test("the page's kit is taken; without one the stored kit stays", () => {
    expect(merged(kitWith((k) => k.bag.push(item("it7", "club")))).party.kit.bag.map((i: any) => i.base)).toEqual(["club"]);
    expect(merged(undefined).party.kit.bag.map((i: any) => i.base)).toEqual(["axe"]);
    expect(merged({ v: 2 }).party.kit.bag.map((i: any) => i.base)).toEqual(["axe"]);
  });
  test("unknown bases, quality, ids and places are clamped", () => {
    const kit = merged(kitWith((k) => {
      k.bag.push(item("it1", "dragon"), item("it2", "club", 9), item("it2", "mace"), item("BAD ID", "mace"), item("it0w", "mace"));
      k.worn.boots = item("it3", "helmet");
      k.belt = [item("it4", "axe"), item("it5", "bandage", -4), null, item("it6", "draught")];
    })).party.kit;
    expect(kit.bag.map((i: any) => i.id)).toEqual(["it2", "it3", "it4"]);
    expect(kit.bag[0].q).toBe(3);
    expect(kit.worn.boots).toBeNull();
    expect(kit.belt.map((i: any) => i && i.id)).toEqual([null, "it5", null]);
    expect(kit.belt[1].q).toBe(0);
  });
  test("a shield beside a two-handed weapon goes to the bag", () => {
    const kit = merged(kitWith((k) => {
      k.worn.weapon = item("it1", "bow");
      k.worn.offhand = item("it2", "shield");
    })).party.kit;
    expect(kit.worn.offhand).toBeNull();
    expect(kit.bag.map((i: any) => i.base)).toEqual(["shield"]);
  });
  test("an overloaded bag loses from its end", () => {
    const st = merged(kitWith((k) => { for (let i = 0; i < 20; i++) k.bag.push(item(`it${10 + i}`, "mail")); }));
    expect(L.kitLoad(st.party.kit)).toBeLessThanOrEqual(L.loadCap(st.party.sheet));
    expect(st.party.kit.bag.map((i: any) => i.id)).toEqual(["it10", "it11"]);
    expect(st.party.kit.worn.weapon.base).toBe("sword");
  });
});

describe("the grid battle", () => {
  const sheet = () => L.newSheet("sellsword", { attrs: false });
  const wearing = (worn: Record<string, string>) => {
    const kit: any = L.startKit("sellsword");
    for (const [slot, base] of Object.entries(worn)) kit.worn[slot] = item(`t${slot}`, base);
    return L.gearOf(kit);
  };
  const make = (gear?: any, party: any = {}) => B.createBattle({ seed: "kit", foe: { kind: "band", size: 6, strength: 6 }, party: { mod: 1, sheet: sheet(), gear, companions: [], ...party } }) as any;
  test("no kit and the start kit give the same battle", () => {
    const a = make(), b = make(L.gearOf(L.startKit("sellsword")));
    expect(b.units).toEqual(a.units);
    B.autoBattle(a);
    B.autoBattle(b);
    expect(b).toEqual(a);
  });
  test("the weapon in hand sets the figure's type", () => {
    const types = Object.fromEntries(["sword", "axe", "greatsword", "spear", "halberd", "bow", "crossbow", "knife", "javelins", "staff"].map((w) => [w, B.unitById(make(wearing({ weapon: w })), "hero").type]));
    expect(types).toEqual({ sword: "line", axe: "line", greatsword: "line", spear: "spear", halberd: "spear", bow: "arch", crossbow: "arch", knife: "skirm", javelins: "skirm", staff: "mage" });
    const empty: any = L.emptyKit();
    expect(B.unitById(make(L.gearOf(empty)), "hero").type).toBe("line");
  });
  test("attack, armour and attributes act on the hero", () => {
    const plain = B.unitById(make(), "hero");
    expect(B.unitById(make(wearing({ weapon: "greatsword" })), "hero").pw).toBeCloseTo(plain.pw * 1.2);
    expect(B.unitById(make(wearing({ cloak: "cloak" })), "hero").per).toBeGreaterThan(plain.per);
    const cut = (gear: ReturnType<typeof wearing>) => B.RULES.armour.cut[B.unitById(make(gear), "hero").armour];
    expect(cut(wearing({ armour: "gambeson" }))).toBe(0.1);
    expect(cut(wearing({ armour: "mail", offhand: "shield" }))).toBe(0.2);
    expect(cut(wearing({ armour: "plate", helmet: "helmet" }))).toBe(0.3);
  });
  test("armour adds half steps while keeping the old protection at 2, 5 and 8 points", () => {
    const cuts = Array.from({ length: 10 }, (_, points) => B.RULES.armour.cut[B.armourTier(points)]);
    expect(cuts).toEqual([0, 0.05, 0.1, 0.1, 0.15, 0.2, 0.2, 0.25, 0.3, 0.3]);
  });
  test("armour cuts the blow and the preview shows the cut number", () => {
    const b = make(wearing({ armour: "mail" }));
    const bare = clone(b);
    delete B.unitById(bare, "hero").armour;
    const foe = b.units.find((u: any) => u.side === "them");
    const cut = B.preview(b, foe, B.unitById(b, "hero"));
    const target = B.unitById(bare, "hero");
    const full = B.preview(bare, foe, target);
    const light = B.preview(bare, foe, { ...target, armour: B.armourTier(1) });
    expect(cut.hi).toBeLessThan(full.hi);
    expect(light.expected).toBeCloseTo(full.expected * 0.95);
    expect(cut.expected).toBeCloseTo(full.expected * 0.8);
    expect(cut.mods).toContainEqual({ k: "armour", v: -20, damage: true });
    expect(full.mods.some((m: any) => m.k === "armour")).toBe(false);
  });
  test("the commander's modifier follows the weapon in hand, and its perks with it", () => {
    const sh = sheet();
    sh.skills.bows = { rank: 3, marks: 15 };
    expect(L.battleMod(sh, "F", 1)).toBe(3);
    expect(L.battleMod(sh, "F", 1, "blades")).toBe(1);
    expect(L.battleMod(sh, "F", 1, "bows")).toBe(3);
    sh.skills.arcana = { rank: 2, marks: 0 };
    expect(L.battleMod(sh, "F", 1, "arcana")).toBe(2);
    expect(L.battleMod(sh, "F", 1, null)).toBe(0);
    sh.skills.blades = { rank: 2, marks: 8 };
    sh.perks = ["riposte"];
    const hero = (worn: Record<string, string>) => B.unitById(make(wearing(worn), { sheet: sh }), "hero");
    expect(hero({}).perks).toEqual(["riposte"]);
    expect(hero({ weapon: "axe" }).perks || []).toEqual([]);
  });
  test("a fight's setup carries the hero's gear", () => {
    const { state: st, grid } = world();
    st.party.kit.worn.weapon = item("it9", "spear");
    st.pause = { kind: "beasts", t: 0, strength: 4, terrain: "." };
    const setup: any = L.battleSetup(st, grid);
    expect(setup.party.gear).toEqual({ skill: "polearms", atk: 1, armour: 0, attr: {} });
    expect(setup.party.mod).toBe(L.battleMod(st.party.sheet, "F", 1, "polearms"));
  });
});

describe("consumables, trophies and trade goods", () => {
  const GOODS = Object.keys(L.ITEMS).filter((id) => (L.ITEMS as any)[id].slot === "goods");
  const FOOD = ["provisions", "drink", "salve", "herbs"];
  test("every new base has a picture for each quality, and no contract pays it", () => {
    const pools = atlas.pools as Record<string, number[]>;
    for (const id of [...GOODS, ...FOOD]) {
      for (let q = 0; q < L.QUALITY.length; q++) expect(pools[`${id}:${q}`]?.length).toBeGreaterThan(0);
      expect((L.ITEMS as any)[id].rank).toBeNull();
    }
    expect(GOODS.length).toBe(12);
    for (const id of FOOD) expect((L.ITEMS as any)[id]).toMatchObject({ slot: "belt" });
  });
  test("goods are not worn or belted, and a snapshot keeps them in the bag", () => {
    const { state: st } = world();
    bag(st, item("g1", "hide"));
    expect(L.equipItem(st, "g1", null)).toEqual({ ok: false, error: "wrong_slot" });
    expect(L.beltItem(st, "g1", 0)).toEqual({ ok: false, error: "wrong_slot" });
    const raw = clone(st.party.kit);
    raw.worn.trinket = item("g2", "gems");
    const kit: any = L.cleanKit(raw, st.party.sheet);
    expect(kit.worn.trinket).toBeNull();
    expect(kit.bag.map((i: any) => i.base)).toContain("gems");
  });
  test("food heals from the belt like a draught, by its own share", () => {
    const { state: st } = world();
    bag(st, item("f1", "provisions"));
    st.party.hp = 1;
    const out: any = L.useItem(st, "f1");
    expect(out.ok).toBe(true);
    expect(st.party.hp).toBe(1 + Math.max(1, Math.round(st.party.hpMax * 0.15)));
  });
  test("a won fight with wolves or boars sometimes leaves a named trophy; vermin and the dead leave their own; a lost fight never", () => {
    const run = (family: string, band: string, seed: string) => {
      const { state, grid } = world(seed);
      state.pause = { kind: "beasts", t: 1, strength: 4, family };
      L.resolveBattle(state, grid, { band, hero: 0.8 });
      return state.party.kit.bag.filter((i: any) => i.id.startsWith("tr"));
    };
    const seeds = Array.from({ length: 24 }, (_, i) => `trophy-${i}`);
    for (const [family, allowed] of [["wolves", ["hide", "fang"]], ["boars", ["hide", "fang"]]] as const) {
      const drops = seeds.map((sd) => run(family, "full", sd)).flat();
      expect(drops.length).toBeGreaterThan(3);
      expect(drops.length).toBeLessThan(22);
      for (const d of drops) {
        expect(allowed).toContain(d.base);
        expect(d.known).toBe(true);
      }
    }
    for (const [family, allowed] of [["vermin", ["fur", "fang"]], ["dead", ["cloth", "fang"]]] as const) {
      const drops = seeds.map((sd) => run(family, "full", sd)).flat();
      expect(drops.length).toBeGreaterThan(3);
      for (const d of drops) expect(allowed).toContain(d.base);
      expect(seeds.every((sd) => run(family, "miss", sd).length === 0)).toBe(true);
    }
    expect(seeds.every((sd) => run("wolves", "miss", sd).length === 0)).toBe(true);
    const again = (sd: string) => run("wolves", "full", sd).map((i: any) => `${i.id}:${i.base}:${i.q}`);
    expect(seeds.slice(0, 6).map(again)).toEqual(seeds.slice(0, 6).map(again));
  }, 60000);
});
