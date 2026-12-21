// The pool as it is cut in. Every people and sex has faces of every age, and every trade a choice of them.
import { describe, expect, test } from "bun:test";
import index from "../src/ui/art/talk/sets.json";
import table from "./fixtures/face-trades.json";
import { bindFace, type PortraitSet } from "../src/lib/portrait";

const sets = (index.sets as any[]).map((s) => ({ ...s, looks: {} })) as PortraitSet[];
const peoples = ["human", "elf", "dwarf", "demon", "beastfolk"];
const of = (people: string, sex: string, from: number) => sets.filter((s) => s.people === people && s.sex === sex && s.ageFrom === from);

describe("the pool of faces", () => {
  test("per people and sex: 45 grown, 6 child and 12 old", () => {
    for (const p of peoples) for (const sex of ["f", "m"]) expect([of(p, sex, 18).length, of(p, sex, 0).length, of(p, sex, 51).length], `${p} ${sex}`).toEqual([45, 6, 12]);
  });
  test("every trade has at least three grown faces dressed for it, in every people and sex", () => {
    for (const p of peoples) for (const sex of ["f", "m"]) for (const trade of Object.keys(table.trades)) {
      if (trade === "folk-elder" || (trade === "folk-man" && sex === "f") || (trade === "folk-woman" && sex === "m")) continue;
      expect(of(p, sex, 18).filter((s) => s.kinds?.includes(trade)).length, `${p} ${sex} ${trade}`).toBeGreaterThanOrEqual(3);
    }
  });
  test("a lord is never dressed in patches, nor a beggar in brocade", () => {
    for (let i = 0; i < 20; i++) {
      const q = { people: "human", sex: "m" as const, id: `p${i}`, age: 40 };
      // the first round's numbers 11-15, the second's 22 and the third's 44 and 45 are the fine clothes; 01-03, 17, 31, 36 and 42 the patched
      expect(bindFace(sets, { ...q, key: "lord" })!.id).toMatch(/-(1[1-5]|22|44|45)$/);
      expect(bindFace(sets, { ...q, key: "folk-beggar" })!.id).toMatch(/-(0[1-3]|17|31|36|42)$/);
    }
  });
});
