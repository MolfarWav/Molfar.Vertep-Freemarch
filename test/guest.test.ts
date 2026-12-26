// Somebody the party sees to a place: how they are met, what the way asks of the party, what it pays, and what
// a model may say of them.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import * as L from "../plugins/land/plugin.js";
import * as Mem from "../plugins/memory/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import { game } from "@/game/store";
import { Encounter } from "@/ui/Encounter";
import { GuestAsk } from "@/ui/Guest";
import { QuestsTab } from "@/ui/quests/Quests";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const fresh = (seed = "guest") => {
  const { state, grid } = L.newWorld({ seed });
  state.party.hp = state.party.hpMax;
  return { st: state as any, grid: grid as any };
};
const settled = (st: any) => st.places.filter((p: any) => ["town", "village"].includes(p.kind));
const stand = (st: any, p: any) => {
  st.party.at = [p.x, p.y];
  st.party.path = [];
};
/** A search that ends with a person instead of nothing. */
function found(seed = "guest") {
  const w = fresh(seed);
  for (const p of settled(w.st)) p.found = true;
  L.advance(w.st, w.grid, 10);
  for (let i = 0; i < 400; i++) {
    const c = clone(w.st);
    c.clock.t += i * 10;
    const s = c.sites[i % c.sites.length];
    if (s.gone || s.foe) continue;
    c.party.at = [s.x, s.y];
    c.pause = { kind: "site", t: c.clock.t, site: s.id };
    const out: any = L.resolve(c, w.grid, "explore");
    if (out.result.found === "guest") return { st: c, grid: w.grid, site: s, out };
  }
  throw new Error("nobody found");
}
/** The same, taken along. */
function walking(seed?: string) {
  const w = found(seed);
  L.resolve(w.st, w.grid, "accept");
  return { st: w.st, grid: w.grid, g: w.st.guest, to: L.placeById(w.st, w.st.guest.to) };
}
const steps = (w: any, minutes: number) => {
  const events: any[] = [];
  for (let left = minutes; left > 0; ) {
    const out: any = L.advance(w.st, w.grid, Math.min(left, 60));
    events.push(...out.events);
    if (w.st.pause) L.resolve(w.st, w.grid, w.st.pause.kind === "traveller" || w.st.pause.kind === "quest" ? "pass" : "fight");
    left -= Math.max(out.used, 10);
  }
  return events;
};

describe("found at a place of interest", () => {
  test("a search that would end with nothing may find a person, bound for the nearest town the party knows", () => {
    const { st, site } = found();
    const g = st.pause.guest;
    expect(st.pause.kind).toBe("guest");
    expect(L.GUEST_KINDS[g.kind as "pilgrim"].how).toBe("found");
    expect(g).toMatchObject({ site: site.id });
    const far = (p: any) => Math.max(Math.abs(p.x - site.x), Math.abs(p.y - site.y));
    const towns = st.places.filter((p: any) => p.kind === "town" && p.found);
    expect(g.to).toBe(towns.sort((a: any, b: any) => far(a) - far(b))[0].id);
    expect(L.plainEncounter(st, "en")).toBe(L.GUEST_KINDS[g.kind as "pilgrim"].story.en);
  });
  test("accepted, they walk with the party as a guest: no companion, no place on the battle board", () => {
    const { st, grid } = found();
    const mates = clone(st.party.mates || []);
    const g = clone(st.pause.guest);
    const out: any = L.resolve(st, grid, "accept");
    expect(out.events.map((e: any) => e.k)).toEqual(["guestjoin"]);
    expect(st.pause).toBeNull();
    expect(st.guest).toMatchObject({ id: g.id, name: g.name, to: g.to, hurt: false, due: st.clock.t + L.guestDays(st, g) * 1440 });
    expect(st.party.mates || []).toEqual(mates);
    expect(L.eventText(st, out.events[0], "uk")).toContain(g.name);
  });
  test("passed by, nothing is owed", () => {
    const { st, grid } = found();
    const g = clone(st.standing);
    expect((L.resolve(st, grid, "pass") as any).result.kind).toBe("pass");
    expect(st.guest || null).toBeNull();
    expect(st.standing).toEqual(g);
  });
  test("one at a time: with a guest on the road the search finds nobody", () => {
    const { st, grid, g } = walking();
    let nobody = 0;
    for (let i = 0; i < 300; i++) {
      const c = clone(st);
      c.clock.t += i * 10;
      const s = c.sites[i % c.sites.length];
      if (s.gone || s.foe) continue;
      c.pause = { kind: "site", t: c.clock.t, site: s.id };
      if ((L.resolve(c, grid, "explore") as any).result.found === "nothing") nobody++;
      expect(c.pause?.kind).not.toBe("guest");
      expect(c.guest.id).toBe(g.id);
    }
    expect(nobody).toBeGreaterThan(0);
  });
});

