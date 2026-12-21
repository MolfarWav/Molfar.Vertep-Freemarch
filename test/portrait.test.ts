import { describe, expect, test } from "bun:test";
import { MOODS, moodOf, bindFace, portraitKey, sexOf, type PortraitSet } from "../src/lib/portrait";

describe("a person's look in a talk", () => {
  test("a hostile standing is angry, whatever was said", () => {
    expect(moodOf({ tier: -4, tone: "warm", trouble: true })).toBe("angry");
  });
  test("a threat angers, a rude word makes a stranger wary, a kind one warms", () => {
    expect(moodOf({ tier: 0, tone: "threat" })).toBe("angry");
    expect(moodOf({ tier: 0, tone: "rude" })).toBe("wary");
    expect(moodOf({ tier: 0, tone: "honest" })).toBe("warm");
    expect(moodOf({ tier: 0, tone: "interest" })).toBe("warm");
  });
  test("a friend is not put off by one rude word", () => {
    expect(moodOf({ tier: 4, tone: "rude" })).toBe("warm");
  });
  test("a cool standing is wary", () => {
    expect(moodOf({ tier: -1 })).toBe("wary");
    expect(moodOf({ tier: -2, trouble: true })).toBe("wary");
  });
  test("a trouble shows on a stranger, and on anyone who is asked for work", () => {
    expect(moodOf({ tier: 0, trouble: true })).toBe("troubled");
    expect(moodOf({ tier: 3, trouble: true })).toBe("warm");
    expect(moodOf({ tier: 3, trouble: true, topic: "work" })).toBe("troubled");
  });
  test("nothing on their mind is a smile, and only the four looks exist", () => {
    expect(moodOf({ tier: 0 })).toBe("warm");
    expect(moodOf({ tier: 2, tone: "nonsense" })).toBe("warm");
    for (const t of [-5, -3, -2, -1, 0, 1, 2, 3, 5]) for (const tone of [undefined, "warm", "rude", "threat"]) expect(MOODS).toContain(moodOf({ tier: t, tone, trouble: t % 2 === 0 }));
  });
  test("the art key is the trade of a townsman and the role of anyone else", () => {
    expect(portraitKey({ role: "townsfolk", folk: { kind: "smith" } })).toBe("folk-smith");
    expect(portraitKey({ role: "townsfolk" })).toBe("folk-man");
    expect(portraitKey({ role: "guildmaster" })).toBe("guildmaster");
  });
});

// every set here is of grown people, so a grown age asks only about the rest of the choice
const pick = (sets: PortraitSet[], q: { people: string; sex: "f" | "m"; key: string; id: string; figure?: string; style?: string }) => bindFace(sets, { ...q, age: 30 });
const set = (id: string, people: string, sex: "f" | "m", extra: Partial<PortraitSet> = {}): PortraitSet => ({ id, people, sex, looks: {}, ...extra });

describe("which painted set a person gets", () => {
  const sets = [set("hf1", "human", "f"), set("hf2", "human", "f"), set("hm1", "human", "m"), set("hm-smith", "human", "m", { kinds: ["folk-smith"] }), set("ef1", "elf", "f")];
  test("the same person has the same face every time", () => {
    const q = { people: "human", sex: "f" as const, key: "folk-man", id: "t7" };
    expect(pick(sets, q)?.id).toBe(pick(sets, q)?.id);
    expect(["hf1", "hf2"]).toContain(pick(sets, q)!.id);
  });
  test("people, then sex, then trade", () => {
    expect(pick(sets, { people: "elf", sex: "f", key: "x", id: "a" })?.id).toBe("ef1");
    expect(pick(sets, { people: "human", sex: "m", key: "folk-smith", id: "a" })?.id).toBe("hm-smith");
    expect(pick(sets, { people: "human", sex: "m", key: "folk-bard", id: "a" })?.id).toBe("hm1");
  });
  test("a missing kind falls back to the nearest one, and the figure wins over all", () => {
    expect(pick(sets, { people: "dwarf", sex: "m", key: "x", id: "a" })).not.toBeNull();
    const linked = [...sets, set("link", "elf", "m", { figures: ["abc:2,1"] })];
    expect(pick(linked, { people: "human", sex: "f", key: "x", id: "a", figure: "abc:2,1" })?.id).toBe("link");
  });
  test("no sets, no face", () => expect(pick([], { people: "human", sex: "f", key: "x", id: "a" })).toBeNull());
});

describe("a person's sex, read where the state does not carry it", () => {
  test("the figure's own kind, then the name", () => {
    expect(sexOf({ id: "t1", name: "Ivan", role: "townsfolk", folk: { kind: "woman" } })).toBe("f");
    expect(sexOf({ id: "t1", name: "Marta", role: "townsfolk", folk: { kind: "man" } })).toBe("m");
    expect(sexOf({ id: "n1", name: "Мирослава Вельд" })).toBe("f");
    expect(sexOf({ id: "n1", name: "Гордій Мох" })).toBe("m");
    expect(sexOf({ id: "n1", name: "Микола Тулько" })).toBe("m");
    expect(sexOf({ id: "n1", name: "Maud Kettle" })).toBe("f");
    // the game's own names are not left to the guess
    for (let i = 1; i < 6; i++) {
      for (const name of ["Aldric Thorne", "Garrick Moss", "Silas Wick", "Ярема Ясень"]) expect(sexOf({ id: `n${i}`, name })).toBe("m");
      for (const name of ["Nell Fairweather", "Hilde Copperhand", "Еловен Марр"]) expect(sexOf({ id: `n${i}`, name })).toBe("f");
    }
  });
});

describe("the finish of the art", () => {
  const sets = [
    { id: "a", people: "human", sex: "f" as const, style: "base", looks: {} },
    { id: "b", people: "human", sex: "f" as const, style: "ideal", looks: {} },
    { id: "c", people: "elf", sex: "f" as const, style: "anime", looks: {} },
  ];
  const q = { people: "human", sex: "f" as const, key: "folk-smith", id: "p1" };
  test("the chosen finish wins over people when both cannot be had", () => {
    expect(pick(sets, { ...q, style: "ideal" })?.id).toBe("b");
    expect(pick(sets, { ...q, style: "anime" })?.id).toBe("c");
  });
  test("a set without a style is the base one, and an unknown finish falls back to all", () => {
    expect(pick([{ id: "x", people: "human", sex: "f" as const, looks: {} }], { ...q, style: "base" })?.id).toBe("x");
    expect(pick(sets, { ...q, style: "nope" })).not.toBeNull();
  });
});
