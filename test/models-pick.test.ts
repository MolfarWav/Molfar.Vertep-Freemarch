// The model picker's search (a search line, built for a long tail of models).
import { describe, expect, test } from "bun:test";
import { SHOWN_MAX, filterModels, groupBase, groupKinds, ownKinds, withModel } from "../src/lib/models";

const many = Array.from({ length: 500 }, (_, i) => ({ ref: `${["a", "b"][i % 2]}/m${i}`, label: `model ${i}`, provider: ["Alpha", "Beta"][i % 2] }));

describe("filterModels", () => {
  test("a long list is cut to the shown rows and counts the rest", () => {
    const r = filterModels(many, "");
    expect(r.rows).toHaveLength(SHOWN_MAX);
    expect(r.matched).toBe(500);
  });
  test("every word of the search must be found in the label, ref or connection, any case", () => {
    expect(filterModels(many, "beta 49").rows.map((x) => x.ref)).toEqual(["b/m49", "b/m149", "b/m249", "b/m349", "b/m449", "b/m491", "b/m493", "b/m495", "b/m497", "b/m499"]);
    expect(filterModels(many, "A/M10 ").rows.map((x) => x.ref)).toEqual(["a/m10", "a/m100", "a/m102", "a/m104", "a/m106", "a/m108"]);
    expect(filterModels(many, "nothing like this").matched).toBe(0);
  });
  test("rows are grouped by connection in the order each first appears (favourites first stay first)", () => {
    const r = filterModels([{ ref: "y/1", label: "one", provider: "Y" }, { ref: "x/2", label: "two", provider: "X" }, { ref: "y/3", label: "three", provider: "Y" }], "");
    expect(r.rows.map((x) => x.ref)).toEqual(["y/1", "y/3", "x/2"]);
  });
});

describe("model categories", () => {
  const all = ["shape", "world", "card", "talk", "encounter", "quest", "questWords", "mate", "party", "banter", "rumours", "chronicle", "memory", "vision", "image"];
  test("every listed kind lands in exactly one group, an unknown kind in other", () => {
    const g = groupKinds([...all, "newkind"]);
    expect(g.map((x) => x.id)).toEqual(["world", "play", "quests", "pictures", "other"]);
    expect(g.flatMap((x) => x.kinds).sort()).toEqual([...all, "newkind"].sort());
    expect(g.find((x) => x.id === "pictures")!.shared).toBe(false);
  });
  test("a group with no listed kind is dropped", () => {
    expect(groupKinds(["quest"]).map((x) => x.id)).toEqual(["quests"]);
  });
  test("the base is the plurality ref, a tie has none, the others are own", () => {
    const m = ["a", "b", "c"];
    expect(groupBase({}, m)).toBe("");
    expect(groupBase({ a: "x/1", b: "x/1", c: "x/1" }, m)).toBe("x/1");
    expect(groupBase({ a: "x/1", b: "x/1" }, m)).toBe("x/1");
    expect(ownKinds({ a: "x/1", b: "x/1", c: "y/2" }, m)).toEqual(["c"]);
    expect(groupBase({ a: "x/1", b: "y/2" }, ["a", "b"])).toBeNull();
    expect(ownKinds({ a: "x/1", b: "y/2" }, ["a", "b"])).toEqual([]);
  });
  test("one pick sets every kind of the group and leaves the rest; empty clears", () => {
    const set = withModel({ talk: "x/1", quest: "z/9" }, ["talk", "party"], "y/2");
    expect(set).toEqual({ talk: "y/2", party: "y/2", quest: "z/9" });
    expect(withModel(set, ["talk", "party"], "")).toEqual({ quest: "z/9" });
  });
});