describe("asking in a town or village", () => {
  /** walks into settlements day after day until somebody asks */
  const asked = () => {
    const w = fresh("guest-ask");
    for (const p of settled(w.st)) p.found = true;
    w.st.band.cooldown = 1e8;
    for (let i = 0; i < 400; i++) {
      const p = settled(w.st)[i % settled(w.st).length];
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => [p.x + x, p.y + y]).find(([x, y]) => L.passable(w.grid, x, y));
      if (!near) continue;
      w.st.party.at = near;
      w.st.party.path = [];
      w.st.pause = null;
      w.st.party.hp = w.st.party.hpMax;
      w.st.party.stamina = 100;
      w.st.clock.t += 1440;
      L.travelTo(w.st, w.grid, p.x, p.y);
      for (let k = 0; k < 40 && w.st.party.path.length && !w.st.pause; k++) L.advance(w.st, w.grid, 10);
      if (w.st.guestAsk) return { ...w, at: p };
    }
    throw new Error("nobody asked");
  };
  const w = asked();
  test("they wait a day on the settlement's page, with no pause, for a place the party knows", () => {
    expect(w.st.pause).toBeNull();
    const ask = L.guestAskHere(w.st)!;
    expect(ask.from).toBe(w.at.id);
    expect(L.GUEST_KINDS[ask.kind as "elder"].how).toBe("asks");
    expect(L.placeById(w.st, ask.to).found).toBe(true);
    expect(ask.to).not.toBe(w.at.id);
    const e = w.st.log.find((x: any) => x.k === "guestask");
    expect(L.eventText(w.st, e, "en")).toContain(L.guestWord(ask, "en"));
    expect(L.eventText(w.st, e, "uk")).toContain(L.guestWord(ask, "uk"));
    const late = clone(w.st);
    late.clock.t += L.RULES.guest.wait;
    expect(L.guestAskHere(late)).toBeNull();
  });
  test("taken along there, not elsewhere and not twice", () => {
    const st = clone(w.st);
    const away = clone(st);
    away.party.at = [0, 0];
    expect(L.takeGuest(away)).toMatchObject({ ok: false, error: "no_guest" });
    const id = st.guestAsk.id;
    expect((L.takeGuest(st) as any).ok).toBe(true);
    expect(st.guest.id).toBe(id);
    expect(st.guest.until).toBeUndefined();
    expect(st.guestAsk).toBeNull();
    expect(L.takeGuest(st)).toMatchObject({ ok: false, error: "with_guest" });
  });
  test("the page shows who asks, where to and for how much", () => {
    const g = game();
    g.st = clone(w.st);
    g.grid = w.grid;
    const html = renderToStaticMarkup(createElement(GuestAsk));
    expect(html).toContain(w.st.guestAsk.name);
    expect(html).toContain(L.placeById(w.st, w.st.guestAsk.to).name);
    g.st = null as any;
  });
});

