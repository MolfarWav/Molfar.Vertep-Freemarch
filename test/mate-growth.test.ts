// A companion grows and can be dressed: XP and levels beside the hero's, marks on their own sheet,
// attribute points and perk picks, gear out of the party's one bag, and all of it kept through a parting and a save.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import * as B from "../plugins/battle/plugin.js";

function world(seed = "growth") {
  const w = L.newWorld({ seed, lang: "en" });
  return { st: w.state as any, grid: w.grid as any };
}
const c1 = (st: any) => (L.companionsOf(st) as any[])[0];
const person = (st: any) => L.personById(st, c1(st).id);
const give = (st: any, id: string, base: string) => st.party.kit.bag.push({ id, base, q: 1, known: true });

describe("levels and skills", () => {
  test("they start at level 1 of their rank and gain the XP the hero gains", () => {
    const { st } = world();
    expect([c1(st).rank, c1(st).level, c1(st).xp]).toEqual(["F", 1, 0]);
    const events: any[] = [];
    L.awardXp(st, events, L.xpToNext("F", 1) + L.xpToNext("F", 2) + L.xpToNext("F", 3));
    expect([c1(st).level, st.party.level]).toEqual([4, 4]);
    expect(c1(st).sheet.free).toBe(st.party.sheet.free);
    expect(events.some((e) => e.k === "mateup" && e.a === c1(st).id && e.n === 4)).toBe(true);
  });
  test("a point and a perk pick go to their own sheet", () => {
    const { st } = world();
    L.awardXp(st, [], 100000);
    const free = c1(st).sheet.free;
    const heroFree = st.party.sheet.free;
    expect(free).toBeGreaterThan(0);
    expect(L.spendPoint(st, "agi", "c1").ok).toBe(true);
    expect(c1(st).sheet.attrs.agi).toBe(L.RULES.sheet.attrStart + 1);
    expect([c1(st).sheet.free, st.party.sheet.free]).toEqual([free - 1, heroFree]);
    person(st).fighter.sheet.skills.bows = { rank: 2, marks: 8 };
    expect(L.choosePerk(st, "steady_aim", "c1").ok).toBe(true);
    expect(c1(st).sheet.perks).toEqual(["steady_aim"]);
    expect(st.party.sheet.perks || []).toEqual([]);
  });
  test("they practise their own trade beside the hero", () => {
    const { st } = world();
    for (let i = 0; i < 3; i++) L.markSkill(st, [], "scouting", 100 + i);
    expect(c1(st).sheet.skills.scouting).toEqual(expect.objectContaining({ rank: 1, marks: 3 }));
    expect(c1(st).sheet.skills.haggling).toBeUndefined();
  });
});

describe("gear", () => {
  test("a thing goes from the party's bag onto them and back, and counts in a fight", () => {
    const { st } = world();
    give(st, "w1", "sword");
    give(st, "a1", "mail");
    const before = B.createBattle({ seed: "g", party: L.partyOf(st), foe: { kind: "beasts", strength: 1, count: 1 } }).units.find((u: any) => u.who === "c1") as any;
    expect(before.type).toBe("arch");
    expect(L.equipMate(st, "c1", "w1", null).ok).toBe(true);
    expect(L.equipMate(st, "c1", "a1", null).ok).toBe(true);
    expect(st.party.kit.bag.map((i: any) => i.id)).toEqual([]);
    const armed = B.createBattle({ seed: "g", party: L.partyOf(st), foe: { kind: "beasts", strength: 1, count: 1 } }).units.find((u: any) => u.who === "c1") as any;
    expect(armed.type).toBe("line");
    expect(armed.armour).toBeGreaterThan(0);
    expect(L.unequipMate(st, "c1", "weapon").ok).toBe(true);
    expect(st.party.kit.bag.map((i: any) => i.id)).toEqual(["w1"]);
    expect(L.equipMate(st, "c1", "nothing", null).error).toBe("no_item");
    expect(L.equipMate(st, "c9", "w1", null).error).toBe("no_one");
  });
  test("who leaves hands the things back, and a parting by choice needs room for them", () => {
    const { st } = world();
    for (const m of st.party.mates) m.terms = "hired";
    give(st, "w1", "sword");
    L.equipMate(st, "c1", "w1", null);
    for (let i = 0; i < L.RULES.items.bagMax; i++) give(st, `f${i}x`, "knife");
    expect(L.partWays(st, "c1").error).toBe("bag_full");
    st.party.kit.bag = [];
    expect(L.partWays(st, "c1").ok).toBe(true);
    expect(st.party.kit.bag.map((i: any) => i.id)).toEqual(["w1"]);
  });
});

