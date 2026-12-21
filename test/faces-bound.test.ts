// A person keeps their figurine and their face. Nothing added to a pack or a pool later may change either.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { packOf } from "../src/ui/town/packs";
import * as Iso from "../src/ui/town/iso.js";
import { T } from "../src/shared/town.js";
import { ageOf, bindFace, faceKey, type PortraitSet } from "../src/lib/portrait";

const human = packOf("human");
const plan = (() => {
  // a small plan with streets, enough for a crowd to walk
  const w = 30, h = 30;
  const grid = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (y === 15 || x === 15 ? T.ROAD : T.GRASS)));
  return { seed: "faces-1", w, h, grid } as any;
})();
const art = (sprites: any[]) => ({ pack: { ...human, sprites } }) as any;
const kinds = (folk: any[], sprites: any[]) => folk.map((f) => sprites[f.sprite].kind);
const paths = (folk: any[]) => folk.map((f) => JSON.stringify(f.path));

describe("walking figures keep their trade when the pack grows", () => {
  const base = human.sprites;
  const folkOnes = base.filter((s: any) => s.kind.startsWith("folk-"));
  const more = [...base, ...folkOnes.map((s: any, i: number) => ({ ...s, x: s.x + 1000 + i }))]; // a second variant of every figure
  test("the same figures walk the same streets and wear the same trades", () => {
    const a = Iso.townsfolk(plan, art(base), 12), b = Iso.townsfolk(plan, art(more), 12);
    expect(a.length).toBeGreaterThan(5);
    expect(paths(b)).toEqual(paths(a));
    expect(kinds(b, more)).toEqual(kinds(a, base));
  });
  test("a person met keeps their trade and, while it is there, their figurine", () => {
    const a = Iso.townsfolk(plan, art(base), 12);
    const wanted = a[3];
    const fig = Iso.spriteKey(base[wanted.sprite]);
    const kept = { 3: { kind: base[wanted.sprite].kind.replace("folk-", ""), fig } };
    const b = Iso.townsfolk(plan, art(more), 12, kept);
    expect(Iso.spriteKey(more[b[3].sprite])).toBe(fig);
    // the figurine is gone from the pack: the trade stays, the figure is another of the trade
    const lacking = more.filter((s: any) => Iso.spriteKey(s) !== fig);
    const c = Iso.townsfolk(plan, art(lacking), 12, kept);
    expect(lacking[c[3].sprite].kind).toBe(base[wanted.sprite].kind);
  });
  test("a trade the pack lacks falls to the next one; a pack with no figures draws none", () => {
    const noSmith = base.filter((s: any) => s.kind !== "folk-smith");
    const a = Iso.townsfolk(plan, art(noSmith), 12);
    expect(kinds(a, noSmith).every((k: string) => k.startsWith("folk-") && k !== "folk-smith")).toBe(true);
    expect(Iso.townsfolk(plan, art(base.filter((s: any) => !s.kind.startsWith("folk-"))), 12).every((f: any) => f.sprite === -1)).toBe(true);
  });
  test("a click reports the figurine's key", () => {
    const folk = Iso.townsfolk(plan, art(base), 4);
    expect(Iso.spriteKey(base[folk[0].sprite])).toMatch(/\|\d+\|\d+$/);
  });
});

function world() {
  const w = L.newWorld({ seed: "faces-2", lang: "en" });
  const st = w.state;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  return { st, grid: w.grid, place };
}
const FIG = "town-folk.png|120|340";

