// Everyone of the world has a saved sex, so the figurine and the portrait of a person agree and a name the
// model wrote can not turn a man into a woman ("Harmon Breck" was drawn as a girl on the place card).
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import { bindFace, sexOf, type PortraitSet } from "../src/lib/portrait";
import sets from "../src/ui/art/talk/sets.json";
import { figurineOf } from "../src/ui/Figurine";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe("a person keeps their sex", () => {
  test("a new world saves a sex on every person, and it is the sex of the table name", () => {
    for (const races of [undefined, ["elf", "dwarf", "demon", "beastfolk", "human"]]) {
      const { state } = L.newWorld({ seed: "sex-301", lang: "en", ...(races ? { races } : {}) }) as any;
      expect(state.people.length).toBeGreaterThan(5);
      for (const p of state.people) {
        expect(["f", "m"], p.id).toContain(p.sex);
        expect(L.sexOfName(p.name), p.name).toBe(p.sex);
      }
      for (const p of state.fighters) expect(["f", "m"]).toContain(p.sex);
    }
  });

  test("the figurine of a person follows the saved sex whatever name the model gave", () => {
    const { state } = L.newWorld({ seed: "harmon", lang: "en" }) as any;
    for (const p of state.people) {
      for (const name of ["Harmon Breck", "Maren Holt", "Nobody Known", "Sasha Quill"]) {
        const got = figurineOf(p, name, "human")!;
        expect(got.sprite.sexes, `${p.id} ${p.role} as ${name}`).toContain(p.sex);
        expect(sexOf({ ...p, name })).toBe(p.sex);
      }
    }
  });

  test("the cause: with no saved sex an unknown name is a coin by id, so the same lord is a man here and a woman there", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 12; i++) seen.add(sexOf({ id: `n${i}`, name: "Harmon Breck", role: "lord" }));
    expect([...seen].sort()).toEqual(["f", "m"]); // why the sex is saved now, not read from a name
  });

  test("a face the player has seen on a person decides their sex when none is saved", () => {
    expect(sexOf({ id: "n3", name: "Harmon Breck", look: { face: "x-1", sex: "m" } })).toBe("m");
    expect(sexOf({ id: "n3", name: "Harmon Breck", look: { face: "x-1", sex: "f" } })).toBe("f");
    expect(sexOf({ id: "n3", name: "Aldric Thorne", sex: "f", look: { face: "x-1", sex: "m" } })).toBe("f");
  });

  test("a save from before: sex comes from the seen face, then the table name, and stays through a snapshot", () => {
    const { state, grid } = L.newWorld({ seed: "old-save", lang: "uk" }) as any;
    const want = state.people.map((p: any) => p.sex);
    const old = clone(state);
    for (const p of old.people) delete p.sex;
    // one person was shown with a face of the other sex: the player has seen it, so it wins
    const flipped = old.people[0];
    flipped.look = { face: "human-m-2", sex: want[0] === "f" ? "m" : "f", age: 30 };
    const merged = L.mergeSnapshot(old, clone(old), grid)!;
    expect(merged.people.map((p: any) => p.sex)).toEqual(want.map((s: string, i: number) => (i === 0 ? (s === "f" ? "m" : "f") : s)));
    // a second load changes nothing
    expect(L.ensureSexes(clone(merged)).people.map((p: any) => p.sex)).toEqual(merged.people.map((p: any) => p.sex));
  });

  test("a name the table does not know gets a seeded sex, the same every time", () => {
    const st = { seed: "s" } as any;
    const a = L.sexFor(st, { id: "n9", name: "Harmon Breck" });
    for (let i = 0; i < 5; i++) expect(L.sexFor(st, { id: "n9", name: "Harmon Breck" })).toBe(a);
    const seen = new Set(Array.from({ length: 30 }, (_, i) => L.sexFor(st, { id: `n${i}`, name: "Nobody Known" })));
    expect(seen.size).toBe(2);
  });

  test("travellers and guild fighters come with a sex, a name to fit it, and keep it through a snapshot", () => {
    const { state, grid } = L.newWorld({ seed: "wayfarers", lang: "en" }) as any;
    state.party.rank = "E";
    L.refreshFighters(state);
    expect(state.fighters.length).toBeGreaterThan(0);
    for (const f of state.fighters) {
      expect(["f", "m"]).toContain(f.sex);
      expect(L.sexOfName(f.name) || f.sex).toBe(f.sex);
    }
    const merged = L.mergeSnapshot(state, clone(state), grid)!;
    expect(merged.fighters.map((f: any) => f.sex)).toEqual(state.fighters.map((f: any) => f.sex));
    // a traveller the page brings back is cleaned and keeps the saved sex; one without it gets one
    const page = clone(merged);
    page.people.push({ id: "n99", name: "Lena Marsh", role: "traveller", sex: "f", traits: [], level: "stub", met: true });
    page.people.push({ id: "n98", name: "Silas Wick", role: "traveller", traits: [], level: "stub", met: true });
    const back = L.mergeSnapshot(merged, page, grid)!;
    expect(L.personById(back, "n99").sex).toBe("f");
    expect(L.personById(back, "n98").sex).toBe("m");
  });
});

describe("the model is told who is a man and who a woman", () => {
  test("the world card ask lists the sex of each person", () => {
    const { state, grid } = L.newWorld({ seed: "voice-sex", lang: "en" }) as any;
    const ask = V.worldAsk(state, grid, "");
    expect(ask).toContain("People (id, role, sex, where, traits)");
    for (const p of state.people) expect(ask).toContain(`${p.id}, `);
    const lord = state.people.find((p: any) => p.role === "lord");
    expect(ask).toContain(`${lord.id}, lord, ${lord.sex === "f" ? "woman" : "man"},`);
    expect(ask).toContain("their sex");
  });
});

describe("the portrait follows the sex too", () => {
  const pool = ((sets as any).sets || sets) as PortraitSet[];
  test("every people has painted faces of both sexes at every age, so a face is never of the other sex", () => {
    for (const people of ["human", "elf", "dwarf", "demon", "beastfolk"])
      for (const sex of ["f", "m"] as const)
        for (const age of [10, 30, 70])
          for (const key of ["lord", "guildmaster", "head", "bandit", "traveller", "fighter", "folk-smith"])
            for (let i = 0; i < 6; i++) {
              const set = bindFace(pool, { people, sex, key, id: `n${i}`, age });
              expect(set, `${people} ${sex} ${age} ${key}`).not.toBeNull();
              expect(set!.sex, `${people} ${sex} ${age} ${key}`).toBe(sex);
            }
  });
});
