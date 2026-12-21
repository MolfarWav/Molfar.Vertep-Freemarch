// Peoples of the settlements: a town or village has a `race`, human unless the world was made with
// others; old saves load as human; another people's settlement takes its names from its own tables; the voice's
// prompts name the people.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const settlements = (st: any) => st.places.filter((p: any) => L.SETTLED.includes(p.kind));
const town = (st: any) => st.places.find((p: any) => p.kind === "town");
const villages = (st: any) => st.places.filter((p: any) => p.kind === "village");

describe("peoples", () => {
  test("every town and village is human by default; other places have no people", () => {
    for (let s = 0; s < 20; s++) {
      const { state } = L.newWorld({ seed: `p${s}` });
      expect(settlements(state).length).toBe(5);
      for (const p of state.places) expect(p.race).toBe(L.SETTLED.includes(p.kind) ? "human" : undefined);
    }
  });

  test("the races option: the town first, then the villages in the order placed; unknown values are human", () => {
    const { state } = L.newWorld({ seed: "mix", races: ["elf", "dwarf", "demon", "goblin", null] });
    expect(settlements(state).map((p: any) => p.race)).toEqual(["elf", "dwarf", "demon", "human", "human"]);
  });

  test("another people's settlement and its residents take that people's names", () => {
    for (const lang of ["en", "uk"]) {
      for (let s = 0; s < 20; s++) {
        const { state } = L.newWorld({ seed: `n${s}`, lang, races: ["elf", "dwarf", "beastfolk", "demon", s % 2 ? "beastfolk" : "human"] });
        for (const p of settlements(state)) {
          const own = L.namesOf(p.race, lang);
          expect(own[p.kind]).toContain(p.name);
          for (const id of p.residents) expect(own.people).toContain(L.personById(state, id).name);
        }
        const names = state.places.map((p: any) => p.name);
        expect(new Set(names).size).toBe(names.length);
        const people = state.people.map((p: any) => p.name);
        expect(new Set(people).size).toBe(people.length);
      }
    }
  });

  test("the people does not change the map: the same seed places the same cells", () => {
    const a = L.newWorld({ seed: "same" });
    const b = L.newWorld({ seed: "same", races: ["demon", "elf", "elf", "dwarf", "dwarf"] });
    expect(b.grid).toEqual(a.grid);
    expect(b.state.places.map((p: any) => [p.kind, p.x, p.y])).toEqual(a.state.places.map((p: any) => [p.kind, p.x, p.y]));
  });

  test("an old save loads as human, a bad people as human, and the page cannot change a people", () => {
    const { state, grid } = L.newWorld({ seed: "old", races: ["elf"] });
    const old = clone(state);
    for (const p of old.places) delete p.race;
    const loaded = L.mergeSnapshot(old, clone(old), grid);
    for (const p of loaded.places) expect(p.race).toBe(L.SETTLED.includes(p.kind) ? "human" : undefined);

    const bad = clone(state);
    town(bad).race = "goblin";
    villages(bad)[0].race = 7;
    bad.places.find((p: any) => p.kind === "ruins").race = "elf";
    const fixed = L.mergeSnapshot(bad, clone(bad), grid);
    expect(town(fixed).race).toBe("human");
    expect(villages(fixed)[0].race).toBe("human");
    expect(fixed.places.find((p: any) => p.kind === "ruins").race).toBeUndefined();

    // the stored world decides the people, not the page's snapshot
    const page = clone(state);
    town(page).race = "demon";
    expect(town(L.mergeSnapshot(state, page, grid)).race).toBe("elf");
  });

  test("the voice's prompts name the people of a settlement", () => {
    const { state, grid } = L.newWorld({ seed: "voice", races: ["elf", "human", "dwarf"] });
    const ask = V.worldAsk(state, grid, "");
    expect(ask).toContain(`${town(state).id}, elven town with the guild,`);
    expect(ask).toContain("human village");
    expect(ask).toContain("dwarven village");
    expect(ask).toContain("fits its people");
    const facts = [{ k: "quiet", n: 0 }, { k: "quiet", n: 1 }];
    expect(V.rumoursAsk(state, {}, facts, town(state).id)).toContain("an elven town with the guild");
    expect(V.rumoursAsk(state, {}, facts, villages(state)[0].id)).toContain("a human village");
  });
});