describe("the save", () => {
  test("a snapshot keeps their XP, sheet and gear; an older page cannot take them back", () => {
    const { st, grid } = world();
    const old = JSON.parse(JSON.stringify(st));
    give(st, "a1", "mail");
    L.equipMate(st, "c1", "a1", null);
    L.awardXp(st, [], 500);
    const saved = L.mergeSnapshot(old, JSON.parse(JSON.stringify(st)), grid) as any;
    expect(c1(saved).xp).toBe(500);
    expect(c1(saved).level).toBe(c1(st).level);
    expect(c1(saved).gear.armour).toBeGreaterThan(0);
    const stale = L.mergeSnapshot(saved, old, grid) as any;
    expect(c1(stale).xp).toBe(500);
  });
});

describe("a talk of two", () => {
  test("the prompt speaks to a comrade, with no hearsay and no village of their own", () => {
    const files = new Map<string, string>();
    files.set("talk-presets.json", JSON.stringify({ active: "classic" })); // these tests read the Classic layout
    const asked: any[] = [];
    const host: any = {
      fs: {
        read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
        write: (p: string, v: string) => void files.set(p, v),
        remove: () => {},
      },
      llm: { results: {} as any, pending: null as any, request(key: string, req: any) { this.pending = { key, req }; } },
    };
    const ask = (path: string, body: any) => {
      const req: any = { method: "POST", path, body, query: {} };
      host.llm.results = {};
      for (let pass = 0; pass < 4; pass++) {
        host.llm.pending = null;
        const out: any = L.handleRoute(req, host) ?? V.handleRoute(req, host);
        if (!out?.__llmPending) return out;
        asked.push(host.llm.pending.req);
        host.llm.results = { [host.llm.pending.key]: { text: "", model: "error", error: "no model" } };
      }
      throw new Error("the route kept asking");
    };
    ask("/land/saves", { seed: "talk-of-two", lang: "en" });
    const state = JSON.parse(files.get("saves/w1/state.json") as string);
    const mate = state.party.mates[0];
    state.fighters.find((p: any) => p.id === mate.id).place = state.guild.place || state.people.find((p: any) => p.place).place;
    files.set("saves/w1/state.json", JSON.stringify(state));
    ask("/voice/w1/talk", { person: mate.id, text: "How are you holding up?" });
    const prompt = asked.at(-1).messages.at(-1).content as string;
    expect(prompt).toContain("You are the player's companion");
    expect(prompt).toContain(", archer.");
    expect(prompt).not.toContain("Keep the talk to");
  });
});

describe("their belt", () => {
  const armed = () => {
    const { st, grid } = world("belt");
    give(st, "d1", "draught");
    give(st, "b1", "bandage");
    return { st, grid };
  };
  const unit = (b: any, who: string) => b.units.find((u: any) => u.who === who);
  test("a draught goes to their belt, back again, and is used on them outside a fight", () => {
    const { st } = armed();
    expect(L.equipMate(st, "c1", "d1", null).ok).toBe(true);
    expect(person(st).fighter.kit.belt[0].id).toBe("d1");
    expect(L.beltItem(st, "d1", null, "c1").ok).toBe(true);
    expect(st.party.kit.bag.map((i: any) => i.id)).toEqual(["b1", "d1"]);
    expect(L.useItem(st, "d1", "c1").error).toBe("full_health");
    st.party.mates[0].hp = 0.4;
    const out: any = L.useItem(st, "d1", "c1");
    expect(out.ok).toBe(true);
    expect(st.party.mates[0].hp).toBeCloseTo(0.9);
    expect(out.events[0].k).toBe("mateused");
    expect(st.party.kit.bag.map((i: any) => i.id)).toEqual(["b1"]);
    expect(st.party.kit.belt.every((x: any) => !x)).toBe(true);
  });
  test("they drink from their own belt in a fight, nobody else does, and the thing is gone afterwards", () => {
    const { st } = armed();
    L.beltItem(st, "d1", 0, "c1");
    const setup = L.partyOf(st);
    const b: any = B.createBattle({ seed: "belt", party: setup, foe: { kind: "beasts", strength: 1, count: 1 } });
    expect(b.belt).toEqual([{ id: "d1", base: "draught", heal: 0.5, who: "c1" }]);
    // put the turn on them, and first on the hero, who may not take what is on their belt
    b.phase = "fight";
    const me = unit(b, "c1");
    me.c = 0;
    me.r = 0;
    me.pool = Math.ceil(me.per * me.count * 0.3);
    b.order = [b.units.find((u: any) => u.who === "hero").id, me.id];
    b.turn = 0;
    expect(B.act(b, { k: "drink", item: "d1" }).error).toBe("item");
    b.turn = 1;
    expect(B.act(b, { k: "drink", item: "d1" }).ok).toBe(true);
    expect(b.drunk).toEqual(["d1"]);
    const out: any = B.outcomeOf(b);
    st.pause = { kind: "beasts", t: st.clock.t, strength: 1, family: "wolves" };
    const { grid } = world("belt");
    L.resolveBattle(st, grid, out);
    expect(person(st).fighter.kit.belt.every((x: any) => !x)).toBe(true);
  });
  test("who leaves hands the belt back too", () => {
    const { st } = armed();
    for (const m of st.party.mates) m.terms = "hired";
    L.beltItem(st, "d1", 0, "c1");
    expect(L.partWays(st, "c1").ok).toBe(true);
    expect(st.party.kit.bag.map((i: any) => i.id).sort()).toEqual(["b1", "d1"]);
  });
});

