// Counted words: the form follows the number in both languages, in every string that counts something.
import { describe, expect, test } from "bun:test";
import { fill, pluralForm } from "../src/lib/plural";
import { strings } from "../src/lib/strings";

const UK = ["one", "few", "many"];

describe("plural forms", () => {
  test("Ukrainian: one, few, many", () => {
    const of = (form: string) => [...Array(31).keys(), 101, 111, 112, 122].filter((n) => pluralForm(n, UK) === form);
    expect(of("one")).toEqual([1, 21, 101]);
    expect(of("few")).toEqual([2, 3, 4, 22, 23, 24, 122]);
    expect(of("many")).toEqual([0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 25, 26, 27, 28, 29, 30, 111, 112]);
  });
  test("English: one and other", () => {
    expect([0, 1, 2, 21].map((n) => pluralForm(n, ["coin", "coins"]))).toEqual(["coins", "coin", "coins", "coins"]);
  });
  test("fill puts the number and its word, and leaves unknown names alone", () => {
    expect(fill("{n} {n|монета|монети|монет}, {who}", { n: 3 })).toBe("3 монети, {who}");
  });
  test("the purse and the encounter read right", () => {
    expect([1, 3, 5, 21].map((n) => fill(strings.uk["top.coins"], { n }))).toEqual(["1 монета", "3 монети", "5 монет", "21 монета"]);
    expect(fill(strings.uk["enc.paid"], { n: 1 })).toBe("Ви заплатили 1 монету і пішли далі.");
    expect(fill(strings.uk["enc.cantPay"], { n: 3 })).toBe("У вас нема 3 монет.");
    expect(fill(strings.en["top.coins"], { n: 1 })).toBe("1 coin");
  });
  test("English tokens have two forms, Ukrainian three", () => {
    for (const [lang, size] of [["en", 2], ["uk", 3]] as const)
      for (const s of Object.values(strings[lang]))
        for (const m of s.matchAll(/\{\w+((?:\|[^{}|]+)+)\}/g)) expect(m[1].slice(1).split("|").length).toBe(size);
  });
});