describe("the way", () => {
  test("brought there: coins, experience and the place's thanks", () => {
    const w = walking();
    const { st, grid, g, to } = w;
    const purse = st.party.purse, xp = st.party.xp;
    const near = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]].map(([x, y]) => [to.x + x, to.y + y]).find(([x, y]) => L.passable(grid, x, y))!;
    st.party.at = near;
    st.sites = [];
    st.lairs = [];
    st.band.cooldown = 1e8;
    st.party.stamina = 100;
    L.travelTo(st, grid, to.x, to.y);
    const events: any[] = [];
    for (let k = 0; k < 60 && st.guest; k++) events.push(...(L.advance(st, grid, 10) as any).events);
    const home = events.find((e) => e.k === "guesthome");
    expect(home).toMatchObject({ a: to.id, c: g.name, n: g.reward });
    expect(st.guest).toBeNull();
    expect(st.party.purse).toBe(purse + g.reward);
    expect(st.party.xp).toBeGreaterThanOrEqual(xp + L.questXp("trifle"));
    expect(st.standing.g[to.id]).toBeGreaterThan(0);
    expect(Mem.deedOf(st, {}, home)!.text).toBe(`The party brought ${g.name} safely to ${to.name}.`);
  });
  test("a fight run from hurts the guest, and the second time they are lost", () => {
    const { st, grid, g } = walking();
    const flee = () => {
      for (let i = 0; i < 200; i++) {
        st.party.hp = st.party.hpMax;
        st.pause = { kind: "beasts", t: st.clock.t, strength: 1, terrain: ".", family: "wolves", count: 1 };
        const out: any = L.resolve(st, grid, "flee");
        if (out.result.ok) return out.events.map((e: any) => e.k);
        if (!st.guest || st.guest.hurt) return out.events.map((e: any) => e.k);
      }
      throw new Error("never got away");
    };
    expect(flee()).toContain("guesthurt");
    expect(L.guestPay(st.guest)).toBe(Math.max(1, Math.round(g.reward * L.RULES.guest.hurt)));
    let events: string[] = [];
    for (let i = 0; i < 20 && st.guest; i++) events = flee();
    expect(events).toContain("guestlost");
    expect(st.guest).toBeNull();
    expect(st.standing.g[g.to]).toBeLessThan(0);
  });
  test("a party carried off to town arrives without them", () => {
    const { st, grid } = walking();
    st.party.hp = 1;
    st.pause = { kind: "beasts", t: st.clock.t, strength: 12, terrain: ".", family: "wolves", count: 3 };
    for (let i = 0; i < 40 && st.guest; i++) {
      st.party.hp = 1;
      st.pause = { kind: "beasts", t: st.clock.t, strength: 12, terrain: ".", family: "wolves", count: 3 };
      const out: any = L.resolve(st, grid, "fight");
      if (out.result.fight.downed) {
        expect(st.guest).toBeNull();
        expect(out.events.some((e: any) => e.k === "guestlost")).toBe(true);
        return;
      }
      st.guest && (st.guest.hurt = false);
    }
    throw new Error("the party never fell");
  });
  test("too late: they go on with others at the dawn after the last day", () => {
    const w = walking();
    w.st.guest.due = w.st.clock.t + 60;
    w.st.party.rest = null;
    const events = steps(w, 1500);
    expect(events.some((e) => e.k === "guestlate")).toBe(true);
    expect(w.st.guest || null).toBeNull();
  });
  test("parting costs little in a settlement and more on the road", () => {
    const a = walking(), b = walking();
    stand(a.st, settled(a.st).find((p: any) => p.id !== a.g.to));
    b.st.party.at = [b.st.sites[0].x, b.st.sites[0].y];
    expect((L.dropGuest(a.st) as any).events[0].k).toBe("guestleft");
    expect((L.dropGuest(b.st) as any).ok).toBe(true);
    expect(a.st.standing.g[a.g.to]).toBe(L.RULES.guest.standing.parted);
    expect(b.st.standing.g[b.g.to]).toBe(L.RULES.guest.standing.left);
    expect(L.dropGuest(a.st)).toMatchObject({ ok: false, error: "no_guest" });
  });
  test("no border is crossed with a guest", () => {
    const { st, grid } = walking();
    const world: any = { start: "v01", provinces: [{ id: "v01", neighbours: ["v02"] }, { id: "v02", neighbours: ["v01"] }], kingdoms: [] };
    st.province = { ...st.province, id: "v01" };
    expect(L.crossInto(st, grid, world, "v02", () => null)).toEqual({ error: "with_guest" });
  });
});