describe("a companion the game steers", () => {
  test("drinks from their own belt when badly hurt, and only then", () => {
    const { st } = world("sip");
    give(st, "d1", "draught");
    L.beltItem(st, "d1", 0, "c1");
    const b: any = B.createBattle({ seed: "sip", party: L.partyOf(st), foe: { kind: "beasts", strength: 1, count: 1 } });
    const me = b.units.find((u: any) => u.who === "c1");
    b.phase = "fight";
    me.c = 0;
    me.r = 0;
    b.order = [me.id];
    b.turn = 0;
    expect((B.planTurn(b) as any).action.k).not.toBe("drink");
    me.pool = Math.ceil(me.per * me.max * 0.2);
    expect((B.planTurn(b) as any).action).toEqual({ k: "drink", item: "d1" });
  });
});

describe("the guild's trainer", () => {
  const atGuild = () => {
    const { st, grid } = world("train");
    const town = L.placeById(st, st.guild.place);
    st.party.at = [town.x, town.y];
    st.party.purse = 500;
    return { st, grid };
  };
  test("a companion learns their own trade for coins and days", () => {
    const { st, grid } = atGuild();
    const offer = L.trainOffer(st, "bows", "c1") as any;
    expect([offer.next, offer.price, offer.days, offer.here]).toEqual([2, 40, 4, true]);
    const t0 = st.clock.t;
    const out: any = L.trainSkill(st, grid, "bows", "c1");
    expect(out.error).toBeUndefined();
    expect(c1(st).sheet.skills.bows.rank).toBe(2);
    expect(st.party.sheet.skills.bows).toBeUndefined();
    expect(st.clock.t - t0).toBe(4 * 1440);
    expect(out.events.at(-1).k).toBe("mateskill");
    expect(L.trainOffer(st, "bows", "c1")).toBeNull();
  });
  test("not what they never held, not away from the guild, not without coins", () => {
    const { st, grid } = atGuild();
    expect(L.trainOffer(st, "haggling", "c1")).toBeNull();
    expect((L.trainSkill(st, grid, "haggling", "c1") as any).error).toBe("bad skill");
    expect((L.trainSkill(st, grid, "bows", "c9") as any).error).toBe("no_one");
    st.party.purse = 0;
    expect((L.trainSkill(st, grid, "bows", "c1") as any).error).toBe("no_coins");
    st.party.at = [0, 0];
    expect((L.trainOffer(st, "bows", "c1") as any).here).toBe(false);
    expect((L.trainSkill(st, grid, "bows", "c1") as any).error).toBe("not_here");
  });
});

describe("another painted face", () => {
  test("one who walks with the hero may take another; a snapshot still cannot", () => {
    const { st, grid } = world("face");
    const id = c1(st).id;
    expect(L.bindLook(st, id, { face: "human-m-07", sex: "m", age: 33 }).ok).toBe(true);
    const out: any = L.chooseLook(st, id, "human-m-12");
    expect(out.ok).toBe(true);
    expect(person(st).look).toEqual({ face: "human-m-12", sex: "m", age: 33 });
    const page = JSON.parse(JSON.stringify(st));
    page.fighters.find((p: any) => p.id === id).look = { face: "elf-m-01", sex: "m", age: 33 };
    expect(L.personById(L.mergeSnapshot(st, page, grid) as any, id)!.look.face).toBe("human-m-12");
    expect(L.chooseLook(st, id, "not a face").error).toBe("bad_look");
    expect(L.chooseLook(st, st.band.leader, "human-m-12").error).toBe("no_one");
  });
});