describe("the figurine is saved on the person", () => {
  test("it is kept at the first talk, adopted by a person met before, and a bad one is dropped", () => {
    const { st, place } = world();
    const a = L.meetFolk(st, place.id, "market:1", "smith", FIG);
    expect(L.personById(st, a.id).folk.fig).toBe(FIG);
    const b = L.meetFolk(st, place.id, "market:2", "smith", "../../etc|x|y");
    expect(L.personById(st, b.id).folk.fig).toBeUndefined();
    L.meetFolk(st, place.id, "market:2", "smith", FIG); // met before the figurine was kept: adopts the one on screen
    expect(L.personById(st, b.id).folk.fig).toBe(FIG);
    L.meetFolk(st, place.id, "market:2", "smith", "other.png|1|1"); // and never changes it
    expect(L.personById(st, b.id).folk.fig).toBe(FIG);
    L.meetFolk(st, place.id, "market:1", "guard", "other.png|1|1"); // another trade on screen: not theirs
    expect(L.personById(st, a.id).folk.fig).toBe(FIG);
  });
  test("a page's snapshot carries it, and cannot change it", () => {
    const { st, grid, place } = world();
    const a = L.meetFolk(st, place.id, "market:1", "smith", FIG);
    const raw = JSON.parse(JSON.stringify(st));
    const merged = L.mergeSnapshot(st, raw, grid)!;
    expect(L.personById(merged, a.id).folk.fig).toBe(FIG);
    raw.folk[0].folk.fig = "x.png|9|9";
    expect(L.personById(L.mergeSnapshot(merged, raw, grid)!, a.id).folk.fig).toBe(FIG);
  });
  test("the figures of a quarter met come out by their number", async () => {
    const { st, place } = world();
    L.meetFolk(st, place.id, "market:3", "smith", FIG);
    L.meetFolk(st, place.id, "inn-market:0", "innkeeper"); // a keeper, not a walker
    const { keptFigures } = await import("../src/lib/kept");
    expect(keptFigures(st, place.id, "market")).toEqual({ 3: { kind: "smith", fig: FIG } });
    expect(keptFigures(st, place.id, "other")).toEqual({});
  });
});

describe("the face is bound once and kept", () => {
  test("a new world binds on the first look, and the first binding wins", () => {
    const { st, place } = world();
    const a = L.meetFolk(st, place.id, "market:1", "smith");
    expect(st.looksV).toBe(2);
    expect(L.personById(st, a.id).look).toBeUndefined();
    expect((L.bindLook(st, a.id, { face: "human-f-11", sex: "f", age: 30 }) as any).ok).toBe(true);
    expect(L.personById(st, a.id).look).toEqual({ face: "human-f-11", sex: "f", age: 30 });
    expect((L.bindLook(st, a.id, { face: "elf-m-9", sex: "m", age: 40 }) as any).kept).toBe(true);
    expect(L.personById(st, a.id).look.face).toBe("human-f-11");
    expect((L.bindLook(st, a.id, { face: "Bad Key!" }) as any).ok).toBe(false);
    expect((L.bindLook(st, "nobody", { face: "elf-m-9" }) as any).ok).toBe(false);
  });
  test("a snapshot cannot change a bound face, but carries a first one", () => {
    const { st, grid, place } = world();
    const a = L.meetFolk(st, place.id, "market:1", "smith");
    const lord = st.people.find((p: any) => p.role === "lord");
    L.bindLook(st, a.id, { face: "human-f-11", sex: "f", age: 30 });
    const raw = JSON.parse(JSON.stringify(st));
    raw.folk[0].look = { face: "elf-m-9", sex: "m", age: 20 };
    raw.people.find((p: any) => p.id === lord.id).look = { face: "human-m-2", sex: "m", age: 44 };
    const merged = L.mergeSnapshot(st, raw, grid)!;
    expect(L.personById(merged, a.id).look.face).toBe("human-f-11");
    expect(L.personById(merged, lord.id).look).toEqual({ face: "human-m-2", sex: "m", age: 44 });
    const again = JSON.parse(JSON.stringify(merged));
    again.people.find((p: any) => p.id === lord.id).look = { face: "elf-f-11", sex: "f", age: 20 };
    expect(L.personById(L.mergeSnapshot(merged, again, grid)!, lord.id).look.face).toBe("human-m-2");
  });
  test("a guild fighter keeps a bound face through a snapshot", () => {
    const { st, grid } = world();
    const f = st.fighters[0];
    expect(f).toBeTruthy();
    L.bindLook(st, f.id, { face: "human-m-07", sex: "m", age: 33 });
    const raw = JSON.parse(JSON.stringify(st));
    const merged = L.mergeSnapshot(st, raw, grid)!;
    expect(L.personById(merged, f.id).look).toEqual({ face: "human-m-07", sex: "m", age: 33 });
    const again = JSON.parse(JSON.stringify(merged));
    again.fighters.find((p: any) => p.id === f.id).look = { face: "elf-f-11", sex: "f", age: 20 };
    expect(L.personById(L.mergeSnapshot(merged, again, grid)!, f.id).look.face).toBe("human-m-07");
  });
  test("faces of the sets now gone, and old marks, are dropped once; a face of the pool stays", () => {
    const { st, place } = world();
    const a = L.meetFolk(st, place.id, "market:1", "smith");
    const b = L.meetFolk(st, place.id, "market:2", "smith");
    const c = L.meetFolk(st, place.id, "market:3", "smith");
    st.looksV = 1;
    L.personById(st, a.id).look = { face: "human-f-1", sex: "f", age: 30 }; // one of the first sets
    L.personById(st, b.id).look = { legacy: 1 };
    L.personById(st, c.id).look = { face: "human-f-01", sex: "f", age: 30 };
    L.ensureLooks(st);
    expect(st.looksV).toBe(2);
    expect(L.personById(st, a.id).look).toBeUndefined();
    expect(L.personById(st, b.id).look).toBeUndefined();
    expect(L.personById(st, c.id).look.face).toBe("human-f-01");
    expect((L.bindLook(st, a.id, { face: "elf-f-2", sex: "f", age: 30 }) as any).ok).toBe(false); // a stale page cannot bring one back
    expect((L.bindLook(st, a.id, { face: "human-f-02", sex: "f", age: 30 }) as any).ok).toBe(true);
  });
});

