// Stored road companies and lords' households: records, levels, wins and losses, deeds, the world book.
import { afterEach, describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as D from "../plugins/dm/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const C0 = JSON.parse(JSON.stringify(L.RULES.companies));
const G0 = { ...L.RULES.roam.guard };
afterEach(() => {
  Object.assign(L.RULES.companies, JSON.parse(JSON.stringify(C0)));
  Object.assign(L.RULES.roam.guard, G0);
});
const DAY = 1440;
const world = (seed = "companies") => {
  const w: any = L.newWorld({ seed });
  return { st: w.state, grid: w.grid };
};
const live = (st: any, grid: any, days: number) => {
  const end = st.clock.t + days * DAY;
  while (st.clock.t < end) {
    const out = L.advance(st, grid, Math.min(720, end - st.clock.t));
    if (out.pause) st.pause = null;
    else if (!out.used) break;
  }
};

describe("stored road companies", () => {
  test("a new world stores one company a round, with a name of the world's language, members and a level", () => {
    const { st } = world();
    expect(st.companies.length).toBe(L.RULES.traffic.companies);
    const ids = new Set();
    for (const c of st.companies) {
      expect(c.kind).toBe("company");
      expect(c.id).toMatch(/^co\d+$/);
      ids.add(c.id);
      expect(c.figs.length).toBe(c.size);
      expect(c.size).toBeGreaterThanOrEqual(L.RULES.companies.size[0]);
      expect(c.size).toBeLessThanOrEqual(L.RULES.companies.size[1]);
      expect(L.roamLevel(st, c)).toBeGreaterThanOrEqual(1);
      expect(L.roamLevel(st, c)).toBeLessThanOrEqual(1 + L.RULES.companies.start);
    }
    expect(ids.size).toBe(st.companies.length);
    expect(new Set(st.companies.map((c: any) => c.name)).size).toBe(st.companies.length);
    const uk: any = L.newWorld({ seed: "companies", lang: "uk" }).state;
    if (uk.lang === "uk") expect(uk.companies.every((c: any) => /[А-Яа-яІіЇїЄєҐґ]/.test(c.name))).toBe(true);
    // every lord has a household
    for (const p of st.people.filter((x: any) => x.role === "lord")) expect(st.houses[p.id]).toBeTruthy();
  });

  test("a company on the road carries its record's name and level; a patrol and a lord's men their household's", () => {
    const { st, grid } = world();
    st.clock.t = 300;
    let co: any = null, pt: any = null;
    for (let t = 300; t < 300 + 3 * DAY && !(co && pt); t += 30) {
      st.clock.t = t;
      const all = L.travellers(st, grid);
      co = co || all.find((m: any) => m.kind === "company");
      pt = pt || all.find((m: any) => m.kind === "patrol");
    }
    expect(co).toBeTruthy();
    const rec = st.companies.find((c: any) => c.slot === co.n);
    expect(co.name).toBe(rec.name);
    expect(co.rec).toBe(rec.id);
    expect(co.level).toBe(L.roamLevel(st, rec));
    if (pt) {
      const lord = L.seatLord(st, pt.home);
      expect(pt.level).toBe(lord ? L.roamLevel(st, st.houses[lord.id]) : 1);
      expect(L.guardRec(st, pt)).toBe(lord ? st.houses[lord.id] : null);
    }
    expect(L.guardRec(st, co)).toBe(rec);
  });

  test("a company grows slower than a prowler; a loss takes a level, and a company at the first is broken and replaced", () => {
    const { st } = world();
    const rec = st.companies[0];
    rec.born = st.clock.t;
    rec.wins = 0;
    expect(L.roamLevel(st, rec)).toBe(1);
    st.clock.t += L.RULES.roam.days * DAY;
    expect(L.roamLevel(st, rec)).toBe(1);
    st.clock.t += (L.RULES.roam.companyDays - L.RULES.roam.days) * DAY;
    expect(L.roamLevel(st, rec)).toBe(2);
    L.guardLost(st, rec);
    expect(L.roamLevel(st, rec)).toBe(1);
    expect(rec.log.at(-1).k).toBe("lost");
    expect(rec.broken).toBeUndefined();
    L.guardLost(st, rec);
    expect(rec.broken).toBe(st.clock.t);
    expect(rec.log.at(-1).k).toBe("broken");
    // its round is empty meanwhile
    const { grid } = (() => { const w: any = L.newWorld({ seed: "companies" }); return { grid: w.grid }; })();
    for (let t = st.clock.t; t < st.clock.t + DAY; t += 60) {
      const at = { ...st, clock: { ...st.clock, t } };
      expect(L.travellers(at, grid).some((m: any) => m.kind === "company" && m.n === rec.slot)).toBe(false);
    }
    L.companiesDay(st);
    expect(st.companies.find((c: any) => c.slot === rec.slot).id).toBe(rec.id);
    st.clock.t += L.RULES.companies.reform * DAY;
    L.companiesDay(st);
    const next = st.companies.find((c: any) => c.slot === rec.slot);
    expect(next.id).not.toBe(rec.id);
    expect(next.gen).toBe(1);
    expect(next.broken).toBeUndefined();
    expect(L.roamLevel(st, next)).toBe(1);
    expect(st.companies.filter((c: any) => c.name === next.name).length).toBe(1);
  });

  test("a company or a patrol that holds a prowler off on the road wins a level for itself or its household", () => {
    L.RULES.roam.guard.company = 99;
    L.RULES.roam.guard.patrol = 99;
    L.RULES.roam.guard.warband = 99;
    const { st, grid } = world();
    st.clock.t = 600;
    const won = () => [...st.companies, ...Object.values(st.houses)].reduce((n: number, r: any) => n + (r.log || []).filter((e: any) => e.k === "won").length, 0);
    let tries = 0;
    while (won() === 0 && tries++ < 200) {
      const m = L.travellers(st, grid).find((x: any) => x.kind === "company" || x.kind === "patrol");
      if (m) {
        st.prowlers = [{ id: "w900", foe: { kind: "beasts", strength: 3, family: "wolves" }, count: 1, at: [Math.round(m.at[0]), Math.round(m.at[1])], home: [Math.round(m.at[0]), Math.round(m.at[1])], path: [], leg: 0, wait: 1e8, cd: 1e8, until: st.clock.t + 5 * DAY, born: st.clock.t, wins: 0 }];
      }
      const out = L.advance(st, grid, 30);
      if (out.pause) st.pause = null;
    }
    expect(won()).toBeGreaterThan(0);
  });

  test("standing at its dungeon a company delves it: a deed, a fact for the chronicle and a quiet dungeon", () => {
    L.RULES.companies.delve = [1, 0, 1];
    L.RULES.companies.delveGap = 60;
    let found: any = null;
    for (let i = 0; i < 12 && !found; i++) {
      const { st, grid } = world(`co-delve-${i}`);
      if (!st.places.some((p: any) => p.kind === "dungeon")) continue;
      for (let t = 300; t < 300 + 6 * DAY; t += 30) {
        st.clock.t = t;
        L.companiesStep(st, grid, []);
        const rec = st.companies.find((c: any) => (c.log || []).some((e: any) => e.k === "delve"));
        if (rec) { found = { st, grid, rec }; break; }
      }
    }
    expect(found).toBeTruthy();
    const { st, rec } = found;
    const deed = rec.log.find((e: any) => e.k === "delve");
    expect(L.placeById(st, deed.p).kind).toBe("dungeon");
    expect(rec.quiet.p).toBe(deed.p);
    expect(st.dm.facts.some((f: any) => f.k === "delve" && f.co === rec.id && f.where === deed.p)).toBe(true);
    // the dungeon sends nobody out while it is quiet, and does again after
    const D0 = { ...L.RULES.dungeonLife }, P0 = L.RULES.prowlers.perDay;
    L.RULES.dungeonLife.spawn = 100;
    L.RULES.prowlers.perDay = 0;
    try {
      const near = (d: any) => st.prowlers.filter((w: any) => Math.max(Math.abs(w.at[0] - d.x), Math.abs(w.at[1] - d.y)) <= L.RULES.dungeonLife.near[1]).length;
      const d = L.placeById(st, deed.p);
      st.prowlers = [];
      st.clock.t = rec.quiet.u - DAY;
      L.prowlersDay(st, found.grid);
      expect(st.prowlers.some((w: any) => near(d) && w)).toBe(false);
      st.clock.t = rec.quiet.u + 1;
      L.prowlersDay(st, found.grid);
      expect(near(d)).toBeGreaterThan(0);
    } finally {
      Object.assign(L.RULES.dungeonLife, D0);
      L.RULES.prowlers.perDay = P0;
    }
  });

  test("a company by a lair may take it: the lair, its raiders and the untaken contracts go", () => {
    L.RULES.companies.lair = 1;
    L.RULES.roam.guard.company = 99;
    const { st, grid } = world("co-lair");
    st.clock.t = 600;
    let took: any = null;
    for (let t = 600; t < 600 + 4 * DAY && !took; t += 30) {
      st.clock.t = t;
      const m = L.travellers(st, grid).find((x: any) => x.kind === "company");
      if (m && !(st.lairs || []).some((l: any) => l.id === "l900")) {
        st.lairs = [...(st.lairs || []), { id: "l900", x: Math.round(m.at[0]), y: Math.round(m.at[1]), ri: 0, foe: { kind: "robbers", strength: 3, size: 3 }, found: true, cd: 0 }];
      }
      const events: any[] = [];
      L.companiesStep(st, grid, events);
      if (!(st.lairs || []).some((l: any) => l.id === "l900")) took = events;
    }
    expect(took).toBeTruthy();
    expect(took.some((e: any) => e.k === "lairtaken")).toBe(true);
    const rec = st.companies.find((c: any) => (c.log || []).some((e: any) => e.k === "lair"));
    expect(rec).toBeTruthy();
    expect(st.dm.facts.some((f: any) => f.k === "lairtaken" && f.co === rec.id)).toBe(true);
    expect(L.eventText(st, took.find((e: any) => e.k === "lairtaken"), "en")).toContain(rec.name.replace(/^./, (c: string) => c.toUpperCase()));
  });

  test("a snapshot keeps the companies and households, and drops what does not fit", () => {
    const { st, grid } = world();
    const raw = JSON.parse(JSON.stringify(st));
    raw.companies[0].wins = 3;
    raw.companies[0].log.push({ t: 5, k: "won" }, { t: 6, k: "nonsense" });
    raw.companies.push({ id: "BAD id", kind: "company", slot: 0 });
    raw.companies.push({ ...raw.companies[1], id: "co99999" }); // a second live company on one round
    const lord = Object.keys(raw.houses)[0];
    raw.houses[lord].wins = 2;
    raw.houses.nobody = { kind: "house", born: 0, wins: 9 };
    const out: any = L.mergeSnapshot(st, raw, grid);
    expect(out.companies.length).toBe(st.companies.length);
    expect(out.companies[0].wins).toBe(3);
    expect(out.companies[0].log.map((e: any) => e.k)).toEqual(["formed", "won"]);
    expect(out.houses[lord].wins).toBe(2);
    expect(out.houses.nobody).toBeUndefined();
    // an old page that sends none keeps the save's
    delete raw.companies;
    delete raw.houses;
    const kept: any = L.mergeSnapshot(st, raw, grid);
    expect(kept.companies.map((c: any) => c.id)).toEqual(st.companies.map((c: any) => c.id));
  });

  test("an old save gets its companies and households; a province keeps them as its own", () => {
    const { st, grid } = world();
    delete st.companies;
    delete st.houses;
    const out: any = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid);
    expect(out.companies.length).toBe(L.RULES.traffic.companies);
    expect(Object.keys(out.houses).length).toBeGreaterThan(0);
    expect(L.PROVINCE_KEYS).toContain("companies");
    expect(L.PROVINCE_KEYS).toContain("houses");
  });

  test("the world book holds each company and household as a group with its level and deeds", () => {
    const { st } = world();
    const c = st.companies[0];
    c.log.push({ t: st.clock.t, k: "won" });
    const dungeon = st.places.find((p: any) => p.kind === "dungeon" || p.kind === "village");
    c.log.push({ t: st.clock.t + 1, k: "lair", p: dungeon.id });
    const book = D.seedBook(null, st, {});
    const r = book.records[c.id];
    expect(r.kind).toBe("group");
    expect(r.name).toBe(c.name);
    expect(r.ref).toBe("core:group.company");
    expect(r.text).toContain(`level ${L.roamLevel(st, c)}`);
    expect(r.keys.length).toBeGreaterThan(0);
    expect(r.lines.map((x: any) => x.text)).toEqual([
      `${c.name.replace(/^./, (s: string) => s.toUpperCase())} took to the roads.`,
      `${c.name.replace(/^./, (s: string) => s.toUpperCase())} held off prowlers on the road.`,
      `${c.name.replace(/^./, (s: string) => s.toUpperCase())} cleared out a lair near ${dungeon.name}.`,
    ]);
    const lord = st.people.find((p: any) => p.role === "lord");
    const h = book.records[`h${lord.id}`];
    expect(h.kind).toBe("group");
    expect(h.ref).toBe("core:group.house");
    expect(h.name).toContain(lord.name);
    // the model's name for a company wins in the book, as for places
    const named = D.seedBook(null, st, { companies: { [c.id]: { name: "The Ninth Lamp" } } });
    expect(named.records[c.id].name).toBe("The Ninth Lamp");
  });

  test("the DM plugin's level of a record is land's", () => {
    const { st } = world();
    for (const days of [0, 5, 12, 30, 200]) {
      for (const wins of [-3, 0, 2]) {
        const c = { kind: "company", born: st.clock.t - days * DAY, wins };
        const h = { kind: "house", born: st.clock.t - days * DAY, wins };
        expect(D.recLevel(st, c)).toBe(L.roamLevel(st, c));
        expect(D.recLevel(st, h)).toBe(L.roamLevel(st, h));
      }
    }
  });

  test("a company's deeds are plain chronicle lines and talk at the gate", () => {
    const { st } = world();
    const c = st.companies[0];
    const place = st.places.find((p: any) => p.kind === "village");
    const f = { id: "d1", k: "delve", co: c.id, where: place.id, vis: "local" };
    expect(D.plainLine(st, {}, f, "en")).toContain(place.name);
    expect(D.plainLine(st, {}, f, "en").toLowerCase()).toContain(c.name.toLowerCase());
    expect(D.plainLine(st, {}, { ...f, k: "lairtaken" }, "uk")).toContain(c.name);
  });

  test("somebody met on the road from a company knows which one they ride with", () => {
    const { st } = world();
    const c = st.companies[0];
    const p: any = { id: "x1", folk: { road: { id: `co${c.slot}`, at: [0, 0], t: 0, co: c.id } } };
    const line = V.roadCompany(st, p, {});
    expect(line).toContain(c.name);
    expect(line).toContain(`level ${L.roamLevel(st, c)}`);
    expect(V.roadCompany(st, { folk: { road: { id: "cv0" } } }, {})).toBe("");
  });

  test("a province the party left lives its companies' missed days too", () => {
    const { st, grid } = world("co-away");
    const left = st.clock.t;
    st.clock.t += 20 * DAY;
    const before = JSON.stringify(st.companies);
    L.liveAway(st, grid, left);
    expect(st.companies.length).toBe(L.RULES.traffic.companies);
    expect(JSON.stringify(st.companies)).not.toBe(before);
  });
});

describe("levels on the road", () => {
  test("a guard's own level helps it hold, within the odds' bounds", () => {
    const { st } = world();
    const f: any = { foe: { kind: "beasts", strength: 7 }, born: st.clock.t, wins: 0 };
    const at1 = L.guardOdds(st, "patrol", f, 1), at10 = L.guardOdds(st, "patrol", f, 10);
    expect(at10).toBeGreaterThan(at1);
    expect(at10).toBeLessThanOrEqual(L.RULES.roam.odds[1]);
    expect(L.guardOdds(st, "patrol", f)).toBe(at1);
  });
});
