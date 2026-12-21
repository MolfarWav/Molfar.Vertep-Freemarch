// A townsman has the sex of their figurine and a name that fits it; an old figure is old.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { ageOf, sexOf } from "../src/lib/portrait";
import { figurePeople, packOf } from "../src/ui/town/packs";
import { figurineOf } from "../src/ui/Figurine";
import { spriteKey } from "../src/shared/town.js";

function world() {
  const w = L.newWorld({ seed: "sex-1", lang: "uk" }) as any;
  const st = w.state;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  return { st, grid: w.grid, place };
}

describe("the figurine says who the person is", () => {
  test("a figure of one sex gives that sex and a name to fit, in the place's people", () => {
    const { st, place } = world();
    for (const race of L.RACES) {
      place.race = race;
      for (const sex of ["f", "m"]) {
        const r = L.meetFolk(st, place.id, `q-${race}:${sex === "f" ? 1 : 2}`, "smith", undefined, { sexes: [sex] }) as any;
        const p = L.personById(st, r.id);
        expect(p.sex).toBe(sex);
        expect(L.namesBySex(race, "uk", sex)).toContain(p.name.replace(/ \d+$/, ""));
        expect(sexOf(p)).toBe(sex);
      }
    }
  });
  test("a townswoman is a woman whatever the tag says, and either sex comes of the seed", () => {
    const { st, place } = world();
    const woman = L.personById(st, (L.meetFolk(st, place.id, "market:1", "woman", undefined, { sexes: ["m"] }) as any).id);
    expect(woman.sex).toBe("f");
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) seen.add(L.personById(st, (L.meetFolk(st, place.id, `market:${i + 10}`, "child", undefined, { sexes: ["m", "f"] }) as any).id).sex);
    expect([...seen].sort()).toEqual(["f", "m"]);
  });
  test("an old figure is old, and both stay through a snapshot", () => {
    const { st, grid, place } = world();
    const id = (L.meetFolk(st, place.id, "market:1", "beggar", undefined, { sexes: ["m"], old: 1 }) as any).id;
    expect(ageOf(L.personById(st, id))).toBeGreaterThanOrEqual(60);
    const raw = JSON.parse(JSON.stringify(st));
    raw.folk[0].sex = "f";
    delete raw.folk[0].folk.old;
    const merged = L.mergeSnapshot(st, raw, grid)!;
    expect(L.personById(merged, id).sex).toBe("m");
    expect(L.personById(merged, id).folk.old).toBe(1);
  });
  const peoples = ["human", "elf", "dwarf", "demon", "beastfolk"];
  const folk = (people: string) => packOf(people).sprites.filter((s) => s.kind.startsWith("folk-"));
  test("every walking figure of the packs is tagged", () => {
    for (const people of peoples) for (const s of folk(people)) expect(s.sexes?.length, `${people} ${s.kind}`).toBeGreaterThan(0);
  });
  test("every people has its own figures of every trade, and an old woman and an old man among them", () => {
    for (const people of peoples) {
      const own = folk(people).filter((s) => s.from === people);
      expect(new Set(own.map((s) => s.kind)).size, people).toBe(16);
      for (const sex of ["f", "m"]) expect(own.some((s) => s.old && s.sexes.includes(sex)), `${people} old ${sex}`).toBe(true);
    }
  });
  test("the face follows the figurine's people", () => {
    for (const people of peoples) expect(figurePeople(people, spriteKey(folk(people).find((s) => s.kind === "folk-smith")!))).toBe(people);
    expect(figurePeople("dwarf", "gone.png|1|1")).toBe("dwarf");
  });
  test("a name of the tables says its sex", () => {
    expect(L.sexOfName("Мирослава Вельд")).toBe("f");
    expect(L.sexOfName("Silas Wick 12")).toBe("m");
    expect(L.sexOfName("Nobody Known")).toBeNull();
    expect(L.sexOfName("Варн Сірокамінь")).toBe("m");
    for (const race of L.RACES) for (const sex of ["f", "m"]) expect(L.namesBySex(race, "en", sex).length).toBeGreaterThanOrEqual(5);
  });
});

describe("the figurine on a person's card", () => {
  test("is of their sex, whatever their rank and people", () => {
    for (const people of ["human", "elf", "dwarf", "demon", "beastfolk"])
      for (const role of ["lord", "guildmaster", "head", "bandit", "fighter", "townsfolk"])
        for (const sex of ["f", "m"])
          for (let i = 0; i < 8; i++) expect(figurineOf({ id: `p${i}`, role, sex }, "Nobody", people)!.sprite.sexes, `${people} ${role} ${sex}`).toContain(sex);
  });
});