const set = (id: string, over: Partial<PortraitSet> = {}): PortraitSet => ({ id, people: "human", sex: "f", age: "adult", looks: { warm: `${id}.png` }, ...over });
describe("choosing a face to bind", () => {
  const sets = [1, 2, 3, 4].map((n) => set(`human-f-${n}`)).concat([1, 2].map((n) => set(`elf-m-${n}`, { people: "elf", sex: "m" })));
  const q = { people: "human", sex: "f" as const, key: "folk-smith", age: 30 };
  test("the key drops the finish, so one person shows in either finish", () => {
    expect(faceKey({ id: "anime-human-f-1", style: "anime" })).toBe("human-f-1");
    expect(faceKey({ id: "human-f-1" })).toBe("human-f-1");
  });
  test("faces worn least in the save come first, so a street does not wear one face", () => {
    const used = new Map<string, number>();
    const worn: string[] = [];
    for (let i = 0; i < 8; i++) {
      const s = bindFace(sets, { ...q, id: `t${i}`, used })!;
      worn.push(faceKey(s));
      used.set(faceKey(s), (used.get(faceKey(s)) || 0) + 1);
    }
    expect(new Set(worn).size).toBe(4);
    expect([...used.values()]).toEqual([2, 2, 2, 2]);
  });
  test("a growing pool changes nobody already bound: the choice is saved, so only new people see new faces", () => {
    const first = faceKey(bindFace(sets, { ...q, id: "t1" })!);
    const bigger = sets.concat([5, 6, 7].map((n) => set(`human-f-${n}`)));
    expect(bigger.some((s) => faceKey(s) === first)).toBe(true); // the key still names the same painted person
  });
  test("age is a hard rule: a child never wears an adult face, and gets the placeholder", () => {
    expect(bindFace(sets, { ...q, age: 9, id: "t9" })).toBeNull();
    const kid = set("human-f-kid", { age: "child" });
    expect(bindFace([...sets, kid], { ...q, age: 9, id: "t9" })).toBe(kid);
    const old = set("human-f-old", { ageFrom: 55, ageTo: 90 });
    expect(bindFace([...sets, old], { ...q, age: 70, id: "t7" })).toBe(old);
    expect(bindFace([...sets, old], { ...q, age: 30, id: "t7" })).not.toBe(old);
  });
  test("age comes from the trade: children and elders as such, the rest grown", () => {
    expect(ageOf({ id: "t1", role: "townsfolk", folk: { kind: "child" } })).toBeLessThan(18);
    expect(ageOf({ id: "t1", role: "townsfolk", folk: { kind: "elder" } })).toBeGreaterThan(55);
    for (let i = 0; i < 40; i++) {
      const a = ageOf({ id: `t${i}`, role: "townsfolk", folk: { kind: "smith" } });
      expect(a >= 18 && a <= 50).toBe(true);
    }
  });
  test("people and sex narrow softly: a missing kind falls to the nearest, and the same person gets the same face", () => {
    const s = bindFace(sets, { ...q, people: "dwarf", sex: "m", id: "t5" });
    expect(s).not.toBeNull();
    expect(bindFace(sets, { ...q, id: "t5" })).toBe(bindFace(sets, { ...q, id: "t5" }));
  });
});