describe("the page's snapshot", () => {
  test("a guest, one who asks and one just met are kept; a wrong kind, place or pay is not", () => {
    const { st, grid, g } = walking();
    expect(L.mergeSnapshot(st, clone(st), grid).guest).toEqual(st.guest);
    const raw = clone(st);
    raw.guest.reward = 1e9;
    raw.guest.due = 1e9;
    raw.guest.name = "x".repeat(90);
    const kept = L.mergeSnapshot(st, raw, grid).guest;
    expect(kept.reward).toBeLessThanOrEqual(L.RULES.job.reward.trifle[1] * L.RULES.ranks.length);
    expect(kept.due).toBeLessThanOrEqual(g.t + 60 * 1440);
    expect(kept.name.length).toBe(40);
    for (const bad of [{ kind: "dragon" }, { to: "nowhere" }, { id: "../x" }, { kind: "constructor" }]) {
      const r = clone(st);
      Object.assign(r.guest, bad);
      expect(L.mergeSnapshot(st, r, grid).guest).toBeNull();
    }
    const f = found();
    expect(L.mergeSnapshot(f.st, clone(f.st), f.grid).pause).toEqual(f.st.pause);
  });
});

describe("the model's words", () => {
  const { st } = found("guest-words");
  const g = st.pause.guest;
  test("voice knows every kind land has", () => expect(Object.keys(V.GUEST_WORDS).sort()).toEqual(Object.keys(L.GUEST_KINDS).sort()));
  test("the ask stays within its budget and ends whole for every kind, place and long words", () => {
    let most = 0;
    for (const kind of Object.keys(L.GUEST_KINDS)) for (const place of settled(st)) {
      const words = { places: Object.fromEntries(st.places.map((p: any) => [p.id, { name: "N".repeat(40), words: "w".repeat(400) }])) };
      const ask = V.guestAsk(st, { ...g, kind, to: place.id, from: st.places[0].id, site: undefined }, words);
      expect(ask.endsWith('{"name": "", "story": ""}')).toBe(true);
      most = Math.max(most, ask.length);
    }
    expect(most).toBeLessThanOrEqual(V.BUDGET.guest);
  });
  test("a name and a story are taken while they ask; later the name stays; rubbish changes nothing", () => {
    const c = clone(st);
    expect(L.tellGuest(c, g.id, V.cleanGuestWords({ name: "Odarka Sorry-Boot", story: "My boot is in the bog. I am here." }))).toBe(true);
    expect(c.pause.guest).toMatchObject({ name: "Odarka Sorry-Boot", story: "My boot is in the bog. I am here." });
    expect(L.guestStory(c.pause.guest, "uk")).toBe("My boot is in the bog. I am here.");
    L.resolve(c, null as any, "accept");
    L.tellGuest(c, g.id, { name: "Another", story: "Later." });
    expect(c.guest).toMatchObject({ name: "Odarka Sorry-Boot", story: "Later." });
    expect(L.tellGuest(c, "g999", { story: "x" })).toBe(false);
    expect(V.cleanGuestWords({ name: "A", story: "" })).toBeNull();
    expect(V.cleanGuestWords({ name: "A <b>", story: "Yes." })).toEqual({ story: "Yes." });
    const taken = clone(st);
    L.tellGuest(taken, g.id, { name: taken.people[0].name, story: "S." });
    expect(taken.pause.guest.name).toBe(g.name);
  });
  test("the table's stories fit the window and name no one", () => {
    for (const [k, K] of Object.entries(L.GUEST_KINDS) as any) for (const l of ["en", "uk"]) {
      expect([k, K.story[l].length <= 240]).toEqual([k, true]);
      expect(K.story[l]).not.toMatch(/[—–0-9]/);
      expect(K[l].length).toBe(2);
    }
  });
});

describe("the screens", () => {
  test("the meeting shows the words, the terms and both choices; the quests page shows the guest", () => {
    const { st, grid } = found();
    const g = game();
    g.st = st;
    g.grid = grid;
    g.encounter = { kind: "guest", t: st.pause.t, phase: "choose", text: L.plainEncounter(st, "en"), line: "", toEnd: false };
    const html = renderToStaticMarkup(createElement(Encounter));
    expect(html).toContain(st.pause.guest.name);
    expect(html).toContain(L.placeById(st, st.pause.guest.to).name);
    expect(html.match(/<button[^>]* class="btn|<button class="btn/g)!.length).toBe(2);
    g.encounter = null;
    L.resolve(st, grid, "accept");
    expect(renderToStaticMarkup(createElement(QuestsTab, { paged: false }))).toContain(st.guest.name);
    g.st = null as any;
  });
});
